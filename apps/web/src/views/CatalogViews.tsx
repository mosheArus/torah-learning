// ארכיון מניטו — the section grid and the series lesson list, ported from the
// vanilla renderSection / renderCatalogSeries / catalogActions / markAction.
// Two progress models live here: a lesson with direct media streams in our
// player (auto-marked), a page without media opens on the site and carries the
// user's typed "איפה עצרתי" mark.

import { useState } from "react";
import type { CatalogLesson, CatalogSection } from "../api";
import { useLibrary } from "../useLibrary";
import {
  visited,
  marks,
  markVisited,
  unmarkVisited,
  setMark,
  clearMark,
  formatMark,
  parseMarkInput,
} from "../lib/progressStore";
import { confirmModal, promptModal } from "../ui/dialogs";
import { notify, notifyError } from "../ui/notify";
import { ViewHeader, EmptyState, LessonRow, SeriesCard } from "../ui/rows";
import { IconButton, type RowAction } from "../ui/icons";
import { go } from "../useRoute";
import { playCatalogLesson } from "../player/playerStore";
import { startDownload } from "../jobs/jobsStore";
import { catalogSeriesFavoriteKey, favoriteAction, favoritesFirst, isFavorite, lessonFavoriteKey, toggleFavorite } from "../favorites";

// The catalog's own section icon names, normalised to the kind keys SeriesCard
// resolves into Lucide line icons — never emoji, whose own colors fight the
// palette and render differently per OS. Anything unmapped falls back to the
// generic collection icon.
const SECTION_KINDS: Record<string, string> = {
  audio: "audio",
  video: "video",
  book: "book",
  scroll: "book",
  article: "article",
  collection: "collection",
};

export function sectionIcon(icon: string): string {
  return SECTION_KINDS[icon] ?? "collection";
}

export function openExternal(url: string) {
  window.open(url, "_blank", "noopener");
}

export function openCatalogLesson(l: CatalogLesson, seriesTitle: string) {
  if (l.media) playCatalogLesson(l, seriesTitle);
  else openExternal(l.url);
}

function markAction(l: CatalogLesson, refresh: () => void): RowAction {
  const mark = marks[l.url];
  return {
    label: mark ? `עצרתי ב-${formatMark(mark.seconds)} — עדכון` : "איפה עצרתי",
    icon: "clock",
    active: !!mark,
    run: async () => {
      const answer = await promptModal({
        title: "איפה עצרתי",
        body: (
          <>
            <p>{l.title}</p>
            <p className="text-[12.5px] text-(--muted)">
              אפשר לכתוב <strong>45</strong> (דקה 45), <strong>12:34</strong> או <strong>1:02:03</strong>. שדה
              ריק מוחק את הסימון.
            </p>
          </>
        ),
        value: mark ? formatMark(mark.seconds) : "",
        placeholder: "12:34",
        confirmLabel: "שמור",
      });
      if (answer === null) return;
      if (!answer.trim()) {
        clearMark(l.url);
        refresh();
        return notify("הסימון נמחק");
      }
      const seconds = parseMarkInput(answer);
      if (seconds === null) return notifyError("לא הצלחתי לקרוא את הזמן. נסה 45 או 12:34");
      setMark(l.url, seconds);
      refresh();
      notify(`נשמר: עצרת ב-${formatMark(seconds)}`);
    },
  };
}

export function catalogActions(l: CatalogLesson, refresh: () => void): RowAction[] {
  const actions: (RowAction | null)[] = [
    favoriteAction("lesson", lessonFavoriteKey(l)),
    l.uid ? { label: "מה פגש אותי כאן?", icon: "voicePerson", run: () => go({ view: "voice", sourceUid: l.uid, sourceTitle: l.title }) } : null,
    // When the lesson plays inside our player, the site itself moves to a side
    // action; without media the row itself opens the site.
    l.media ? { label: "פתח באתר מניטו", icon: "external", run: () => openExternal(l.url) } : null,
    markAction(l, refresh),
    marks[l.url]
      ? {
          label: `נקה את הסימון ״עצרתי ב-${formatMark(marks[l.url].seconds)}״`,
          icon: "reset",
          alwaysVisible: true,
          run: () => {
            clearMark(l.url);
            refresh();
            notify("נקודת העצירה אופסה — השיעור יתחיל מההתחלה");
          },
        }
      : null,
    {
      label: visited[l.url] ? "בטל סימון ״הושלם״" : "סמן כהושלם",
      icon: visited[l.url] ? "undo" : "check",
      active: !!visited[l.url],
      run: () => {
        if (visited[l.url]) unmarkVisited(l.url);
        else markVisited(l.url);
        refresh();
      },
    },
    {
      label: "הורד לספרייה",
      icon: "download",
      run: () => {
        startDownload(l.url, l.title);
        notify("ההורדה החלה — המעקב בעמוד ״הספרייה״. העותק המקומי שומר התקדמות נפרדת מהארכיון.");
      },
    },
    {
      label: "העתק קישור",
      icon: "copy",
      run: () => {
        if (!navigator.clipboard) return notifyError("ההעתקה אינה נתמכת בדפדפן הזה");
        navigator.clipboard.writeText(l.url).then(
          () => notify("הקישור הועתק"),
          () => notifyError("ההעתקה נכשלה")
        );
      },
    },
  ];
  return actions.filter(Boolean) as RowAction[];
}

export function CatalogLessonRow({
  lesson,
  seriesTitle,
  titlePrefix,
  number,
  refresh,
}: {
  lesson: CatalogLesson;
  seriesTitle: string;
  titlePrefix?: string;
  number?: number;
  refresh: () => void;
}) {
  return (
    <LessonRow
      title={lesson.title}
      number={number}
      seriesTitle={seriesTitle}
      titlePrefix={titlePrefix}
      onOpen={() => openCatalogLesson(lesson, seriesTitle)}
      done={!!visited[lesson.url]}
      isLink={!lesson.media}
      statusText={marks[lesson.url] ? `עצרתי ב-${formatMark(marks[lesson.url].seconds)}` : undefined}
      actions={catalogActions(lesson, refresh).map((a) => (
        <IconButton key={a.label} action={a} />
      ))}
    />
  );
}

export function CatalogSectionView({ sectionIndex }: { sectionIndex: number }) {
  const library = useLibrary();
  const [, bump] = useState(0);
  const section: CatalogSection | undefined = library.catalog[sectionIndex];
  if (!section) return <EmptyState>הקטלוג עדיין נטען…</EmptyState>;
  const series = favoritesFirst(
    section.series.map((item, index) => ({ item, index })),
    ({ item }) => catalogSeriesFavoriteKey(section.title, item.title),
    "series"
  );

  return (
    <div className="p-8">
      <ViewHeader title={section.title} sub={`${section.series.length} סדרות`} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {series.map(({ item: s, index }) => {
          const visitedCount = s.lessons.filter((l) => visited[l.url]).length;
          const pct = Math.round((visitedCount / s.lessons.length) * 100);
          return (
            <SeriesCard
              key={s.title}
              icon={sectionIcon(section.icon)}
              title={s.title}
              detailsKey={JSON.stringify(["catalog", section.title, s.title])}
              favorite={{
                active: isFavorite("series", catalogSeriesFavoriteKey(section.title, s.title)),
                onToggle: () => toggleFavorite("series", catalogSeriesFavoriteKey(section.title, s.title)),
              }}
              count={`${visitedCount} מתוך ${s.lessons.length} הושלמו`}
              pct={pct}
              done={pct === 100}
              onOpen={() => {
                bump((n) => n + 1);
                go({ view: "series", sectionIndex, seriesIndex: index });
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function CatalogSeriesView({ sectionIndex, seriesIndex }: { sectionIndex: number; seriesIndex: number }) {
  const library = useLibrary();
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const section = library.catalog[sectionIndex];
  const series = section?.series[seriesIndex];
  if (!section || !series) return <EmptyState>הקטלוג עדיין נטען…</EmptyState>;
  const lessons = favoritesFirst(
    series.lessons.map((lesson, index) => ({ lesson, index })),
    ({ lesson }) => lessonFavoriteKey(lesson),
    "lesson"
  );

  const markAll = async (markDone: boolean) => {
    const ok = await confirmModal({
      title: markDone ? "סימון כל הסדרה כהושלמה" : "ניקוי סימוני ההשלמה של הסדרה",
      body: <p>{series.lessons.length} שיעורים בסדרה ״{series.title}״.</p>,
      confirmLabel: markDone ? "סמן הכל" : "נקה הכל",
      danger: !markDone,
    });
    if (!ok) return;
    series.lessons.forEach((l) => (markDone ? markVisited(l.url) : unmarkVisited(l.url)));
    refresh();
  };

  return (
    <div className="p-8">
      <button
        type="button"
        onClick={() => go({ view: "section", sectionIndex })}
        className="mb-2 text-[13px] text-(--muted) hover:text-(--foreground)"
      >
        → {section.title}
      </button>
      <ViewHeader
        title={series.title}
        sub={`${series.lessons.length} שיעורים · אתר מכון מניטו`}
        trailing={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void toggleFavorite("series", catalogSeriesFavoriteKey(section.title, series.title))}
              className={
                "rounded-lg border px-3 py-1.5 text-[13px] transition-colors " +
                (isFavorite("series", catalogSeriesFavoriteKey(section.title, series.title))
                  ? "border-(--flame) text-(--flame)"
                  : "border-(--border) text-(--muted) hover:border-(--flame) hover:text-(--flame)")
              }
            >
              {isFavorite("series", catalogSeriesFavoriteKey(section.title, series.title)) ? "★ במועדפים" : "☆ הוסף למועדפים"}
            </button>
            <button
              type="button"
              onClick={() => markAll(true)}
              className="rounded-lg border border-(--border) px-3 py-1.5 text-[13px] text-(--muted) transition-colors hover:border-(--progress-fill) hover:text-(--progress-fill)"
            >
              סמן הכל כהושלם
            </button>
            <button
              type="button"
              onClick={() => markAll(false)}
              className="rounded-lg border border-(--border) px-3 py-1.5 text-[13px] text-(--muted) transition-colors hover:border-(--danger) hover:text-(--danger)"
            >
              נקה סימוני השלמה
            </button>
          </div>
        }
      />
      <div className="flex flex-col gap-0.5">
        {lessons.map(({ lesson, index }) => (
          <CatalogLessonRow key={lesson.url} lesson={lesson} seriesTitle={series.title} number={index + 1} refresh={refresh} />
        ))}
      </div>
    </div>
  );
}
