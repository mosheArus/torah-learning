import { useState } from "react";
import { ArrowLeft, Play, RotateCcw } from "lucide-react";
import { useLibrary } from "../useLibrary";
import { clearMark, clearProgress, marks, progress, pct, remainingMinutes, formatMark } from "../lib/progressStore";
import { playVideo, playCatalogLesson } from "../player/playerStore";
import { planState, usePlan } from "../plan/planStore";
import { openPlanItem } from "../plan/PlanBlocks";
import { go } from "../useRoute";
import { MagenDavid } from "../ui/MagenDavid";
import { artwork } from "../lib/artwork";
import { notify } from "../ui/notify";

export function ContinueCard() {
  const library = useLibrary();
  usePlan();
  const [, refresh] = useState(0);
  const candidates: { title: string; subtitle: string; hint: string; updated: number; percent?: number; open: () => void; reset: () => void }[] = [];
  for (const v of library.videos) {
    const p = progress[v.id];
    if (!p || p.done || p.dismissed || (p.time ?? 0) <= 5) continue;
    const left = remainingMinutes(v.id);
    candidates.push({ title: v.title, subtitle: v.series, hint: left ? `נותרו ${left} דקות בשיעור` : `ממשיכים מדקה ${formatMark(p.time!)}`, updated: p.updatedAt ?? 0, percent: pct(v.id), open: () => playVideo(v), reset: () => clearProgress(v.id) });
  }
  for (const section of library.catalog) for (const series of section.series) for (const l of series.lessons) {
    const mark = marks[l.url];
    if (!mark || mark.seconds <= 5) continue;
    candidates.push({ title: l.title, subtitle: series.title, hint: `עצרנו בדקה ${formatMark(mark.seconds)}${l.media ? "" : " · נפתח באתר מניטו"}`, updated: mark.updatedAt ?? 0,
      open: () => l.media ? playCatalogLesson(l, series.title, { seekTo: mark.seconds }) : window.open(l.url, "_blank", "noopener"), reset: () => clearMark(l.url) });
  }
  const resume = candidates.sort((a, b) => b.updated - a.updated)[0];
  const planned = planState.today?.items.find((i) => !i.done);
  const first = library.videos.find((v) => !progress[v.id]?.done);
  const title = resume?.title ?? planned?.title ?? first?.title ?? "כל לימוד מתחיל בצעד קטן";
  const open = resume?.open ?? (planned ? () => openPlanItem(planned) : first ? () => playVideo(first) : () => go({ view: "videos" }));
  return (
    <section className="illustrated-panel continue-card mb-7 rounded-2xl border border-(--border) bg-(--surface)" aria-label="המשך הלימוד">
      <div className="illustrated-panel__layout">
      <div className="illustrated-panel__copy flex flex-col items-start">
        <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold tracking-wide text-(--muted)"><MagenDavid size={18} className="text-(--progress-fill)" />{resume ? "חוזרים ללימוד שלך" : "זמן לפתוח את הספר"}</div>
        <h2 className="text-[28px] font-semibold leading-snug">{title}</h2>
        <p className="mt-1 text-[14px] text-(--muted)">{resume?.subtitle ?? planned?.trackTitle ?? first?.series ?? "בחר שיעור שמסקרן אותך, בקצב שמתאים לך."}</p>
        {resume && <p className="mt-3 text-[13px] text-(--muted)">{resume.hint}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <button className="learning-primary inline-flex items-center gap-2.5" onClick={open}>
            <Play size={15} fill="currentColor" aria-hidden="true" />{resume ? "המשך ללמוד" : planned || first ? "התחל ללמוד" : "פתח את הספרייה"}<ArrowLeft size={15} aria-hidden="true" />
          </button>
          {resume && (
            <button
              type="button"
              className="learning-secondary inline-flex items-center gap-2"
              onClick={() => {
                resume.reset();
                refresh((value) => value + 1);
                notify("נקודת העצירה אופסה");
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />אפס נקודת עצירה
            </button>
          )}
        </div>
        {resume?.percent != null && <div className="mt-4 h-1 w-full max-w-xs overflow-hidden rounded-full bg-(--progress-track)" role="progressbar" aria-label="התקדמות בשיעור" aria-valuenow={resume.percent} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-(--progress-fill)" style={{ width: `${resume.percent}%` }} /></div>}
      </div>
      <div className="illustrated-panel__art illustrated-panel__art--study">
        <img src={artwork.studyRoom} alt="" width={1376} height={768} loading="lazy" decoding="async" />
      </div>
      </div>
    </section>
  );
}
