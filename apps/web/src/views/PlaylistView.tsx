// A playlist from the inside: draggable ordered rows with the full lesson
// capability set, the add-lessons picker over the whole library, batch
// transcribe, and play-as-queue with auto-advance. Port of renderPlaylist +
// pickLessonsModal + playPlaylist + batchTranscribePlaylist.

import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Button } from "@heroui/react";
import { ArrowRight } from "lucide-react";
import { arrayMove } from "@dnd-kit/sortable";
import { apiJson, postJson, refreshLibrary, type Playlist, type Video } from "../api";
import { useLibrary } from "../useLibrary";
import { progress, pct, formatMark, statusFromRaw } from "../lib/progressStore";
import { confirmModal, promptModal } from "../ui/dialogs";
import { attempt, notify, notifyError } from "../ui/notify";
import { ViewHeader, EmptyState, LessonRow, ToolButton } from "../ui/rows";
import { lessonTitle as formatLessonTitle } from "../lib/lessonTitle";
import { IconButton } from "../ui/icons";
import { SortableList, SortableRow } from "../ui/SortableList";
import { videoActions } from "../videoActions";
import { playQueueStart } from "../player/playerStore";
import { startTranscriptionJob, transcriptions, SETTLED } from "../jobs/jobsStore";
import { go } from "../useRoute";
import { deletePlaylistConfirm, TranscribeQueue } from "./VideosView";

// ---------- The picker: the main way lessons get into a playlist ----------
// A picker over the whole library, opened from inside the playlist itself.
// Search on top, the series with their lessons below; what is already in the
// playlist shows ticked and locked.

function PickLessonsDialog({
  pl,
  videos,
  onClose,
  onConfirm,
}: {
  pl: Playlist;
  videos: Video[];
  onClose: () => void;
  onConfirm: (uids: string[]) => void;
}) {
  const inPlaylist = useMemo(() => new Set(pl.items.map((it) => it.uid)), [pl]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const map = new Map<string, Video[]>();
    for (const v of videos) {
      if (!v.uid) continue;
      if (!map.has(v.series)) map.set(v.series, []);
      map.get(v.series)!.push(v);
    }
    return [...map.entries()].map(([title, lessons]) => ({ title, lessons }));
  }, [videos]);

  const q = query.trim().toLowerCase();
  const visibleGroups = groups
    .map((g) => {
      const seriesHit = g.title.toLowerCase().includes(q);
      const lessons = q ? g.lessons.filter((v) => seriesHit || v.title.toLowerCase().includes(q)) : g.lessons;
      return { ...g, lessons };
    })
    .filter((g) => g.lessons.length);

  const toggle = (uid: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(uid);
    else next.delete(uid);
    setSelected(next);
  };

  return (
    <Modal>
      <Modal.Backdrop isOpen onOpenChange={(open: boolean) => !open && onClose()}>
        <Modal.Container>
          <Modal.Dialog className="max-w-2xl">
            <Modal.Header>
              <Modal.Heading>הוספת שיעורים · {pl.title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Enter in the search box filters, it must not add.
                  if (e.key === "Enter") e.preventDefault();
                }}
                autoFocus
                placeholder="סינון לפי שם שיעור או סדרה…"
                className="mb-3 w-full rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[14px] outline-none placeholder:text-(--field-placeholder) focus:border-(--progress-fill)"
              />
              <div className="flex max-h-96 flex-col gap-3 overflow-y-auto">
                {!groups.length && <EmptyState>אין עדיין שיעורים בספרייה — קודם צריך להוריד משהו.</EmptyState>}
                {visibleGroups.map((g) => {
                  const open = g.lessons.filter((v) => !inPlaylist.has(v.uid!));
                  const picked = open.filter((v) => selected.has(v.uid!));
                  const inCount = g.lessons.length - open.length;
                  return (
                    <div key={g.title} className="rounded-lg border border-(--separator) p-2">
                      <label className="flex items-center gap-2 border-b border-(--separator) pb-1.5 font-semibold">
                        <input
                          type="checkbox"
                          disabled={!open.length}
                          checked={open.length > 0 && picked.length === open.length}
                          ref={(el) => {
                            if (el) el.indeterminate = picked.length > 0 && picked.length < open.length;
                          }}
                          onChange={(e) => {
                            const next = new Set(selected);
                            for (const v of open) {
                              if (e.target.checked) next.add(v.uid!);
                              else next.delete(v.uid!);
                            }
                            setSelected(next);
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate text-[14px]">{g.title}</span>
                        <span className="shrink-0 text-[12px] text-(--muted)">
                          {inCount ? `${g.lessons.length} שיעורים · ${inCount} כבר בפנים` : `${g.lessons.length} שיעורים`}
                        </span>
                      </label>
                      <div className="mt-1 flex flex-col">
                        {g.lessons.map((v, index) => {
                          const locked = inPlaylist.has(v.uid!);
                          const lessonTitle = formatLessonTitle(v.title, index + 1);
                          return (
                            <label
                              key={v.uid}
                              className={
                                "flex items-center gap-2 rounded px-1 py-1 text-[13.5px] " +
                                (locked ? "opacity-55" : "hover:bg-(--surface-secondary)")
                              }
                            >
                              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-(--surface-secondary) text-[11.5px] font-semibold tabular-nums text-(--muted)" aria-label={`מספר שיעור ${index + 1}`} dir="ltr">
                                {index + 1}
                              </span>
                              <input
                                type="checkbox"
                                checked={locked || selected.has(v.uid!)}
                                disabled={locked}
                                onChange={(e) => toggle(v.uid!, e.target.checked)}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {lessonTitle}
                              </span>
                              <span className="shrink-0 text-[12px] text-(--muted)">
                                {locked ? "כבר בפלייליסט" : progress[v.id]?.done ? "הושלם" : ""}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={onClose}>
                ביטול
              </Button>
              <Button variant="primary" isDisabled={!selected.size} onPress={() => onConfirm([...selected])}>
                {selected.size ? `הוסף ${selected.size} שיעורים` : "הוסף"}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

// Plays the playlist as a queue: from the given item, or from the first lesson
// not yet finished. Missing files are skipped; the "ended" handler advances.
function playPlaylist(pl: Playlist, videos: Video[], startIndex: number | null = null) {
  const queue: Video[] = [];
  let startAt = 0;
  pl.items.forEach((item, index) => {
    const video = item.filename ? videos.find((v) => v.uid === item.uid) : null;
    if (!video) return;
    if (startIndex !== null && index === startIndex) startAt = queue.length;
    queue.push(video);
  });
  if (!queue.length) return notifyError("אין בפלייליסט שיעורים שניתן לנגן");
  if (startIndex === null) {
    const firstUnfinished = queue.findIndex((v) => !progress[v.id]?.done);
    startAt = firstUnfinished === -1 ? 0 : firstUnfinished;
  }
  playQueueStart(queue, startAt);
}

// One click per playlist instead of opening every lesson in the player: queue
// a transcription for everything that does not have one yet.
async function batchTranscribePlaylist(pl: Playlist, videos: Video[]) {
  const candidates = pl.items
    .map((item) => (item.filename ? videos.find((v) => v.uid === item.uid) : null))
    .filter((v): v is Video => !!v && !v.hasSubtitles)
    .filter((v) => {
      const job = transcriptions.get(v.id);
      return !job || SETTLED.has(job.status);
    });
  if (!candidates.length) return notify("כל השיעורים בפלייליסט כבר מתומללים");

  const ok = await confirmModal({
    title: "תמלול לכל הפלייליסט",
    body: (
      <>
        <p>יתומללו {candidates.length} שיעורים.</p>
        <p>
          התמלול רץ ברקע, שיעור אחרי שיעור — זה יכול לקחת זמן, ואפשר להמשיך ללמוד בינתיים. שיעורים
          שכבר מתומללים דולגו.
        </p>
      </>
    ),
    confirmLabel: `תמלל ${candidates.length} שיעורים`,
  });
  if (!ok) return;

  await attempt(async () => {
    for (const v of candidates) await startTranscriptionJob(v.id);
    notify(`${candidates.length} שיעורים נוספו לתור התמלול`);
  });
}

export function PlaylistView({ playlistId, openPicker }: { playlistId: number; openPicker?: boolean }) {
  const library = useLibrary();
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const [pickerOpen, setPickerOpen] = useState(false);
  const autoOpened = useRef(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const orderLock = useRef(false);

  const pl = library.playlists.find((p) => p.playlistId === playlistId);

  // A fresh playlist lands straight in the picker — an empty playlist with
  // nothing to click next is exactly the dead end this flow replaces.
  useEffect(() => {
    if (openPicker && pl && library.videos.length && !autoOpened.current) {
      autoOpened.current = true;
      setPickerOpen(true);
    }
  }, [openPicker, pl, library.videos.length]);

  const back = (
    <button
      type="button"
      onClick={() => go({ view: "videos" })}
      className="mb-2 inline-flex items-center gap-1 text-[13px] text-(--muted) hover:text-(--foreground)"
    >
      <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
      הספרייה
    </button>
  );

  if (!pl) {
    return (
      <div className="p-8">
        {back}
        <EmptyState>הפלייליסט לא נמצא — ייתכן שנמחק.</EmptyState>
      </div>
    );
  }

  const addLessons = async (uids: string[]) => {
    setPickerOpen(false);
    if (!uids.length) return;
    await attempt(async () => {
      const result = await postJson<{ added: number }>(`/api/playlists/${pl.playlistId}/items`, { uids });
      await refreshLibrary();
      notify(`נוספו ${result.added} שיעורים לפלייליסט`);
    });
  };

  const reorder = async (order: string[]) => {
    if (orderLock.current || order.join("|") === pl.items.map((it) => it.uid).join("|")) return;
    orderLock.current = true;
    setSavingOrder(true);
    try {
      await attempt(async () => {
        await postJson(`/api/playlists/${pl.playlistId}`, { order }, "PATCH");
        await refreshLibrary();
      });
    } finally { orderLock.current = false; setSavingOrder(false); }
  };

  return (
    <div className="p-8">
      {back}
      <ViewHeader
        title={pl.title}
        sub={`${pl.total} שיעורים · ${pl.done} הושלמו`}
        trailing={
          <div className="flex flex-wrap gap-2">
            <ToolButton label="+ הוסף שיעורים" primary onPress={() => setPickerOpen(true)} />
            {pl.items.some((it) => !it.missing) && (
              <ToolButton label="נגן את הפלייליסט" onPress={() => playPlaylist(pl, library.videos)} />
            )}
            {pl.items.length > 0 && (
              <ToolButton
                label="תמלל הכל"
                onPress={() => void batchTranscribePlaylist(pl, library.videos)}
              />
            )}
            <ToolButton
              label="שנה שם"
              onPress={async () => {
                const next = await promptModal({
                  title: "שינוי שם לפלייליסט",
                  value: pl.title,
                  placeholder: "שם הפלייליסט",
                  confirmLabel: "שמור",
                });
                if (next === null || !next.trim() || next.trim() === pl.title) return;
                await attempt(async () => {
                  await postJson(`/api/playlists/${pl.playlistId}`, { title: next.trim() }, "PATCH");
                  await refreshLibrary();
                }, "השם עודכן");
              }}
            />
            <ToolButton
              label="מחק את הפלייליסט"
              danger
              onPress={() => void deletePlaylistConfirm(pl, () => go({ view: "videos" }))}
            />
          </div>
        }
      />

      {/* A batch started here should be watchable here — the queue widget follows. */}
      <TranscribeQueue />

      {!pl.items.length ? (
        <EmptyState>
          <div className="mb-3">הפלייליסט עוד ריק.</div>
          <ToolButton label="+ הוסף שיעורים מהספרייה" primary onPress={() => setPickerOpen(true)} />
        </EmptyState>
      ) : (
        <>
          <div className="mt-3 flex flex-col gap-0.5">
            <SortableList ids={pl.items.map((it) => it.uid)} onReorder={(order) => void reorder(order)} disabled={savingOrder}>
              {pl.items.map((item, index) => {
                const video = item.filename ? library.videos.find((v) => v.uid === item.uid) : null;
                const lessonTitle = item.title.trim();
                const titlePrefix = lessonTitle && item.seriesTitle && !lessonTitle.includes(item.seriesTitle)
                  ? item.seriesTitle
                  : undefined;
                const removeAction = {
                  label: "הסר מהפלייליסט",
                  icon: "close",
                  run: async () => {
                    await attempt(async () => {
                      await apiJson(`/api/playlists/${pl.playlistId}/items/${encodeURIComponent(item.uid)}`, {
                        method: "DELETE",
                      });
                      await refreshLibrary();
                    }, "השיעור הוסר מהפלייליסט");
                  },
                };
                const totalDuration = video ? video.duration ?? progress[video.id]?.duration : undefined;
                const inProgressText = video
                  ? statusFromRaw(progress[video.id]?.time, totalDuration, progress[video.id]?.done)
                  : null;
                return (
                  <SortableRow key={item.uid} id={item.uid} label={formatLessonTitle(lessonTitle, index + 1)} disabled={savingOrder}
                    move={{ index, total: pl.items.length, onMove: delta => void reorder(arrayMove(pl.items.map(it => it.uid), index, index + delta)) }}>
                    <LessonRow
                      // Titles usually start with the series name already — prefix
                      // it only when it genuinely adds information.
                      title={lessonTitle}
                      number={index + 1}
                      seriesTitle={item.seriesTitle}
                      titlePrefix={titlePrefix}
                      onOpen={() => {
                        if (video) playPlaylist(pl, library.videos, index);
                        else notifyError("הקובץ של השיעור לא נמצא בספרייה");
                      }}
                      pct={video ? pct(video.id) : 0}
                      done={video ? !!progress[video.id]?.done : item.done}
                      // Shows where the lesson stopped and what is left once it is
                      // under way, instead of its static length.
                      duration={inProgressText ? undefined : totalDuration ? formatMark(totalDuration) : undefined}
                      statusText={
                        video
                          ? progress[video.id]?.done
                            ? "הושלם"
                            : (inProgressText ?? undefined)
                          : "הקובץ חסר"
                      }
                      // The same lesson capabilities as everywhere else — a row
                      // must not lose abilities inside a playlist.
                      actions={(video
                        ? [...videoActions(video, { inPlaylist: true }, refresh), removeAction]
                        : [removeAction]
                      ).map((a) => (
                        <IconButton key={a.label} action={a} />
                      ))}
                    />
                  </SortableRow>
                );
              })}
            </SortableList>
          </div>
          <p role="status" className="mt-3 text-[12.5px] text-(--muted)">
            {savingOrder ? "שומר את הסדר…" : "גרור מהידית או השתמש בחצים כדי לשנות את הסדר. הסדר נשמר אוטומטית ומשמש גם לניגון הפלייליסט."}
          </p>
        </>
      )}

      {pickerOpen && (
        <PickLessonsDialog
          pl={pl}
          videos={library.videos}
          onClose={() => setPickerOpen(false)}
          onConfirm={(uids) => void addLessons(uids)}
        />
      )}
    </div>
  );
}
