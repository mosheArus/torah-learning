// חיפוש — title matches from the local library and the Manitou catalog, then
// (async, below) the "where did the Rav talk about X" hits from the transcript
// index, each snippet seeking straight to its second. Port of renderSearch +
// renderTranscriptHits.

import { useEffect, useState } from "react";
import { apiJson, type Video } from "../api";
import { useLibrary } from "../useLibrary";
import { progress, pct, formatMark, statusFromRaw } from "../lib/progressStore";
import { ViewHeader, EmptyState, LessonRow } from "../ui/rows";
import { playVideo } from "../player/playerStore";
import { CatalogLessonRow } from "./CatalogViews";
import { favoriteAction, favoritesFirst, lessonFavoriteKey } from "../favorites";
import { IconButton } from "../ui/icons";
import { videoActions } from "../videoActions";

interface TranscriptHit {
  id: string;
  uid: string | null;
  title: string;
  series: string;
  total: number;
  matches: { start: number; end: number; text: string }[];
}

// Escape nothing here — React escapes text; we split on the query tokens and
// wrap the matches in <mark> so nothing from a transcript can inject markup.
function Snippet({ text, query }: { text: string; query: string }) {
  const tokens = query.split(/\s+/).filter(Boolean);
  if (!tokens.length) return <>{text}</>;
  const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-sm bg-(--flame)/25 px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export function SearchView({ query }: { query: string }) {
  const library = useLibrary();
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const [hits, setHits] = useState<TranscriptHit[] | null>(null);

  useEffect(() => {
    let stale = false;
    setHits(null);
    apiJson<{ lessons: TranscriptHit[] }>(`/api/search/transcripts?q=${encodeURIComponent(query)}`)
      .then((res) => {
        // The user kept typing — these results answer a stale question.
        if (!stale) setHits(res.lessons ?? []);
      })
      .catch(() => {
        if (!stale) setHits([]);
      });
    return () => {
      stale = true;
    };
  }, [query]);

  const q = query.trim().toLowerCase();
  const localMatches = favoritesFirst(library.videos.filter(
    (v) => v.title.toLowerCase().includes(q) || v.series.toLowerCase().includes(q)
  ), lessonFavoriteKey, "lesson");
  const catalogMatches = favoritesFirst(library.catalog.flatMap((section) =>
    section.series.flatMap((s) =>
      s.lessons
        .filter((l) => l.title.toLowerCase().includes(q) || s.title.toLowerCase().includes(q))
        .map((l) => ({ lesson: l, seriesTitle: s.title }))
    )
  ), ({ lesson }) => lessonFavoriteKey(lesson), "lesson");
  const count = localMatches.length + catalogMatches.length;

  const localRow = (v: Video, index: number) => {
    const totalDuration = v.duration ?? progress[v.id]?.duration;
    const inProgressText = statusFromRaw(progress[v.id]?.time, totalDuration, progress[v.id]?.done);
    return (
      <LessonRow
        key={v.id}
        title={v.title}
        number={index + 1}
        seriesTitle={v.series}
        titlePrefix={v.series}
        onOpen={() => playVideo(v)}
        pct={pct(v.id)}
        done={!!progress[v.id]?.done}
        // Shows where the lesson stopped and what is left once it is under
        // way, instead of its static length.
        duration={inProgressText ? undefined : totalDuration ? formatMark(totalDuration) : undefined}
        statusText={progress[v.id]?.done ? "הושלם" : (inProgressText ?? undefined)}
        actions={videoActions(v, {}, refresh).map((action) => <IconButton key={action.label} action={action} />)}
      />
    );
  };

  return (
    <div className="p-8">
      <ViewHeader title={`תוצאות חיפוש: "${query}"`} />

      {!count ? (
        <EmptyState>לא נמצאו תוצאות בשמות השיעורים.</EmptyState>
      ) : (
        <div className="flex flex-col gap-0.5">
          {localMatches.map(localRow)}
          {catalogMatches.map(({ lesson, seriesTitle }, index) => (
            <CatalogLessonRow
              key={lesson.url}
              lesson={lesson}
              seriesTitle={seriesTitle}
              titlePrefix={seriesTitle}
              number={localMatches.length + index + 1}
              refresh={refresh}
            />
          ))}
        </div>
      )}

      {hits && hits.length > 0 && (
        <>
          <h2 className="mt-8 mb-2 text-[15px] font-bold">מתוך התמלולים</h2>
          <div className="flex flex-col gap-1">
            {favoritesFirst(hits, (hit) => hit.uid ?? `local-file:${hit.id}`, "lesson").map((hit, index) => {
              const v = library.videos.find((x) => x.id === hit.id);
              if (!v) return null;
              return (
                <div key={hit.id}>
                  <LessonRow
                    title={v.title}
                    number={index + 1}
                    seriesTitle={v.series}
                    titlePrefix={v.series}
                    onOpen={() => playVideo(v, { seekTo: hit.matches[0]?.start ?? 0 })}
                    done={!!progress[v.id]?.done}
                    statusText={hit.total === 1 ? "מופע אחד" : `${hit.total} מופעים`}
                    actions={[favoriteAction("lesson", lessonFavoriteKey(v))].map((action) => <IconButton key={action.label} action={action} />)}
                  />
                  <div className="ms-11 flex flex-col gap-0.5">
                    {hit.matches.slice(0, 3).map((match, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => playVideo(v, { seekTo: match.start })}
                        className="flex items-baseline gap-2.5 rounded-lg px-2 py-1 text-start hover:bg-(--surface-secondary)"
                      >
                        <span className="shrink-0 rounded-full border border-(--border) bg-(--field-background) px-2 text-[12px] font-semibold text-(--progress-fill)">
                          {formatMark(match.start)}
                        </span>
                        <span className="min-w-0 flex-1 text-[13px] leading-relaxed text-(--muted)">
                          <Snippet text={match.text} query={query} />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
