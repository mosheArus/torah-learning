import { notifyLearningChange } from '../lib/learningEvents';
// The player dock — dark in both themes, like the vanilla theater: video with
// resume + honest study clock, keyboard shortcuts, the notes panel (N-key
// capture), the interactive transcript, and the collapsible/resizable Sefaria
// sources panel. Port of the whole main.js player zone.

import { useEffect, useMemo, useRef, useState } from "react";
// Lucide line icons — never emoji, whose own colors fight the palette and
// render differently per OS.
import { ArrowRight, Captions, Check, CircleHelp, Copy, Download, Gauge, Headphones, Library, LoaderCircle, PenLine, X } from "lucide-react";
// Plain-JS shared modules, tested from tests/ (shortcuts, studyclock, client).
import { shortcutFor, clampRate, MIN_RATE, MAX_RATE, RATE_STEP } from "../lib/shortcuts.js";
import { useContentRefresh } from '../lib/contentEvents';
import { createStudyClock } from "../lib/studyclock.js";
import {
  progress,
  setProgress,
  markVisited,
  clearMark,
  setMark,
  marks,
  formatMark,
} from "../lib/progressStore";
import {
  closePlayer,
  usePlaying,
  getPlaying,
  playQueueAdvance,
  playVideo,
  type PlayingLesson,
} from "./playerStore";
import { notify, notifyError } from "../ui/notify";
import { refreshStatsSoon } from "../plan/planStore";
import { apiJson, postJson, getLibrary, type Note, type Video } from "../api";
import { attempt } from "../ui/notify";
import { NoteActions } from "../views/NotebookView";
import { ReflectionDialog } from "../learning/ReflectionDialog";
import {
  transcriptions,
  downloads,
  downloadStatusText,
  startDownload,
  transcribeStatusText,
  startTranscriptionJob,
  setTranscriptionDoneHook,
  useJobs,
  SETTLED,
} from "../jobs/jobsStore";

const RATE_KEY = "torah-playback-rate";
const SIDE_WIDTH_KEY = "torah-side-width";
const SIDE_HIDDEN_KEY = "torah-side-hidden";
const MEDIA_RATIO_VIDEO_KEY = "torah-player-video-ratio";
const MEDIA_RATIO_AUDIO_KEY = "torah-player-audio-ratio";
const NOTES_WIDTH_KEY = "torah-notes-width";
const NOTES_HIDDEN_KEY = "torah-notes-hidden";
const TRANSCRIPT_HIDDEN_KEY = "torah-transcript-hidden";

const MEDIA_ERRORS: Record<number, string> = {
  2: "שגיאת רשת בזמן טעינת הקובץ. ודא שהשרת המקומי עדיין פועל.",
  3: "הקובץ פגום ולא ניתן לפענח אותו — ככל הנראה ההורדה נקטעה באמצע.",
  4: "הקובץ לא נמצא או שהפורמט אינו נתמך — ייתכן שהוא נמחק, הועבר לסל המיחזור, או שההורדה לא הושלמה.",
};

const stemOf = (id: string) => id.replace(/\.(mp4|mp3)$/i, "");

function formatClock(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function guessResourceQuery(v: Video) {
  const cleaned = v.series.replace(/^Daf\s*yomi\s*/i, "").replace(/^Masechet\s*/i, "").trim();
  return v.episode ? `${cleaned} ${v.episode}`.trim() : cleaned || v.title;
}

interface Segment {
  start: number;
  end: number;
  text: string;
}

const MEDIA_RATIO_DEFAULT = { video: 58, audio: 26 } as const;
const clampMediaRatio = (value: number) => Math.min(82, Math.max(14, value));

function readMediaRatio(key: string, fallback: number) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? clampMediaRatio(value) : fallback;
  } catch {
    return fallback;
  }
}

function AudioVisualization({ active, title }: { active: boolean; title: string }) {
  const bars = [34, 58, 82, 46, 72, 94, 54, 78, 42, 88, 64, 96, 50, 76, 38, 70, 90, 56, 80, 44, 68, 86, 60, 36];
  return (
    <div
      className="audio-visualizer pointer-events-none absolute inset-x-0 top-0 bottom-14 z-10 flex flex-col items-center justify-center overflow-hidden rounded-t-lg"
      data-playing={active ? "true" : "false"}
      aria-hidden="true"
    >
      <div className="audio-visualizer__halo" />
      <div className="relative z-10 mb-3 grid size-14 place-items-center rounded-full border border-(--flame)/45 bg-(--sidebar-bg)/70 text-(--flame)">
        <Headphones size={27} strokeWidth={1.5} />
      </div>
      <div className="relative z-10 mb-4 max-w-[80%] truncate text-[13px] font-medium text-(--sidebar-fg-dim)">{title}</div>
      <div className="relative z-10 flex h-16 items-center justify-center gap-1.5">
        {bars.map((height, index) => (
          <span
            key={index}
            className="audio-visualizer__bar w-1 rounded-full bg-(--flame)"
            style={{ height: `${height}%`, animationDelay: `${index * -0.075}s` }}
          />
        ))}
      </div>
    </div>
  );
}

// ---------- Notes panel (חידושים) ----------

function NotesPanel({
  playing,
  media,
  noteInputRef,
  dockRef,
  onHide,
}: {
  playing: PlayingLesson;
  media: () => HTMLVideoElement | null;
  noteInputRef: React.RefObject<HTMLTextAreaElement | null>;
  dockRef: React.RefObject<HTMLDivElement | null>;
  onHide: () => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState("");
  // The timestamp is captured the moment writing starts, so the note anchors
  // where the thought happened — not where the video ended up by save time.
  const draftTime = useRef<number | null>(null);
  const notesRequest = useRef(0);

  const reload = async () => {
    const version = ++notesRequest.current;
    if (!playing.uid) return setNotes([]);
    try {
      const res = await apiJson<{ notes: Note[] }>(`/api/notes?uid=${encodeURIComponent(playing.uid)}`);
      if (version === notesRequest.current) setNotes(res.notes ?? []);
    } catch {
      // A temporary read failure must not make saved notes appear deleted.
    }
  };
  useContentRefresh('notes', reload);

  useEffect(() => {
    setDraft("");
    draftTime.current = null;
    void reload();
    const refresh = () => { void reload(); };
    window.addEventListener("torah-notes-changed", refresh);
    return () => window.removeEventListener("torah-notes-changed", refresh);
  }, [playing.uid]);

  if (!playing.uid) return null;

  const submit = async () => {
    const text = draft.trim();
    if (!text) return;
    await attempt(async () => {
      await postJson("/api/notes", { uid: playing.uid, atSec: draftTime.current, text });
      window.dispatchEvent(new Event("torah-notes-changed"));
      setDraft("");
      draftTime.current = null;
      await reload();
      // Hand control back to the player: keys work again, and if N paused the
      // shiur the next Space resumes it.
      dockRef.current?.focus({ preventScroll: true });
    }, "ההערה נשמרה");
  };

  // A dedicated notebook column on the reading side — input on top, the
  // chiddushim below it, newest context always at hand while watching.
  return (
    <div className="flex h-full min-h-0 flex-col p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-[13.5px] font-bold text-(--sidebar-fg)">החידושים שלי</span>
        <span className="ms-auto text-[11.5px] text-(--sidebar-fg-dim)">N — הערה מהירה</span>
        <HideButton label="הסתר את חלון החידושים" onHide={onHide} />
      </div>
      {draftTime.current !== null && (
        <span className="mb-1 self-start rounded-full border border-(--sidebar-active) px-2 text-[12px] font-semibold text-(--flame)">
          {formatMark(draftTime.current)}
        </span>
      )}
      <textarea
        ref={noteInputRef}
        rows={2}
        value={draft}
        onChange={(e) => {
          if (e.target.value.trim() && draftTime.current === null) {
            draftTime.current = media()?.currentTime ?? 0;
          }
          setDraft(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            e.currentTarget.blur();
            dockRef.current?.focus({ preventScroll: true });
          }
        }}
        placeholder="רשום חידוש — הדקה נתפסת כשמתחילים להקליד…"
        className="w-full resize-none rounded-lg border border-(--sidebar-active) bg-transparent px-3 py-2 text-[13.5px] text-(--sidebar-fg) outline-none placeholder:text-(--sidebar-fg-dim) focus:border-(--sidebar-fg-dim)"
      />
      <button
        type="button"
        onClick={() => void submit()}
        disabled={!draft.trim()}
        className="mt-1.5 self-start rounded-lg border border-(--sidebar-active) px-3 py-1 text-[13px] text-(--sidebar-fg-dim) hover:text-(--sidebar-fg) disabled:opacity-40"
      >
        שמור
      </button>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
        {!notes.length ? (
          <p className="text-[12.5px] leading-relaxed text-(--sidebar-fg-dim)">
            עדיין אין הערות לשיעור הזה. כל חידוש נשמר עם הדקה שבה נכתב — לחיצה עליה תחזיר אתכם לרגע.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {notes.map((note) => (
              <div key={note.noteId} className="group rounded-lg px-2 py-1.5 hover:bg-(--sidebar-active)/60">
                <div className="flex items-baseline gap-2">
                  {note.atSec != null && (
                    <button
                      type="button"
                      title="קפוץ לדקה הזו"
                      onClick={() => {
                        const m = media();
                        if (m) {
                          m.currentTime = note.atSec!;
                          m.play().catch(() => {});
                        }
                      }}
                      className="shrink-0 rounded-full border border-(--sidebar-active) px-2 text-[12px] font-semibold text-(--flame) hover:border-(--flame)"
                    >
                      {formatMark(note.atSec)}
                    </button>
                  )}
                  <NoteActions note={note} reload={reload} />
                </div>
                <div className="mt-0.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-(--sidebar-fg)">
                  {note.text}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Interactive transcript ----------

function TranscriptPanel({
  playing,
  media,
  currentTime,
  onHide,
  remoteDownloaded,
}: {
  playing: PlayingLesson;
  media: () => HTMLVideoElement | null;
  currentTime: number;
  onHide: () => void;
  remoteDownloaded: boolean;
}) {
  useJobs();
  const [segments, setSegments] = useState<Segment[]>([]);
  const [state, setState] = useState<"none" | "loading" | "ready" | "error">("none");
  const [captionSource, setCaptionSource] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const video = playing.localId ? getLibrary().videos.find((v) => v.id === playing.localId) : null;
  const job = playing.localId ? transcriptions.get(playing.localId) : null;
  const jobLive = job && !SETTLED.has(job.status);

  useEffect(() => {
    setSegments([]);
    setCaptionSource(null);
    setQuery("");
    setState("none");
    if (!video?.hasSubtitles) return;
    setState("loading");
    apiJson<{ segments: Segment[]; source?: { provider: string; kind: string } }>(`/api/transcript/${encodeURIComponent(video.id)}`)
      .then((data) => {
        setSegments(data.segments || []);
        setCaptionSource(data.source?.provider === "youtube" ? (data.source.kind === "automatic" ? "YouTube · כתוביות אוטומטיות בעברית" : "YouTube · כתוביות בעברית שסיפק היוצר") : null);
        setState("ready");
      })
      .catch(() => setState("error"));
  }, [playing.localId, video?.hasSubtitles]);

  // One line of plain text per segment — the timestamp is worth keeping (it
  // is how a pasted transcript gets navigated back to), but the interactive
  // list's own UI chrome is not.
  const copyTranscript = () => {
    if (!navigator.clipboard) return notifyError("ההעתקה אינה נתמכת בדפדפן הזה");
    const text = segments.map((s) => `${formatClock(s.start)}  ${s.text}`).join("\n");
    navigator.clipboard.writeText(text).then(
      () => notify("התמלול הועתק ללוח"),
      () => notifyError("ההעתקה נכשלה")
    );
  };

  // One shell for every state of the panel, so the hide ✕ (and, when the list
  // is live, the height drag-handle) are always in the same spot. A plain
  // function, not a component — a component boundary here would remount the
  // search input on every timeupdate re-render.
  const shell = (children: React.ReactNode) => (
    <div className="mt-1 flex min-h-0 flex-1 flex-col">
      <div className="mb-1 flex items-center">
        <span className="text-[12px] font-semibold text-(--sidebar-fg-dim)">{captionSource || "תמלול"}</span>
        <span className="ms-auto" />
        {state === "ready" && segments.length > 0 && (
          <button
            type="button"
            title="העתק את כל התמלול"
            aria-label="העתק את כל התמלול"
            onClick={copyTranscript}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
          >
            <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <HideButton label="הסתר את התמלול" onHide={onHide} />
      </div>
      {children}
    </div>
  );

  if (playing.kind === "remote") {
    return shell(
      <div className="text-[13px] text-(--sidebar-fg-dim)">
        {remoteDownloaded
          ? "השיעור כבר ירד לספרייה. חזרו לספרייה ופתחו את העותק שהורד כדי ליצור לו תמלול."
          : "שיעור מהארכיון מתנגן ישירות מאתר מניטו. כדי ליצור תמלול, לחצו על ״הורד לספרייה״ בסרגל העליון."}
      </div>
    );
  }
  if (!video) return null;

  if (!video.hasSubtitles) {
    if (jobLive) {
      return shell(
        <div>
          <div className="text-[13px] text-(--sidebar-fg-dim)">{transcribeStatusText(job!)}</div>
          <div className="mt-1.5 h-[5px] overflow-hidden rounded-full bg-(--sidebar-active)">
            <div className="h-full rounded-full bg-(--flame)" style={{ width: `${job!.progress || 0}%` }} />
          </div>
        </div>
      );
    }
    if (job?.status === "error") {
      return shell(<div className="text-[13px] text-(--danger)">שגיאה בתמלול: {job.error || ""}</div>);
    }
    return shell(
      <button
        type="button"
        onClick={() => void attempt(() => startTranscriptionJob(video.id))}
        className="rounded-lg border border-(--sidebar-active) px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
      >
        צור תמלול אינטראקטיבי
      </button>
    );
  }

  if (state === "loading") return shell(<div className="text-[13px] text-(--sidebar-fg-dim)">טוען תמלול…</div>);
  if (state !== "ready" || !segments.length) return null;

  const q = query.trim().toLowerCase();
  const matches = segments
    .map((seg, i) => ({ seg, i }))
    .filter(({ seg }) => !q || seg.text.toLowerCase().includes(q));
  const activeIdx = segments.findIndex((s) => currentTime >= s.start && currentTime < s.end);

  return shell(
    <>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="חיפוש בתמלול…"
        className="mb-2 w-full max-w-xs rounded-lg border border-(--sidebar-active) bg-transparent px-3 py-1.5 text-[13px] text-(--sidebar-fg) outline-none placeholder:text-(--sidebar-fg-dim)"
      />
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {!matches.length && <div className="text-[13px] text-(--sidebar-fg-dim)">אין תוצאות.</div>}
        {matches.map(({ seg, i }) => (
          <button
            key={i}
            type="button"
            ref={(el) => {
              if (el && i === activeIdx) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }}
            onClick={() => {
              const m = media();
              if (m) {
                m.currentTime = seg.start;
                m.play().catch(() => {});
              }
            }}
            className={
              "flex items-baseline gap-2.5 rounded px-2 py-0.5 text-start " +
              (i === activeIdx ? "bg-(--sidebar-active) text-(--sidebar-fg)" : "text-(--sidebar-fg-dim) hover:bg-(--sidebar-active)/60")
            }
          >
            <span className="shrink-0 text-[12px] font-semibold text-(--flame)">{formatClock(seg.start)}</span>
            <span className="min-w-0 flex-1 text-[13px] leading-relaxed">{seg.text}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ---------- Sefaria sources panel ----------

// Every panel here is optional company: it collapses away, the choice sticks.
function useHiddenPref(key: string) {
  const [hidden, setHiddenState] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const setHidden = (h: boolean) => {
    try {
      localStorage.setItem(key, h ? "1" : "0");
    } catch {}
    setHiddenState(h);
  };
  return { hidden, setHidden };
}

// The small ✕ every collapsible panel carries.
function HideButton({ label, onHide, dark = true }: { label: string; onHide: () => void; dark?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onHide}
      className={
        "inline-flex shrink-0 items-center justify-center rounded-lg px-2 py-0.5 " +
        (dark ? "text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)" : "text-(--muted) hover:text-(--foreground)")
      }
    >
      <X size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

// ---------- Playback speed ----------
// Chrome's own ⋮ menu stops at 2×, which is slower than a listener wants on a
// shiur they have already heard once, and it cannot go below 0.25× for a line
// worth hearing twice. The dock carries its own control instead: drag the
// slider anywhere in the range, or hit a preset.
const RATE_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

// 1.15×, 1.5×, 2× — never 1.150000000000001× and never a trailing zero.
const formatRate = (r: number) => `${Math.round(r * 100) / 100}×`;

const rateToPct = (r: number) => ((r - MIN_RATE) / (MAX_RATE - MIN_RATE)) * 100;

// The draggable track. dir=ltr deliberately, inside an otherwise RTL dock:
// slow-on-the-left is how every media control on earth reads, and a mirrored
// speed slider makes people second-guess which way is faster.
function RateSlider({ rate, onChange }: { rate: number; onChange: (r: number) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const rateAt = (clientX: number) => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box?.width) return rate;
    const t = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return clampRate(MIN_RATE + t * (MAX_RATE - MIN_RATE));
  };

  const pct = rateToPct(rate);

  return (
    <div dir="ltr" className="px-1 pt-1">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="מהירות נגינה"
        aria-valuemin={MIN_RATE}
        aria-valuemax={MAX_RATE}
        aria-valuenow={rate}
        aria-valuetext={formatRate(rate)}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(rateAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (dragging.current) onChange(rateAt(e.clientX));
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e) => {
          // The dock's global handler leaves [role=slider] alone, so the arrows
          // trim the speed here instead of seeking the lesson.
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(clampRate(rate - 0.05));
          else if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(clampRate(rate + 0.05));
          else if (e.key === "Home") onChange(MIN_RATE);
          else if (e.key === "End") onChange(MAX_RATE);
          else return;
          e.preventDefault();
        }}
        className="group relative h-6 cursor-pointer touch-none select-none"
      >
        {/* Rail, filled portion, and the thumb that rides on top of both. */}
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-(--sidebar-active)" />
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-(--flame)"
          style={{ left: 0, width: `${pct}%` }}
        />
        {/* A tick at each whole speed, so 1× can be found without looking. */}
        {[1, 2, 3].map((tick) => (
          <div
            key={tick}
            className="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-(--sidebar-fg-dim)/40"
            style={{ left: `${rateToPct(tick)}%` }}
          />
        ))}
        <div
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-(--flame) bg-white shadow transition-transform group-hover:scale-110"
          style={{ left: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between px-0.5 text-[10.5px] tabular-nums text-(--sidebar-fg-dim)">
        <span>{formatRate(MIN_RATE)}</span>
        <span>{formatRate(MAX_RATE)}</span>
      </div>
    </div>
  );
}

function SpeedControl({ rate, onPick }: { rate: number; onPick: (r: number) => void }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Click-away and Escape, so the popover never outlives the user's attention.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        title={`מהירות נגינה — ${formatRate(MIN_RATE)} עד ${formatRate(MAX_RATE)} (מקשי + ו־-)`}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={
          "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold tabular-nums " +
          // Anything but 1× is a state the user chose and should be able to see
          // at a glance — a dim pill would read as one more inactive tab.
          (rate === 1
            ? "border-(--sidebar-active) text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
            : "border-(--flame) text-(--flame)")
        }
      >
        <Gauge size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>{formatRate(rate)}</span>
      </button>
      {open && (
        <div className="absolute end-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-(--sidebar-active) bg-(--sidebar-bg) p-3 shadow-xl">
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-[12.5px] text-(--sidebar-fg-dim)">מהירות נגינה</span>
            <span className="text-[15px] font-semibold tabular-nums text-(--flame)">
              {formatRate(rate)}
            </span>
          </div>
          <RateSlider rate={rate} onChange={onPick} />
          <div className="mt-2 grid grid-cols-5 gap-1">
            {RATE_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                role="menuitemradio"
                aria-checked={r === rate}
                onClick={(e) => {
                  onPick(r);
                  // Hand focus back to the dock, or Space would re-press this
                  // button instead of pausing the lesson.
                  e.currentTarget.blur();
                }}
                className={
                  "rounded-md px-1 py-1 text-[12px] tabular-nums " +
                  (r === rate
                    ? "bg-(--flame) text-white"
                    : "text-(--sidebar-fg-dim) hover:bg-(--sidebar-active) hover:text-(--sidebar-fg)")
                }
              >
                {formatRate(r)}
              </button>
            ))}
          </div>
          <div className="mt-2 text-[11.5px] text-(--sidebar-fg-dim)">
            + ו־- לשינוי ב־{RATE_STEP}, 0 לחזרה ל־1×
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- The shortcut list ----------
// Every shortcut the player answers to, in one place — because a shortcut
// nobody can find is the same as no shortcut. Opens with H or ?.

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ["רווח"], what: "נגן / השהה" },
  { keys: ["←", "→"], what: "10 שניות אחורה או קדימה" },
  { keys: ["Shift", "←/→"], what: "דקה אחורה או קדימה" },
  { keys: ["+", "-"], what: `מהירות: ${RATE_STEP} יותר או פחות` },
  { keys: ["0"], what: "חזרה למהירות רגילה (1×)" },
  { keys: ["N"], what: "השהה וכתוב חידוש על הרגע הזה" },
  { keys: ["H"], what: "פתח וסגור את הרשימה הזו" },
  { keys: ["Esc"], what: "סגור חלון פתוח" },
];

function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-label="קיצורי מקלדת"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-(--sidebar-active) bg-(--sidebar-bg) p-5 text-(--sidebar-fg) shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">קיצורי מקלדת</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור"
            className="rounded-md p-1 text-(--sidebar-fg-dim) hover:bg-(--sidebar-active) hover:text-(--sidebar-fg)"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <ul className="flex flex-col gap-1.5">
          {SHORTCUTS.map((s) => (
            <li key={s.what} className="flex items-center justify-between gap-4">
              <span className="text-[13px] text-(--sidebar-fg-dim)">{s.what}</span>
              <span dir="ltr" className="flex shrink-0 gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded-md border border-(--sidebar-active) bg-(--sidebar-active)/40 px-2 py-0.5 text-[11.5px] font-medium text-(--sidebar-fg)"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11.5px] text-(--sidebar-fg-dim)">
          הקיצורים פועלים כשהנגן פתוח, ולא בזמן כתיבה בשדה טקסט.
        </p>
      </div>
    </div>
  );
}

// ---------- The dock ----------

export function PlayerDock() {
  const playing = usePlaying();
  useJobs();
  const dockRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaAreaRef = useRef<HTMLDivElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const clockRef = useRef<ReturnType<typeof createStudyClock> | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaPlaying, setMediaPlaying] = useState(false);
  const [mediaRatios, setMediaRatios] = useState(() => ({
    video: readMediaRatio(MEDIA_RATIO_VIDEO_KEY, MEDIA_RATIO_DEFAULT.video),
    audio: readMediaRatio(MEDIA_RATIO_AUDIO_KEY, MEDIA_RATIO_DEFAULT.audio),
  }));
  const [helpOpen, setHelpOpen] = useState(false);
  const [reflection, setReflection] = useState<{ lesson: PlayingLesson; next: Video | null; atSec: number | null } | null>(null);
  const reflectingRef = useRef(false);
  reflectingRef.current = !!reflection && reflection.lesson.nonce === playing?.nonce;
  // Read inside the keydown listener, which is registered once per lesson and
  // would otherwise close over the value helpOpen had when it was attached.
  const helpOpenRef = useRef(false);
  helpOpenRef.current = helpOpen;
  const [rate, setRate] = useState(() => {
    const saved = parseFloat(localStorage.getItem(RATE_KEY) ?? "");
    return Number.isFinite(saved) ? clampRate(saved) : 1;
  });

  // Collapsible-panel state — each choice sticks between lessons.
  const { hidden: sideHidden, setHidden: setSideHidden } = useHiddenPref(SIDE_HIDDEN_KEY);
  const { hidden: notesHidden, setHidden: setNotesHidden } = useHiddenPref(NOTES_HIDDEN_KEY);
  const { hidden: transcriptHidden, setHidden: setTranscriptHidden } = useHiddenPref(TRANSCRIPT_HIDDEN_KEY);
  const [sideWidth, setSideWidth] = useState(() => {
    try {
      return parseInt(localStorage.getItem(SIDE_WIDTH_KEY) || "", 10) || 480;
    } catch {
      return 480;
    }
  });
  const [resourceValue, setResourceValue] = useState("");
  const [frameSrc, setFrameSrc] = useState("");
  const pendingResource = useRef<string | null>(null);
  const [notesWidth, setNotesWidth] = useState(() => {
    try {
      return parseInt(localStorage.getItem(NOTES_WIDTH_KEY) || "", 10) || 288;
    } catch {
      return 288;
    }
  });

  const media = () => videoRef.current;

  const navigateResource = (value: string, hiddenNow = sideHidden) => {
    const q = value.trim();
    if (!q) return;
    if (hiddenNow) {
      // While hidden the iframe loads nothing — the pending query only
      // navigates when the panel comes back.
      pendingResource.current = q;
      return;
    }
    setFrameSrc(/^https?:\/\//i.test(q) ? q : `https://www.sefaria.org/search?q=${encodeURIComponent(q)}&tab=text`);
  };

  // One study clock per mounted video element.
  useEffect(() => {
    const m = videoRef.current;
    if (!m) return;
    const clock = createStudyClock({
      media: m,
      getUid: () => getPlaying()?.uid ?? null,
      onLogged: () => { refreshStatsSoon(); notifyLearningChange(); },
    });
    clockRef.current = clock;
    return () => {
      clock.dispose();
      clockRef.current = null;
    };
  }, [playing !== null]);

  // Reload the transcript panel when a transcription for the current lesson lands.
  const [transcriptRevision, bumpTranscript] = useState(0);
  useEffect(() => {
    setTranscriptionDoneHook((id) => {
      if (getPlaying()?.localId === id) bumpTranscript((n) => n + 1);
    });
    return () => setTranscriptionDoneHook(null);
  }, []);

  // Lesson switch: bank the previous lesson's time, load, resume, focus.
  useEffect(() => {
    const m = videoRef.current;
    if (!m || !playing) return;
    void clockRef.current?.switchTo(playing.uid);
    setError(null);
    setMediaPlaying(false);

    if (m.dataset.src !== playing.src) {
      m.src = playing.src;
      m.dataset.src = playing.src;
      const resume =
        playing.seekTo ??
        (playing.kind === "local" && playing.localId
          ? (() => {
              const saved = progress[playing.localId];
              return saved && saved.time && !saved.done ? saved.time : null;
            })()
          : playing.url
            ? (marks[playing.url]?.seconds ?? null)
            : null);
      if (resume) {
        m.addEventListener("loadedmetadata", () => (m.currentTime = resume), { once: true });
      }
    } else if (playing.seekTo != null) {
      m.currentTime = playing.seekTo;
    }

    // Speech at 3× is only listenable because the browser corrects the pitch;
    // Safari still spells the flag its own way.
    m.preservesPitch = true;
    (m as HTMLVideoElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
    const savedRate = parseFloat(localStorage.getItem(RATE_KEY) ?? "");
    if (Number.isFinite(savedRate)) m.playbackRate = clampRate(savedRate);
    m.play().catch(() => {});
    dockRef.current?.focus({ preventScroll: true });

    // The sources panel follows the lesson.
    const v = playing.localId ? getLibrary().videos.find((x) => x.id === playing.localId) : null;
    const q = v ? guessResourceQuery(v) : playing.subtitle.split(" · ")[0] || playing.title;
    setResourceValue(q);
    navigateResource(q);

    // Whatever comes next for this lesson — a queue advance, picking another
    // one, or the player closing — must not lose whatever was banked in the
    // debounced onTimeUpdate save below: that save only lands 1.5s after the
    // last timeupdate, and its own check (getPlaying() still this lesson)
    // would otherwise silently drop it the instant the lesson changes.
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      if (playing.kind === "local" && playing.localId && m.duration) {
        setProgress(playing.localId, { time: m.currentTime, duration: m.duration, updatedAt: Date.now() });
      } else if (playing.kind === "remote" && playing.url) {
        const t = m.currentTime;
        if (t > 5 && m.duration && t < m.duration - 3) setMark(playing.url, t);
      }
    };
  }, [playing?.nonce]);

  // Keyboard: page-level handler; a focused <video> would ALSO run Chrome's
  // built-in shortcuts (Space nets to nothing), so the element blurs itself.
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (reflectingRef.current) return;
      const m = videoRef.current;
      if (!m) return;
      const t = e.target;
      if (
        t instanceof Element &&
        t.closest("input, textarea, select, [contenteditable], [role=dialog], [role=slider]")
      )
        return;
      const action = shortcutFor(e);
      // When the video element itself holds focus (including native
      // fullscreen), Chrome's built-in playback shortcuts are live — running
      // ours on top would double keys such as Space. Chrome does not provide
      // our +/- speed shortcuts, though, so keep those available in fullscreen.
      if (t === m && action?.type !== "rate") return;
      if (!action) return;
      // While the shortcut list is up only the key that dismisses it is live:
      // nobody wants the lesson seeking behind an overlay they are reading.
      if (helpOpenRef.current && action.type !== "help") return;
      e.preventDefault();
      if (action.type === "toggle") {
        if (m.paused) m.play().catch(() => {});
        else m.pause();
      } else if (action.type === "seek") {
        const max = m.duration || Infinity;
        m.currentTime = Math.max(0, Math.min(max, m.currentTime + (action.by ?? 0)));
      } else if (action.type === "rate") {
        m.playbackRate = clampRate(action.to ?? m.playbackRate + (action.by ?? 0));
      } else if (action.type === "help") {
        setHelpOpen((v) => !v);
      } else if (action.type === "note") {
        // Pause first, then focus: the draft stamps the moment typing starts.
        if (noteInputRef.current) {
          m.pause();
          noteInputRef.current.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [playing !== null]);

  const video = useMemo(
    () => (playing?.localId ? getLibrary().videos.find((v) => v.id === playing.localId) : null),
    [playing?.nonce]
  );

  if (!playing) return null;

  const remoteDownloaded = playing.kind === "remote" && !!playing.url
    && getLibrary().videos.some((item) => item.sourceUrl === playing.url);
  const remoteDownload = playing.kind === "remote" && playing.url
    ? [...downloads.values()].find((job) => job.url === playing.url && !SETTLED.has(job.status))
    : undefined;
  const mediaRatio = mediaRatios[playing.mediaKind];
  const mediaRatioKey = playing.mediaKind === "audio" ? MEDIA_RATIO_AUDIO_KEY : MEDIA_RATIO_VIDEO_KEY;

  const changeMediaRatio = (next: number, persist = true) => {
    const ratio = clampMediaRatio(next);
    setMediaRatios((current) => ({ ...current, [playing.mediaKind]: ratio }));
    if (persist) {
      try {
        localStorage.setItem(mediaRatioKey, String(Math.round(ratio)));
      } catch {}
    }
  };

  const startMediaResize = (e: React.PointerEvent) => {
    const area = mediaAreaRef.current;
    if (!area) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const bounds = area.getBoundingClientRect();
    let latest = mediaRatio;
    const onMove = (moveEvent: PointerEvent) => {
      latest = clampMediaRatio(((moveEvent.clientY - bounds.top) / bounds.height) * 100);
      changeMediaRatio(latest, false);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      changeMediaRatio(latest);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
  };

  // The moment listening stops the streamed lesson's mark is written
  // immediately; a debounce alone would lose the spot on close or seek-stall.
  const saveRemoteMarkNow = () => {
    const m = videoRef.current;
    if (!m || playing.kind !== "remote" || !playing.url) return;
    const t = m.currentTime;
    if (t > 5 && m.duration && t < m.duration - 3) setMark(playing.url, t);
  };

  // Same idea for a downloaded lesson: onTimeUpdate below only banks the
  // position 1.5s after the last tick, so a pause or exit right on top of a
  // tick can otherwise beat that timer and leave nothing saved at all.
  const saveLocalProgressNow = () => {
    const m = videoRef.current;
    if (!m || playing.kind !== "local" || !playing.localId || !m.duration) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    setProgress(playing.localId, { time: m.currentTime, duration: m.duration, updatedAt: Date.now() });
  };

  // One wiring for both column handles: track the pointer, clamp, persist.
  const dragColumn = (
    e: React.PointerEvent,
    compute: (clientX: number) => number,
    apply: (w: number) => void,
    persistKey: string
  ) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let latest = 0;
    const onMove = (moveEvent: PointerEvent) => {
      latest = compute(moveEvent.clientX);
      apply(latest);
    };
    const onUp = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      if (latest) {
        try {
          localStorage.setItem(persistKey, String(Math.round(latest)));
        } catch {}
      }
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
  };

  // The sources panel is docked to the LEFT edge, so its width is the pointer's
  // distance from the left edge.
  const startResize = (e: React.PointerEvent) =>
    dragColumn(
      e,
      (x) => Math.min(Math.round(window.innerWidth * 0.85), Math.max(320, x)),
      setSideWidth,
      SIDE_WIDTH_KEY
    );

  // The notes column is docked to the RIGHT edge — its width is the distance
  // from the right edge.
  const startNotesResize = (e: React.PointerEvent) =>
    dragColumn(
      e,
      (x) => Math.min(Math.round(window.innerWidth * 0.45), Math.max(220, window.innerWidth - x)),
      setNotesWidth,
      NOTES_WIDTH_KEY
    );

  return (
    <div
      ref={dockRef}
      tabIndex={-1}
      onPointerDown={(e) => {
        // Reclaim key handling after a click inside the dock — but never steal
        // focus from the video element: that would snap Chrome's native ⋮ menu
        // (playback speed, PiP) shut the moment it opens.
        const t = e.target as Element;
        if (!t.closest("input, textarea, select, button, iframe, video"))
          dockRef.current?.focus({ preventScroll: true });
      }}
      className="fixed inset-0 z-40 flex overflow-hidden bg-(--sidebar-bg) text-(--sidebar-fg) outline-none"
    >
      {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}
      {reflection?.lesson.uid && reflection.lesson.nonce === playing.nonce && (
        <ReflectionDialog key={reflection.lesson.nonce} uid={reflection.lesson.uid} title={reflection.lesson.title} atSec={reflection.atSec}
          onClose={() => {
            const next = reflection.next;
            setReflection(null);
            if (next && getPlaying()?.nonce === reflection.lesson.nonce) playVideo(next, { queued: true });
          }} />
      )}
      {/* Sources panel, docked to the LEFT edge (order-3 in this RTL flex row —
          the video stays on the reading side, the sources open like a second
          sefer beside it). */}
      {!sideHidden && (
        <>
          <aside
            className="order-3 flex shrink-0 flex-col border-s border-(--sidebar-active)"
            style={{ width: sideWidth }}
          >
            <form
              className="flex items-center gap-2 p-2"
              onSubmit={(e) => {
                e.preventDefault();
                navigateResource(resourceValue);
              }}
            >
              <input
                type="text"
                value={resourceValue}
                onChange={(e) => setResourceValue(e.target.value)}
                placeholder="חיפוש בספריא… (גמרא, ספרים)"
                className="w-full rounded-lg border border-(--sidebar-active) bg-transparent px-3 py-1.5 text-[13px] text-(--sidebar-fg) outline-none placeholder:text-(--sidebar-fg-dim)"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg border border-(--sidebar-active) px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
              >
                עבור
              </button>
              <button
                type="button"
                title="הסתר את חלון המקורות"
                aria-label="הסתר את חלון המקורות"
                onClick={() => setSideHidden(true)}
                className="inline-flex shrink-0 items-center justify-center rounded-lg px-2 py-1.5 text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
              >
                <X size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </form>
            <iframe
              src={frameSrc || undefined}
              title="מקורות"
              referrerPolicy="no-referrer"
              className="min-h-0 w-full flex-1 rounded-t-lg bg-white"
            />
          </aside>
          <div
            onPointerDown={startResize}
            onDoubleClick={() => {
              setSideWidth(480);
              try {
                localStorage.setItem(SIDE_WIDTH_KEY, "480");
              } catch {}
            }}
            title="גרור לשינוי רוחב"
            className="order-2 w-1.5 shrink-0 cursor-col-resize bg-(--sidebar-active)/50 hover:bg-(--flame)/60"
          />
        </>
      )}

      {/* Main column — the video flexes to fill the screen; learning tools
          (notes, transcript) keep their own space beneath it. order-1 keeps it
          on the right (the RTL reading side). */}
      <div className="order-1 flex min-w-0 flex-1 flex-col px-3 py-3 sm:px-6 sm:py-4">
        <div className="mb-2 flex flex-wrap items-center gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              saveRemoteMarkNow();
              saveLocalProgressNow();
              void clockRef.current?.switchTo(null);
              closePlayer();
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[13px] text-(--sidebar-fg-dim) hover:bg-(--sidebar-active) hover:text-(--sidebar-fg)"
          >
            <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            חזרה לספרייה
          </button>
          <div className="min-w-0">
            <div className="truncate font-semibold">{playing.title}</div>
            <div className="truncate text-[12.5px] text-(--sidebar-fg-dim)">{playing.subtitle}</div>
          </div>
          {/* Speed, then restore tabs for whatever was hidden — same corner always. */}
          <div className="ms-auto flex flex-wrap items-start justify-end gap-2">
            {playing.kind === "remote" && playing.url && (
              <button
                type="button"
                disabled={remoteDownloaded || !!remoteDownload}
                title={remoteDownload ? downloadStatusText(remoteDownload) : undefined}
                onClick={() => {
                  startDownload(playing.url!, playing.title);
                  notify("ההורדה החלה — בסיומה אפשר לפתוח מהספרייה ולתמלל. התקדמות העותק המקומי נפרדת מהארכיון.");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-(--flame)/70 px-3 py-1.5 text-[13px] text-(--flame) hover:bg-(--sidebar-active) disabled:cursor-default disabled:opacity-70"
              >
                {remoteDownloaded ? (
                  <Check size={14} strokeWidth={1.9} aria-hidden="true" />
                ) : remoteDownload ? (
                  <LoaderCircle size={14} strokeWidth={1.9} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={14} strokeWidth={1.9} aria-hidden="true" />
                )}
                {remoteDownloaded ? "כבר בספרייה" : remoteDownload ? "מוריד לספרייה…" : "הורד לספרייה"}
              </button>
            )}
            {playing.uid && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-(--sidebar-active) px-3 py-1.5 text-[13px] text-(--sidebar-fg) hover:bg-(--sidebar-active)"
              onClick={() => { videoRef.current?.pause(); setReflection({ lesson: playing, next: null, atSec: videoRef.current?.currentTime ?? null }); }}>
              <PenLine size={14} aria-hidden="true" /> רגע של מחשבה
            </button>}
            <SpeedControl
              rate={rate}
              onPick={(r) => {
                const m = videoRef.current;
                if (m) m.playbackRate = clampRate(r);
              }}
            />
            <button
              type="button"
              title="קיצורי מקלדת (H)"
              aria-label="קיצורי מקלדת"
              onClick={() => setHelpOpen(true)}
              className="inline-flex items-center rounded-lg border border-(--sidebar-active) px-2 py-1.5 text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
            >
              <CircleHelp size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {notesHidden && playing.uid && (
              <button
                type="button"
                title="הצג את חלון החידושים"
                onClick={() => setNotesHidden(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-(--sidebar-active) px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
              >
                <PenLine size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>חידושים</span>
              </button>
            )}
            {transcriptHidden && (
              <button
                type="button"
                title="הצג את התמלול"
                onClick={() => setTranscriptHidden(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-(--sidebar-active) px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
              >
                <Captions size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>תמלול</span>
              </button>
            )}
            {sideHidden && (
              <button
                type="button"
                title="הצג את חלון המקורות"
                onClick={() => {
                  setSideHidden(false);
                  if (pendingResource.current !== null) {
                    const q = pendingResource.current;
                    pendingResource.current = null;
                    navigateResource(q, false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-(--sidebar-active) px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
              >
                <Library size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>מקורות</span>
              </button>
            )}
          </div>
        </div>

        <div ref={mediaAreaRef} className="flex min-h-0 flex-1 flex-col">
          <div
            className="relative shrink-0 overflow-hidden rounded-lg bg-black"
            style={
              transcriptHidden
                ? { flex: "1 1 0%", minHeight: 0 }
                : {
                    flex: `0 1 ${mediaRatio}%`,
                    minHeight: playing.mediaKind === "audio" ? 96 : 140,
                  }
            }
          >
            <video
              ref={videoRef}
              controls
              crossOrigin={playing.kind === "local" ? "anonymous" : undefined}
              onLoadedData={() => setError(null)}
              onPlay={() => setMediaPlaying(true)}
              onError={() => {
                const m = videoRef.current;
                const code = m?.error?.code ?? 0;
                setError(
                  playing.kind === "remote"
                    ? "הזרמת השיעור מאתר מניטו נכשלה. אפשר לנסות שוב, או לצפות בו באתר עצמו."
                    : `לא ניתן לנגן את השיעור. ${MEDIA_ERRORS[code] || "אירעה שגיאה לא ידועה בנגן."}`
                );
              }}
              onPause={() => {
                setMediaPlaying(false);
                saveRemoteMarkNow();
                saveLocalProgressNow();
              }}
              onRateChange={(e) => {
                // Every route to a new speed — the picker, the +/- keys, the native
                // ⋮ menu — lands here, so this is the one place it is remembered.
                const r = e.currentTarget.playbackRate;
                setRate(r);
                try {
                  localStorage.setItem(RATE_KEY, String(r));
                } catch {}
              }}
              onTimeUpdate={(e) => {
                const m = e.currentTarget;
                setCurrentTime(m.currentTime);
                if (playing.kind === "remote" && playing.url) {
                  // A streamed catalog lesson keeps its site-mark fresh — the same
                  // "עד איזו דקה הגעתי" the user used to type by hand.
                  if (!m.duration || m.currentTime < 5) return;
                  const url = playing.url;
                  if (saveTimer.current) clearTimeout(saveTimer.current);
                  saveTimer.current = setTimeout(() => {
                    if (getPlaying()?.url !== url) return;
                    setMark(url, m.currentTime);
                  }, 3000);
                  return;
                }
                if (!playing.localId || !m.duration) return;
                const id = playing.localId;
                if (saveTimer.current) clearTimeout(saveTimer.current);
                saveTimer.current = setTimeout(() => {
                  // The lesson can be deleted or renamed while this save is queued.
                  if (getPlaying()?.localId !== id) return;
                  setProgress(id, { time: m.currentTime, duration: m.duration, updatedAt: Date.now() });
                }, 1500);
              }}
              onEnded={() => {
                setMediaPlaying(false);
                if (playing.kind === "remote" && playing.url) {
                  // Finished on-site lesson: visited stays, the mid-way mark comes off.
                  if (saveTimer.current) clearTimeout(saveTimer.current);
                  markVisited(playing.url);
                  clearMark(playing.url);
                }
                if (playing.localId) setProgress(playing.localId, { done: true, updatedAt: Date.now() });
                const next = playing.localId ? playQueueAdvance(playing.localId) : null;
                if (playing.uid) {
                  setReflection({ lesson: playing, next, atSec: null });
                } else if (next) {
                  notify(`ממשיך לשיעור הבא: ${next.title}`);
                  playVideo(next, { queued: true });
                }
              }}
              className="h-full min-h-0 w-full rounded-lg bg-black object-contain"
            >
              {video?.hasSubtitles && (
                <track
                  kind="subtitles"
                  srcLang="he"
                  label="עברית"
                  src={`/subtitles/${encodeURIComponent(stemOf(video.id))}.vtt`}
                  default
                />
              )}
            </video>
            {playing.mediaKind === "audio" && <AudioVisualization active={mediaPlaying} title={playing.title} />}
          </div>

          {error && (
            <div className="mt-2 shrink-0 rounded-lg border border-(--danger)/60 p-3 text-[13px]">
              <span>{error}</span>
              {playing.kind === "remote" && playing.url && (
                <button
                  type="button"
                  onClick={() => window.open(playing.url!, "_blank", "noopener")}
                  className="ms-3 rounded-lg border border-(--sidebar-active) px-2 py-1 text-(--sidebar-fg-dim) hover:text-(--sidebar-fg)"
                >
                  פתח את השיעור באתר מניטו
                </button>
              )}
            </div>
          )}

          {!transcriptHidden && (
            <>
              <div
                role="separator"
                aria-label="שינוי הגודל בין הנגן לתמלול"
                aria-orientation="horizontal"
                aria-valuemin={14}
                aria-valuemax={82}
                aria-valuenow={Math.round(mediaRatio)}
                tabIndex={0}
                onPointerDown={startMediaResize}
                onDoubleClick={() => changeMediaRatio(MEDIA_RATIO_DEFAULT[playing.mediaKind])}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    changeMediaRatio(mediaRatio - 4);
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    changeMediaRatio(mediaRatio + 4);
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    changeMediaRatio(14);
                  } else if (e.key === "End") {
                    e.preventDefault();
                    changeMediaRatio(82);
                  }
                }}
                title="גררו למעלה להקטנת הנגן ולהגדלת התמלול; גררו למטה להגדלת הנגן"
                className="group/resize my-1 flex h-8 shrink-0 touch-none cursor-row-resize select-none items-center gap-2 rounded px-2 text-[11.5px] text-(--sidebar-fg-dim) outline-none hover:bg-(--sidebar-active)/45 focus-visible:ring-2 focus-visible:ring-(--flame)"
              >
                <button
                  type="button"
                  aria-label="הקטן את הנגן"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => changeMediaRatio(mediaRatio - 8)}
                  className="grid size-6 place-items-center rounded border border-(--sidebar-active) text-base hover:border-(--flame) hover:text-(--flame)"
                >
                  −
                </button>
                <span className="h-px flex-1 bg-(--sidebar-active) group-hover/resize:bg-(--flame)/60" />
                <span>גרור לשינוי גודל הנגן והתמלול</span>
                <span className="h-px flex-1 bg-(--sidebar-active) group-hover/resize:bg-(--flame)/60" />
                <button
                  type="button"
                  aria-label="הגדל את הנגן"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => changeMediaRatio(mediaRatio + 8)}
                  className="grid size-6 place-items-center rounded border border-(--sidebar-active) text-base hover:border-(--flame) hover:text-(--flame)"
                >
                  +
                </button>
              </div>
              <TranscriptPanel
                key={`${playing.localId}-${transcriptRevision}`}
                playing={playing}
                media={media}
                currentTime={currentTime}
                onHide={() => setTranscriptHidden(true)}
                remoteDownloaded={remoteDownloaded}
              />
            </>
          )}
        </div>
      </div>

      {/* The notebook column, docked to the RIGHT edge (order-0 = first in this
          RTL flex row) — note-taking lives beside the video, not tangled with
          the transcript. Its inner edge drags to resize, like every column here. */}
      {playing.uid && !notesHidden && (
        <>
          <aside
            className="order-0 shrink-0 border-s border-(--sidebar-active)"
            style={{ width: notesWidth }}
          >
            <NotesPanel
              playing={playing}
              media={media}
              noteInputRef={noteInputRef}
              dockRef={dockRef}
              onHide={() => setNotesHidden(true)}
            />
          </aside>
          <div
            onPointerDown={startNotesResize}
            onDoubleClick={() => {
              setNotesWidth(288);
              try {
                localStorage.setItem(NOTES_WIDTH_KEY, "288");
              } catch {}
            }}
            title="גרור לשינוי רוחב ההערות"
            className="order-0 w-1.5 shrink-0 cursor-col-resize bg-(--sidebar-active)/50 hover:bg-(--flame)/60"
          />
        </>
      )}
    </div>
  );
}
