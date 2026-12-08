// A downloaded series from the inside: lesson rows with the full capability
// set, and the series-wide toolbar. Port of renderVideoLessons.

import { useMemo, useRef, useState } from "react";
import { postJson, refreshLibrary } from "../api";
import { arrayMove } from "@dnd-kit/sortable";
import { useLibrary } from "../useLibrary";
import { progress, pct, setProgress, clearProgress, formatMark, statusFromRaw } from "../lib/progressStore";
import { confirmModal } from "../ui/dialogs";
import { attempt, notify } from "../ui/notify";
import { SortableList, SortableRow } from "../ui/SortableList";
import { ViewHeader, EmptyState, LessonRow, ToolButton } from "../ui/rows";
import { lessonTitle } from "../lib/lessonTitle";
import { IconButton } from "../ui/icons";
import { videoActions } from "../videoActions";
import { playVideo } from "../player/playerStore";
import { go } from "../useRoute";
import { groupVideos, deleteSeries } from "./VideosView";
import { favoritesFirst, isFavorite, lessonFavoriteKey, localSeriesFavoriteKey, toggleFavorite } from "../favorites";

export function VideoLessonsView({ seriesIndex }: { seriesIndex: number }) {
  const library = useLibrary();
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const videoSeries = useMemo(
    () => favoritesFirst(groupVideos(library.videos), (item) => localSeriesFavoriteKey(item.title), "series"),
    [library.videos, library.favorites]
  );
  const series = videoSeries[seriesIndex];

  if (!series) return <EmptyState>הסדרה לא נמצאה — ייתכן ששמה השתנה.</EmptyState>;
  // A favorite rises to the top, while its lesson number keeps describing its
  // original place in the series rather than becoming a misleading new "1".
  const lessons = favoritesFirst(
    series.lessons.map((lesson, originalIndex) => ({ lesson, originalIndex })),
    ({ lesson }) => lessonFavoriteKey(lesson),
    "lesson"
  );
  const ids = lessons.map(({ lesson }) => lesson.id);
  const reorder = async (order: string[]) => {
    if (saveLock.current || order.every((id, i) => id === ids[i])) return;
    saveLock.current = true;
    setSaving(true);
    try {
      await attempt(async () => {
        await postJson("/api/videos/order", { series: series.title, ids: order });
        await refreshLibrary();
      });
    } finally { saveLock.current = false; setSaving(false); }
  };

  return (
    <div className="p-8">
      <button
        type="button"
        onClick={() => go({ view: "videos" })}
        className="mb-2 text-[13px] text-(--muted) hover:text-(--foreground)"
      >
        → הספרייה
      </button>
      <ViewHeader
        title={series.title}
        sub={`${series.lessons.length} שיעורים`}
        trailing={
          <div className="flex gap-2">
            <ToolButton
              label={isFavorite("series", localSeriesFavoriteKey(series.title)) ? "★ במועדפים" : "☆ הוסף למועדפים"}
              active={isFavorite("series", localSeriesFavoriteKey(series.title))}
              onPress={() => void toggleFavorite("series", localSeriesFavoriteKey(series.title))}
            />
            <ToolButton
              label="סמן הכל כהושלם"
              onPress={() => {
                series.lessons.forEach((v) =>
                  setProgress(v.id, { done: true, dismissed: false, updatedAt: Date.now() })
                );
                refresh();
              }}
            />
            <ToolButton
              label="אפס התקדמות לסדרה"
              onPress={async () => {
                const ok = await confirmModal({
                  title: "איפוס התקדמות לסדרה",
                  body: (
                    <p>
                      ההתקדמות של {series.lessons.length} שיעורים ב״{series.title}״ תימחק. הקבצים יישארו
                      במקומם.
                    </p>
                  ),
                  confirmLabel: "אפס התקדמות",
                });
                if (!ok) return;
                series.lessons.forEach((v) => clearProgress(v.id));
                refresh();
                notify("ההתקדמות של הסדרה אופסה");
              }}
            />
            <ToolButton
              label="מחק את הסדרה"
              danger
              onPress={() => void deleteSeries(series, () => go({ view: "videos" }))}
            />
          </div>
        }
      />
      <div className="flex flex-col gap-0.5">
        <SortableList ids={ids} onReorder={order => void reorder(order)} disabled={saving}>
        {lessons.map(({ lesson: v, originalIndex }, index) => {
          const totalDuration = v.duration ?? progress[v.id]?.duration;
          const inProgressText = statusFromRaw(progress[v.id]?.time, totalDuration, progress[v.id]?.done);
          return (
          <SortableRow key={v.id} id={v.id} label={lessonTitle(v.title, originalIndex + 1)} disabled={saving}
            move={{ index, total: ids.length, onMove: delta => void reorder(arrayMove(ids, index, index + delta)) }}>
          <LessonRow
            title={v.title}
            number={originalIndex + 1}
            seriesTitle={series.title}
            onOpen={() => playVideo(v)}
            pct={pct(v.id)}
            done={!!progress[v.id]?.done}
            // A lesson still under way shows where it stopped and what is left
            // instead of its static length — the length stops being useful the
            // moment it is started.
            duration={inProgressText ? undefined : totalDuration ? formatMark(totalDuration) : undefined}
            statusText={
              progress[v.id]?.done
                ? "הושלם"
                : inProgressText ?? (pct(v.id) > 0 ? `${pct(v.id)}%` : undefined)
            }
            actions={videoActions(v, {}, refresh).map((a) => (
              <IconButton key={a.label} action={a} />
            ))}
          />
          </SortableRow>
          );
        })}
        </SortableList>
      </div>
      {ids.length > 1 && <p role="status" className="mt-3 text-[12.5px] text-(--muted)">{saving ? "שומר את הסדר…" : "גרור מהידית או השתמש בחצים כדי לשנות את סדר השיעורים. הסדר נשמר אוטומטית."}</p>}
    </div>
  );
}
