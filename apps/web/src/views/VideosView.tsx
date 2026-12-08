// הספרייה — the library home: paste-a-link download tray (with the naming
// stage), the background queues, playlists, and the series grid with library
// edit mode (merge-to-pack with undo). Port of renderVideoSeries + the tray.

import { useMemo, useState } from "react";
import { apiJson, postJson, refreshLibrary, type Video } from "../api";
import { useLibrary } from "../useLibrary";
import { progress, pct, renameKey, flushNow, isOnline, refreshProgress } from "../lib/progressStore";
import { confirmModal, promptModal } from "../ui/dialogs";
import { attempt, notifyError, actionToast } from "../ui/notify";
import { EmptyState, SeriesCard, ToolButton } from "../ui/rows";
import { IllustratedHeader } from "../ui/IllustratedHeader";
import { lessonTitle } from "../lib/lessonTitle";
import { IconButton } from "../ui/icons";
import { SortableList, SortableRow } from "../ui/SortableList";
import { JobQueue, JobCard } from "../jobs/JobQueue";
import {
  useJobs,
  stage,
  seriesName,
  downloadDraft,
  setDownloadDraft,
  setSeriesName,
  setCustomName,
  addToStage,
  removeFromStage,
  clearStage,
  submitStage,
  stagePlaceholder,
  stageNote,
  seriesHint,
  parseLinks,
  sourceLabel,
  shortUrl,
  linkLabel,
  downloads,
  downloadStatusText,
  downloadProgressIndeterminate,
  removeDownload,
  transcriptions,
  transcribeStatusText,
  forgetTranscription,
  transcribingIds,
  SETTLED,
} from "../jobs/jobsStore";
import { closePlayerIfCurrent } from "../player/playerStore";
import { go } from "../useRoute";
import { Modal, Button } from "@heroui/react";
import { favoritesFirst, isFavorite, localSeriesFavoriteKey, playlistFavoriteKey, toggleFavorite } from "../favorites";

// ---------- Series grouping (mirror of the server-side filename convention) ----------

export interface VideoSeries {
  title: string;
  lessons: Video[];
}

export function groupVideos(videos: Video[]): VideoSeries[] {
  const map = new Map<string, Video[]>();
  for (const v of videos) {
    if (!map.has(v.series)) map.set(v.series, []);
    map.get(v.series)!.push(v);
  }
  return Array.from(map.entries()).map(([title, lessons]) => ({ title, lessons }));
}

export function avgSeriesPct(videos: Video[]): number {
  if (!videos.length) return 0;
  return Math.round(videos.reduce((n, v) => n + pct(v.id), 0) / videos.length);
}

function seriesDuration(videos: Video[]): string | undefined {
  const known = videos.filter((v) => (v.duration ?? 0) > 0);
  if (!known.length) return undefined;
  const minutes = Math.ceil(known.reduce((n, v) => n + v.duration!, 0) / 60);
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)} ש׳${minutes % 60 ? ` ו־${minutes % 60} דק׳` : ""}` : `${minutes} דק׳`;
  return known.length === videos.length ? `${duration} בסדרה` : `${duration} · משך זמין ל־${known.length} מתוך ${videos.length} שיעורים`;
}

// Shared by the trash icon on a series card and the button inside the series
// itself, so both routes ask the same question and land in the same place.
export async function deleteSeries(series: VideoSeries, after?: () => void) {
  const ok = await confirmModal({
    title: "מחיקת הסדרה",
    body: (
      <>
        <p>כל {series.lessons.length} השיעורים ב״{series.title}״ יועברו לסל המיחזור.</p>
        <p>אפשר לשחזר אותם מדף ההגדרות; רק ריקון הסל מפנה בפועל את השטח בדיסק.</p>
      </>
    ),
    confirmLabel: "מחק סדרה",
    danger: true,
  });
  if (!ok) return;
  await attempt(async () => {
    for (const v of series.lessons) closePlayerIfCurrent(v.id);
    await flushNow();
    if (!isOnline()) throw new Error('יש התקדמות שעדיין לא נשמרה. נסה שוב אחרי חידוש החיבור.');
    for (const v of series.lessons) {
      await apiJson(`/api/videos/${encodeURIComponent(v.id)}`, { method: "DELETE" });
    }
    await refreshProgress();
    await refreshLibrary();
    after?.();
  }, "הסדרה הועברה לסל המיחזור");
}

// ---------- Playlist creation / deletion (shared with PlaylistView) ----------

export async function createPlaylistDialog() {
  const name = await promptModal({
    title: "פלייליסט חדש",
    body: <p>איך לקרוא לפלייליסט?</p>,
    placeholder: "למשל: ללימוד השבוע",
    confirmLabel: "צור פלייליסט",
  });
  if (name === null) return;
  if (!name.trim()) return notifyError("צריך שם לפלייליסט");
  await attempt(async () => {
    const created = await postJson<{ playlistId: number }>("/api/playlists", { title: name.trim() });
    await refreshLibrary();
    // Straight into picking lessons — an empty playlist with nothing to click
    // next is exactly the dead end this flow replaces.
    go({ view: "playlist", playlistId: created.playlistId, openPicker: true });
  }, "הפלייליסט נוצר");
}

export async function deletePlaylistConfirm(pl: { playlistId: number; title: string; total: number }, after?: () => void) {
  const ok = await confirmModal({
    title: "מחיקת הפלייליסט",
    body: (
      <>
        <p>הפלייליסט ״{pl.title}״ ({pl.total} שיעורים) יימחק.</p>
        <p>השיעורים עצמם לא יימחקו — הם נשארים בסדרות שלהם.</p>
      </>
    ),
    confirmLabel: "מחק פלייליסט",
    danger: true,
  });
  if (!ok) return;
  await attempt(async () => {
    await apiJson(`/api/playlists/${pl.playlistId}`, { method: "DELETE" });
    await refreshLibrary();
    after?.();
  }, "הפלייליסט נמחק");
}

// ---------- Download tray ----------

function PasteBar() {
  useJobs();
  const links = parseLinks(downloadDraft);
  const trigger = () => {
    if (!links.length) return;
    setDownloadDraft("");
    addToStage(links);
  };
  return (
    <div>
      <div className="flex items-start gap-2">
        <textarea
          rows={1}
          spellCheck={false}
          autoComplete="off"
          value={downloadDraft}
          onChange={(e) => setDownloadDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              trigger();
            }
          }}
          placeholder="הדבק קישור מיוטיוב או ממכון מניטו — או רשימה שלמה, קישור בכל שורה…"
          className="max-h-48 min-h-10 w-full resize-y rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[13.5px] outline-none placeholder:text-(--field-placeholder) focus:border-(--progress-fill)"
        />
        <button
          type="button"
          disabled={!links.length}
          onClick={trigger}
          className={
            "shrink-0 rounded-lg px-4 py-2 text-[13.5px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 " +
            (stage.length
              ? "border border-(--border) text-(--muted)"
              : "bg-(--accent) text-(--accent-foreground) hover:opacity-90")
          }
        >
          {links.length > 1 ? `הוסף ${links.length} קישורים` : "הוסף מקישור"}
        </button>
      </div>
      <div className="mt-1 text-[12px] text-(--muted)">
        {links.length > 1
          ? `${links.length} קישורים זוהו · בשלב הבא אפשר לתת שם לכל אחד`
          : "Enter מוסיף לתור · Shift+Enter שורה חדשה · השם נקבע בשלב הבא, לפני ההורדה"}
      </div>
    </div>
  );
}

function StageTray() {
  useJobs();
  if (!stage.length) return null;
  return (
    <div className="mt-3 rounded-(--radius) border border-(--border) bg-(--surface) p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-(--muted)">
          {stage.length > 1 ? `לפני ההורדה · ${stage.length} קישורים` : "לפני ההורדה · קישור אחד"}
        </span>
        <button
          type="button"
          onClick={clearStage}
          className="text-[12.5px] text-(--muted) underline-offset-2 hover:text-(--danger) hover:underline"
        >
          נקה את התור
        </button>
      </div>

      {stage.length > 1 && (
        <div className="mb-3">
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="text-(--muted)">שם לסדרה (רשות)</span>
            <input
              type="text"
              value={seriesName}
              onChange={(e) => setSeriesName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitStage();
                }
              }}
              placeholder="למשל: שיחות על ספר בראשית"
              className="rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[14px] outline-none placeholder:text-(--field-placeholder) focus:border-(--progress-fill)"
            />
          </label>
          <div className="mt-1 text-[12px] text-(--muted)">{seriesHint()}</div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        {stage.map((item, i) => {
          const note = stageNote(item, i);
          return (
            <div key={item.key} className="flex items-start gap-2 rounded-lg border border-(--separator) p-2">
              {stage.length > 1 && (
                <div className="mt-2 grid size-6 shrink-0 place-items-center rounded-full bg-(--surface-secondary) text-[12px] font-bold tabular-nums text-(--muted)" aria-label={`מספר שיעור ${i + 1}`} dir="ltr">
                  {i + 1}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  value={item.custom}
                  onChange={(e) => setCustomName(item.key, e.target.value)}
                  onKeyDown={(e) => {
                    // Enter walks down the list and downloads from the last field,
                    // so a whole paste can be named without touching the mouse.
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const next = stage[i + 1];
                    if (!next || e.metaKey || e.ctrlKey) return submitStage();
                    document.querySelector<HTMLInputElement>(`[data-stage-key="${next.key}"]`)?.focus();
                  }}
                  data-stage-key={item.key}
                  placeholder={stagePlaceholder(item, i)}
                  aria-label={`שם השיעור עבור ${item.url}`}
                  className="w-full rounded-lg border border-(--border) bg-(--field-background) px-3 py-1.5 text-[13.5px] outline-none placeholder:text-(--field-placeholder) focus:border-(--progress-fill)"
                />
                <div className="mt-1 flex items-center gap-2 text-[12px] text-(--muted)">
                  <span className="rounded-full bg-(--surface-secondary) px-2 py-0.5">{sourceLabel(item.source)}</span>
                  <span className="truncate" title={item.url} dir="ltr">
                    {shortUrl(item.url)}
                  </span>
                </div>
                {note && (
                  <div className={"mt-1 text-[12px] " + (item.note ? "text-(--warning)" : "text-(--muted)")}>
                    {note}
                  </div>
                )}
              </div>
              <IconButton action={{ label: "הסר מהתור", icon: "close", run: () => removeFromStage(item.key) }} />
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={submitStage}
          className="rounded-lg bg-(--accent) px-4 py-2 text-[13.5px] font-semibold text-(--accent-foreground) hover:opacity-90"
        >
          {stage.length > 1 ? `הורד ${stage.length} שיעורים` : "הורד"}
        </button>
        <span className="text-[12px] text-(--muted)">
          {stage.some((item) => item.state === "resolving")
            ? "עדיין מזהה שמות — אפשר להוריד כבר עכשיו"
            : "שדה שנשאר ריק יישמר בשם המוצע בו"}
        </span>
      </div>
    </div>
  );
}

function DownloadQueue() {
  useJobs();
  if (!downloads.size) return null;
  const jobs = [...downloads.values()];
  const running = jobs.filter((j) => !SETTLED.has(j.status)).length;

  const requestRemove = async (key: string) => {
    const job = downloads.get(key);
    if (!job) return;
    if (job.status === "running") {
      const ok = await confirmModal({
        title: "ביטול ההורדה",
        body: (
          <>
            <p>
              ההורדה של ״{job.title || job.filename || linkLabel(job.url)}״ תיעצר ({job.progress || 0}%) והקובץ
              החלקי יימחק.
            </p>
            <p>אפשר להדביק את הקישור שוב בכל שלב.</p>
          </>
        ),
        confirmLabel: "בטל הורדה",
        danger: true,
      });
      if (!ok) return;
    }
    await removeDownload(key);
  };

  return (
    <JobQueue
      label={running ? `תור ההורדות · ${running} מתוך ${jobs.length}` : `תור ההורדות · ${jobs.length}`}
      clearLabel={running ? "בטל הכל" : "נקה את התור"}
      onClear={async () => {
        if (running) {
          const ok = await confirmModal({
            title: "ביטול ההורדות",
            body: (
              <>
                <p>{running} הורדות שטרם הסתיימו ייעצרו, והקבצים החלקיים שלהן יימחקו.</p>
                <p>שיעורים שכבר ירדו במלואם יישארו בספרייה.</p>
              </>
            ),
            confirmLabel: "בטל הכל",
            danger: true,
          });
          if (!ok) return;
        }
        for (const key of [...downloads.keys()]) await removeDownload(key);
      }}
    >
      {jobs.map((job) => (
        <JobCard
          key={job.key}
          status={job.status}
          progress={job.progress}
          indeterminate={downloadProgressIndeterminate(job)}
          title={job.title || job.filename || linkLabel(job.url)}
          tooltip={job.url}
          statusText={downloadStatusText(job)}
          removeLabel={SETTLED.has(job.status) ? "הסר מהתור" : "בטל את ההורדה"}
          onRemove={() => void requestRemove(job.key)}
        />
      ))}
    </JobQueue>
  );
}

// The transcription queue widget — shown here and inside a playlist, so a batch
// started there is watchable there too.
export function TranscribeQueue() {
  useJobs();
  if (!transcriptions.size) return null;
  const jobs = [...transcriptions.values()];
  const running = jobs.filter((j) => !SETTLED.has(j.status)).length;

  const requestCancel = async (id: string) => {
    const entry = transcriptions.get(id);
    if (!entry) return;
    if (!SETTLED.has(entry.status)) {
      const ok = await confirmModal({
        title: "עצירת התמלול",
        body: (
          <>
            <p>התמלול של ״{entry.title}״ ייעצר ({entry.progress || 0}%).</p>
            <p>שום דבר לא נשמר באמצע — אפשר להתחיל אותו מחדש בכל שלב.</p>
          </>
        ),
        confirmLabel: "עצור תמלול",
        danger: true,
      });
      if (!ok) return;
    }
    await forgetTranscription(id);
  };

  return (
    <JobQueue
      label={running ? `תמלולים · ${running} ברקע` : "תמלולים"}
      clearLabel={jobs.length > 1 ? "בטל הכל" : null}
      onClear={async () => {
        const runningJob = jobs.find((j) => j.status === "running");
        if (runningJob) {
          const ok = await confirmModal({
            title: "ביטול כל התמלולים",
            body: (
              <p>
                התמלול של ״{runningJob.title}״ (רץ עכשיו, {runningJob.progress || 0}%) ייעצר, וכל מה שממתין
                בתור יבוטל.
              </p>
            ),
            confirmLabel: "בטל הכל",
            danger: true,
          });
          if (!ok) return;
        }
        for (const job of jobs) await forgetTranscription(job.videoId);
      }}
    >
      {jobs.map((job) => (
        <JobCard
          key={job.videoId}
          status={job.status}
          progress={job.progress}
          title={job.title}
          statusText={transcribeStatusText(job)}
          removeLabel={SETTLED.has(job.status) ? "הסר מהתור" : "עצור את התמלול"}
          onRemove={() => void requestCancel(job.videoId)}
        />
      ))}
    </JobQueue>
  );
}

// ---------- Merge-to-pack dialog ----------

function MergePackDialog({
  lessons,
  defaultTitle,
  onClose,
  onConfirm,
}: {
  lessons: Video[];
  defaultTitle: string;
  onClose: () => void;
  onConfirm: (result: { title: string; ids: string[] }) => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [order, setOrder] = useState(() => lessons.map((v) => v.id));
  const byId = useMemo(() => new Map(lessons.map((v) => [v.id, v])), [lessons]);

  return (
    <Modal>
      <Modal.Backdrop isOpen onOpenChange={(open: boolean) => !open && onClose()}>
        <Modal.Container>
          <Modal.Dialog className="max-w-2xl">
            <Modal.Header>
              <Modal.Heading>איחוד לחבילת שיעורים</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-(--muted)">שם החבילה</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[14px] outline-none focus:border-(--progress-fill)"
                />
              </label>
              <p className="my-2 text-[12.5px] text-(--muted)">
                גרור כדי לקבוע את הסדר. שמות השיעורים המקוריים יישמרו בתוך החבילה, יחד עם ההתקדמות,
                התמלולים והפלייליסטים. אפשר לשנות את הסדר גם לאחר האיחוד.
              </p>
              <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
                <SortableList ids={order} onReorder={setOrder}>
                  {order.map((id, i) => (
                    <SortableRow key={id} id={id} label={lessonTitle(byId.get(id)?.title, i + 1)}>
                      <div className="flex items-center gap-2 rounded-lg border border-(--separator) px-2 py-1.5">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-(--surface-secondary) text-[12px] font-semibold tabular-nums text-(--muted)" aria-label={`מספר שיעור ${i + 1}`} dir="ltr">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px]">
                          {lessonTitle(byId.get(id)?.title, i + 1)}
                        </span>
                      </div>
                    </SortableRow>
                  ))}
                </SortableList>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={onClose}>
                ביטול
              </Button>
              <Button
                variant="primary"
                onPress={() => {
                  if (!title.trim()) return notifyError("צריך שם לחבילה");
                  onConfirm({ title: title.trim(), ids: order });
                }}
              >
                צור את החבילה
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

// ---------- The view ----------

export function VideosView() {
  const library = useLibrary();
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const [editMode, setEditMode] = useState(false);
  const [packSelection, setPackSelection] = useState<Set<string>>(new Set());
  const [mergeState, setMergeState] = useState<{ lessons: Video[]; defaultTitle: string } | null>(null);

  const videoSeries = useMemo(
    () => favoritesFirst(groupVideos(library.videos), (series) => localSeriesFavoriteKey(series.title), "series"),
    [library.videos, library.favorites]
  );
  const playlists = useMemo(
    () => favoritesFirst(library.playlists, (playlist) => playlistFavoriteKey(playlist.playlistId), "series"),
    [library.playlists, library.favorites]
  );

  const togglePack = (title: string) => {
    const next = new Set(packSelection);
    if (next.has(title)) next.delete(title);
    else next.add(title);
    setPackSelection(next);
  };

  const openMergeDialog = () => {
    const chosen = [...packSelection]
      .map((title) => videoSeries.find((s) => s.title === title))
      .filter((s): s is VideoSeries => !!s);
    const lessons = chosen.flatMap((s) => s.lessons);
    if (!lessons.length) return notifyError("לא נבחרו סדרות");
    if (transcribingIds(lessons.map((v) => v.id)).length) {
      return notifyError("יש תמלול פעיל על שיעור מהבחירה — המתן לסיומו או בטל אותו קודם");
    }
    const largest = chosen.reduce((a, b) => (b.lessons.length > a.lessons.length ? b : a), chosen[0]);
    setMergeState({ lessons, defaultTitle: largest.title });
  };

  const confirmMerge = async (result: { title: string; ids: string[] }) => {
    // Things change while the dialog is open — re-check the transcriber.
    if (transcribingIds(result.ids).length) {
      return notifyError("בינתיים התחיל תמלול על שיעור מהבחירה — נסה שוב אחריו");
    }
    setMergeState(null);
    await attempt(async () => {
      // Progress writes queued under the old filenames must land first.
      await flushNow();
      const res = await postJson<{
        seriesTitle: string;
        renamed: { from: string; to: string }[];
        repointed: unknown[];
      }>("/api/videos/merge", { title: result.title, ids: result.ids });
      for (const pair of res.renamed) {
        renameKey(pair.from, pair.to);
        closePlayerIfCurrent(pair.from);
      }
      setEditMode(false);
      setPackSelection(new Set());
      await refreshLibrary();
      actionToast(`נוצרה החבילה ״${res.seriesTitle}״ · ${res.renamed.length} שיעורים`, {
        label: "בטל",
        run: () => void undoMerge(res),
      });
    });
  };

  const undoMerge = async (mergeResult: { renamed: { from: string; to: string }[]; repointed: unknown[] }) => {
    await attempt(async () => {
      await flushNow();
      const res = await postJson<{ restored: string[] }>("/api/videos/merge/undo", {
        renamed: mergeResult.renamed,
        repointed: mergeResult.repointed,
      });
      // The undo route restores the exact old names in the same order.
      mergeResult.renamed.forEach((pair, i) => {
        renameKey(pair.to, res.restored[i] || pair.from);
        closePlayerIfCurrent(pair.to);
      });
      await refreshLibrary();
    }, "האיחוד בוטל — השמות המקוריים שוחזרו");
  };

  return (
    <div className="p-8">
      <IllustratedHeader
        title="הספרייה"
        subtitle={`${videoSeries.length} סדרות · השיעורים שאספת, בדרך הלימוד שלך`}
        caption="כל שיעור, עוד צעד בדרך"
        variant="journey"
      />

      <PasteBar />
      <StageTray />
      <DownloadQueue />
      <TranscribeQueue />

      {/* The user's own watch lists come first: a playlist is what turns a pile
          of downloads into something to actually sit and watch. */}
      <h2 className="mt-7 mb-2 text-[15px] font-bold">פלייליסטים</h2>
      {playlists.length ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {playlists.map((pl) => (
            <SeriesCard
              key={pl.playlistId}
              icon="playlist"
              title={pl.title}
              detailsKey={JSON.stringify(["playlist", pl.playlistId])}
              favorite={{
                active: isFavorite("series", playlistFavoriteKey(pl.playlistId)),
                onToggle: () => toggleFavorite("series", playlistFavoriteKey(pl.playlistId)),
              }}
              count={`${pl.done} מתוך ${pl.total} הושלמו`}
              pct={pl.total ? Math.round((pl.done / pl.total) * 100) : 0}
              onOpen={() => go({ view: "playlist", playlistId: pl.playlistId })}
              remove={{ label: "מחק את הפלייליסט", run: () => void deletePlaylistConfirm(pl, refresh) }}
            />
          ))}
        </div>
      ) : (
        <p className="mb-2 text-[13px] text-(--muted)">
          אין עדיין פלייליסטים — צור אחד, ובתוכו תבחר אילו שיעורים מהספרייה להכניס.
        </p>
      )}
      <div className="mt-3">
        <ToolButton label="+ פלייליסט חדש" primary onPress={() => void createPlaylistDialog()} />
      </div>

      <h2 className="mt-7 mb-2 text-[15px] font-bold">סדרות</h2>
      {videoSeries.length > 0 && (
        <div className="mb-3 flex items-center gap-3">
          <ToolButton
            label={editMode ? "סיום בחירה" : "בחר סדרות"}
            active={editMode}
            onPress={() => {
              setEditMode(!editMode);
              if (editMode) setPackSelection(new Set());
            }}
          />
          {editMode && (
            <>
              <span className="text-[13px] text-(--muted)">
                {packSelection.size
                  ? `נבחרו ${packSelection.size} סדרות`
                  : "סמן סדרות כדי לאחד אותן לחבילה מסודרת אחת"}
              </span>
              {packSelection.size > 0 && (
                <>
                  <ToolButton label="נקה בחירה" onPress={() => setPackSelection(new Set())} />
                  <ToolButton
                    label={
                      packSelection.size === 1 ? "סדר מחדש את הסדרה" : `צור חבילה מ-${packSelection.size} סדרות`
                    }
                    primary
                    onPress={openMergeDialog}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}

      {videoSeries.length ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {videoSeries.map((s, i) => (
            <SeriesCard
              key={s.title}
              icon="video"
              title={s.title}
              duration={seriesDuration(s.lessons)}
              detailsKey={JSON.stringify(["local", s.title])}
              favorite={{
                active: isFavorite("series", localSeriesFavoriteKey(s.title)),
                onToggle: () => toggleFavorite("series", localSeriesFavoriteKey(s.title)),
              }}
              count={`${s.lessons.filter((v) => progress[v.id]?.done).length} מתוך ${s.lessons.length} הושלמו`}
              pct={avgSeriesPct(s.lessons)}
              onOpen={
                editMode ? () => togglePack(s.title) : () => go({ view: "video-lessons", seriesIndex: i })
              }
              remove={editMode ? undefined : { label: "מחק את הסדרה", run: () => void deleteSeries(s, refresh) }}
              selected={editMode ? packSelection.has(s.title) : undefined}
            />
          ))}
        </div>
      ) : (
        <EmptyState>אין עדיין שיעורים בספרייה — הדבק קישור בתיבה למעלה כדי להוריד שיעור ראשון.</EmptyState>
      )}

      {mergeState && (
        <MergePackDialog
          lessons={mergeState.lessons}
          defaultTitle={mergeState.defaultTitle}
          onClose={() => setMergeState(null)}
          onConfirm={(r) => void confirmMerge(r)}
        />
      )}
    </div>
  );
}
