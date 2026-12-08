import { PinnedAids } from '../aids/PinnedAids';
import { PersonalLearning } from '../learning/PersonalLearning';
// בית — where the day starts: how the learning is going, then what it is for,
// then what is actually on the docket. The library sits below that — it is the
// means, not the point. Port of renderHome.

import { useEffect, useRef, useState } from "react";
import { useLibrary } from "../useLibrary";
import { progress, marks, visited, pct, remainingMinutes } from "../lib/progressStore";
import { LessonRow, SeriesCard } from "../ui/rows";
import { IconButton } from "../ui/icons";
import { videoActions } from "../videoActions";
import { playVideo } from "../player/playerStore";
import { go } from "../useRoute";
import { StatsStrip, TodayBlock, GoalsBlock, SuggestionsBlock } from "../plan/PlanBlocks";
import { planState, startOnboarding, usePlan } from "../plan/planStore";
import { usePlanData } from "./PlanView";
import { TranscribeQueue, avgSeriesPct } from "./VideosView";
import { CatalogLessonRow, sectionIcon } from "./CatalogViews";
import { ContinueCard } from "../learning/ContinueCard";
import { ReviewBlock } from "../learning/ReviewBlock";
import { DailyLearningCards } from "../learning/DailyLearningCards";
import { TodayKnowledgeCards } from "../calendar/TodayKnowledgeCards";
import { Network, ArrowLeft } from "lucide-react";
import { MyVoiceHomeCard } from "../myVoice/MyVoiceHomeCard";

export function HomeView() {
  const library = useLibrary();
  usePlanData();
  usePlan();
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const onboardingTried = useRef(false);

  // First launch with no tracks: offer the schedule once, never as a toll gate.
  useEffect(() => {
    if (onboardingTried.current) return;
    if (planState.settings && !planState.settings.onboarded && !planState.tracks.length) {
      onboardingTried.current = true;
      void startOnboarding();
    }
  }, [planState.settings]);

  const libraryDone = library.videos.filter((v) => progress[v.id]?.done).length;

  const inProgress = library.videos
    .filter((v) => {
      const p = progress[v.id];
      return p && !p.done && !p.dismissed && (p.time ?? 0) > 5;
    })
    .sort((a, b) => (progress[b.id].updatedAt || 0) - (progress[a.id].updatedAt || 0));

  // Marks are keyed by URL only, so the catalog is walked to recover the lesson
  // each one points at — and to drop marks whose link left the catalog.
  const byUrl = new Map<string, { lesson: (typeof library.catalog)[0]["series"][0]["lessons"][0]; seriesTitle: string }>();
  for (const section of library.catalog)
    for (const series of section.series)
      for (const lesson of series.lessons)
        if (!byUrl.has(lesson.url)) byUrl.set(lesson.url, { lesson, seriesTitle: series.title });
  const marked = Object.entries(marks)
    .map(([url, mark]) => {
      const hit = byUrl.get(url);
      return hit ? { ...hit, mark } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => (b.mark.updatedAt || 0) - (a.mark.updatedAt || 0));

  const day = planState.today;

  return (
    <div className="p-8">
      <PersonalLearning />
      <MyVoiceHomeCard />
      <PinnedAids />
      <TodayKnowledgeCards scheduleRestDay={day?.isRestDay} />
      <DailyLearningCards />
      <ContinueCard />
      <StatsStrip />
      <button type="button" onClick={() => go({ view: 'knowledge' })} className="my-6 flex w-full items-center gap-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-start transition-colors hover:bg-(--surface-secondary)">
        <Network size={28} className="shrink-0 text-(--accent)" />
        <span className="flex-1"><span className="block font-display text-[22px]">מפת הידע שלי</span><span className="block text-[13px] text-(--muted)">הספרים, הרעיונות והקשרים — לראות את ההתקדמות ואת מה שהתבהר.</span></span>
        <ArrowLeft size={18} aria-hidden="true" />
      </button>
      <TodayBlock />
      <ReviewBlock />
      <GoalsBlock compact />
      <SuggestionsBlock />

      {/* Background work stays in sight even from the landing view. */}
      <TranscribeQueue />

      {inProgress.length > 0 && (
        <>
          <h2 className="mt-9 mb-3 text-[16px] font-semibold">להמשיך מאיפה שעצרת</h2>
          <div className="flex flex-col gap-0.5">
            {inProgress.slice(0, 6).map((v, index) => (
              <LessonRow
                key={v.id}
                title={v.title}
                number={index + 1}
                seriesTitle={v.series}
                onOpen={() => playVideo(v)}
                pct={pct(v.id)}
                statusText={remainingMinutes(v.id) ? `נותרו ${remainingMinutes(v.id)} דק׳` : undefined}
                actions={videoActions(v, {}, refresh).map((a) => (
                  <IconButton key={a.label} action={a} />
                ))}
              />
            ))}
          </div>
        </>
      )}

      {marked.length > 0 && (
        <>
          <h2 className="mt-9 mb-3 text-[16px] font-semibold">להמשיך באתר מניטו</h2>
          <div className="flex flex-col gap-0.5">
            {marked.slice(0, 6).map(({ lesson, seriesTitle }, index) => (
              <CatalogLessonRow
                key={lesson.url}
                lesson={lesson}
                seriesTitle={seriesTitle}
                titlePrefix={seriesTitle}
                number={index + 1}
                refresh={refresh}
              />
            ))}
          </div>
        </>
      )}

      <h2 className="mt-9 mb-3 text-[16px] font-semibold">ספרייה</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        <SeriesCard
          icon="video"
          title="הספרייה"
          count={`${libraryDone} מתוך ${library.videos.length} הושלמו`}
          pct={avgSeriesPct(library.videos)}
          onOpen={() => go({ view: "videos" })}
        />
        {library.catalog.map((section, i) => {
          const lessons = section.series.flatMap((s) => s.lessons);
          const visitedCount = lessons.filter((l) => visited[l.url]).length;
          return (
            <SeriesCard
              key={section.title}
              icon={sectionIcon(section.icon)}
              title={section.title}
              count={`${visitedCount} מתוך ${lessons.length} הושלמו`}
              pct={lessons.length ? Math.round((visitedCount / lessons.length) * 100) : 0}
              onOpen={() => go({ view: "section", sectionIndex: i })}
            />
          );
        })}
      </div>
    </div>
  );
}
