// המחברת — every note across the library in one place: grouped by lesson
// (newest activity first, play-order inside), searchable, and every timestamp
// reopens the exact moment of the shiur it was written at. Port of the vanilla
// renderNotebook.

import { useEffect, useMemo, useRef, useState } from "react";
import { useContentRefresh } from '../lib/contentEvents';
import { apiJson, postJson, type Note } from "../api";
import { useLibrary } from "../useLibrary";
import { formatMark } from "../lib/progressStore";
import { confirmModal, promptModal } from "../ui/dialogs";
import { attempt, notifyError } from "../ui/notify";
import { EmptyState } from "../ui/rows";
import { IllustratedHeader } from "../ui/IllustratedHeader";
import { IconButton } from "../ui/icons";
import { playVideo, playCatalogLesson } from "../player/playerStore";
import { ReviewBlock } from "../learning/ReviewBlock";
import { go } from "../useRoute";

interface NoteGroup {
  uid: string;
  lesson: NonNullable<Note["lesson"]>;
  notes: Note[];
}

function groupNotes(notes: Note[]): NoteGroup[] {
  const groups: NoteGroup[] = [];
  const byUid = new Map<string, NoteGroup>();
  for (const n of notes) {
    if (!n.lesson) continue;
    let g = byUid.get(n.uid);
    if (!g) {
      g = { uid: n.uid, lesson: n.lesson, notes: [] };
      byUid.set(n.uid, g);
      groups.push(g);
    }
    g.notes.push(n);
  }
  for (const g of groups) {
    g.notes.sort((a, b) => {
      if ((a.atSec == null) !== (b.atSec == null)) return a.atSec == null ? 1 : -1;
      if (a.atSec != null && b.atSec != null && a.atSec !== b.atSec) return a.atSec - b.atSec;
      return a.createdAt - b.createdAt;
    });
  }
  return groups;
}

// Shared by the notebook and (in Phase 4) the player notes panel.
export function NoteActions({ note, reload }: { note: Note; reload: () => void | Promise<void> }) {
  return (
    <span className="flex shrink-0 gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
      <button type="button" title="הוסף למפת הידע" aria-label="הוסף למפת הידע" className="rounded px-2 py-1 text-[12px] hover:bg-(--surface-secondary)" onClick={() => void attempt(async () => {
        const node = await postJson<{ id: number }>(`/api/knowledge/from-note/${note.noteId}`, {});
        go({ view: 'knowledge', nodeId: node.id });
      })}>למפה</button>
      <IconButton
        action={{
          label: "ערוך הערה",
          icon: "pencil",
          run: async () => {
            const next = await promptModal({
              title: "עריכת הערה",
              body: note.atSec != null ? <p>בדקה {formatMark(note.atSec)}</p> : undefined,
              value: note.text,
              placeholder: "טקסט ההערה",
              confirmLabel: "שמור",
            });
            if (next === null || !next.trim() || next.trim() === note.text) return;
            await attempt(async () => {
              await postJson(`/api/notes/${note.noteId}`, { text: next.trim() }, "PATCH");
              window.dispatchEvent(new Event("torah-notes-changed"));
              await reload();
            }, "ההערה עודכנה");
          },
        }}
      />
      <IconButton
        action={{
          label: "מחק הערה",
          icon: "trash",
          danger: true,
          run: async () => {
            const ok = await confirmModal({
              title: "מחיקת הערה",
              body: <p>{note.text}</p>,
              confirmLabel: "מחק",
              danger: true,
            });
            if (!ok) return;
            await attempt(async () => {
              await apiJson(`/api/notes/${note.noteId}`, { method: "DELETE" });
              window.dispatchEvent(new Event("torah-notes-changed"));
              await reload();
            }, "ההערה נמחקה");
          },
        }}
      />
    </span>
  );
}

export function NotebookView() {
  const library = useLibrary();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [query, setQuery] = useState("");
  const request = useRef(0);

  const reload = async () => {
    const version = ++request.current;
    try {
      const res = await apiJson<{ notes: Note[] }>("/api/notes");
      if (version === request.current) setNotes(res.notes ?? []);
    } catch {
      if (version === request.current) notifyError('טעינת המחברת נכשלה. נסה שוב כשיש חיבור לשרת.');
    }
  };
  useContentRefresh('notes', reload);

  useEffect(() => {
    void reload();
    const refresh = () => { void reload(); };
    window.addEventListener("torah-notes-changed", refresh);
    return () => window.removeEventListener("torah-notes-changed", refresh);
  }, []);

  // Reopen the lesson a note was written on — local file in the player, catalog
  // lesson streamed; a catalog page with no direct media opens on the site.
  const openMoment = (group: NoteGroup, atSec: number | null) => {
    if (group.lesson.kind === "local") {
      const v = library.videos.find((x) => x.uid === group.uid);
      if (!v) return notifyError("הקובץ אינו בספרייה כרגע (נמחק או בסל)");
      playVideo(v, atSec != null ? { seekTo: atSec } : {});
      return;
    }
    for (const section of library.catalog) {
      for (const s of section.series) {
        const l = s.lessons.find((x) => x.url === group.lesson.url);
        if (l) {
          if (l.media) playCatalogLesson(l, s.title, atSec != null ? { seekTo: atSec } : {});
          else window.open(l.url ?? undefined, "_blank", "noopener");
          return;
        }
      }
    }
    if (group.lesson.url) window.open(group.lesson.url, "_blank", "noopener");
  };

  const groups = useMemo(() => groupNotes(notes ?? []), [notes]);
  const q = query.trim().toLowerCase();
  const visible = groups
    .map((g) => ({
      ...g,
      notes: q
        ? g.notes.filter(
            (n) =>
              n.text.toLowerCase().includes(q) ||
              g.lesson.title.toLowerCase().includes(q) ||
              (g.lesson.series ?? "").toLowerCase().includes(q)
          )
        : g.notes,
    }))
    .filter((g) => g.notes.length);
  const total = visible.reduce((s, g) => s + g.notes.length, 0);

  return (
    <div className="p-8">
      <IllustratedHeader
        title="המחברת"
        subtitle="כל החידושים וההערות שרשמת תוך כדי לימוד"
        caption="מקום למחשבות שנשארות איתך"
        variant="paper"
      />
      <ReviewBlock />

      {notes !== null && !notes.length ? (
        <EmptyState>
          עדיין אין הערות. בזמן לימוד, רשום הערה בשורה שמתחת לנגן — או הקש N לקפוץ אליה בלי לגעת בעכבר.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 flex items-center gap-4">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="חיפוש בהערות…"
              className="w-full max-w-sm rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[14px] outline-none placeholder:text-(--field-placeholder) focus:border-(--progress-fill)"
            />
            <span className="shrink-0 text-[13px] text-(--muted)">
              {total} הערות · {visible.length} שיעורים
            </span>
          </div>

          {!visible.length ? (
            <EmptyState>אין הערות שתואמות את החיפוש.</EmptyState>
          ) : (
            <div className="flex flex-col gap-4">
              {visible.map((g) => (
                <div
                  key={g.uid}
                  className="rounded-(--radius) border border-(--border) bg-(--surface) p-4 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => openMoment(g, null)}
                    title="פתח את השיעור"
                    className="mb-2 flex w-full items-baseline gap-2.5 text-start"
                  >
                    <span className="truncate text-[15px] font-bold hover:text-(--progress-fill)">
                      {g.lesson.title}
                    </span>
                    <span className="shrink-0 text-[12.5px] text-(--muted)">
                      {[g.lesson.series, g.lesson.kind === "local" ? "הספרייה" : "ארכיון מניטו"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </button>
                  <div className="flex flex-col gap-0.5">
                    {g.notes.map((note) => (
                      <div
                        key={note.noteId}
                        className="group flex items-baseline gap-2.5 rounded-lg px-2 py-1 hover:bg-(--surface-secondary)"
                      >
                        {note.atSec != null && (
                          <button
                            type="button"
                            onClick={() => openMoment(g, note.atSec)}
                            title="פתח את השיעור בדקה הזו"
                            className="shrink-0 rounded-full border border-(--border) bg-(--field-background) px-2 text-[12px] font-semibold text-(--progress-fill) hover:border-(--progress-fill)"
                          >
                            {formatMark(note.atSec)}
                          </button>
                        )}
                        <span className="min-w-0 flex-1 text-[13.5px] leading-relaxed whitespace-pre-wrap">
                          {note.text}
                        </span>
                        <NoteActions note={note} reload={reload} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
