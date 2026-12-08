import { useEffect, type ReactNode } from "react";
import { BookMarked, Check, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ProgressSliver, ToolButton } from "../ui/rows";
import { paperSurfaceStyle } from "../lib/artwork";
import {
  dailyLearningState,
  loadDailyLearning,
  removeTextPlan,
  setDafDone,
  setTextPlanDone,
  textPlanDialog,
  useDailyLearning,
  type TextAssignment,
  type TextPlan,
} from "./dailyLearningStore";

const dateLabel = (date: string | null) => {
  if (!date) return "";
  return new Date(`${date}T12:00:00`).toLocaleDateString("he-IL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

function assignmentLabel(plan: TextPlan, assignment: TextAssignment) {
  if (assignment.label) return assignment.label;
  return assignment.count === 1
    ? `${plan.unitSingular} ${assignment.from}`
    : `${plan.unitPlural} ${assignment.from}–${assignment.to}`;
}

function CardShell({ children, done = false }: { children: ReactNode; done?: boolean }) {
  return (
    <article
      style={paperSurfaceStyle}
      className={
        "paper-surface paper-card relative flex min-h-64 flex-col overflow-hidden rounded-(--radius) border bg-(--surface) " +
        (done ? "border-(--done)/60" : "border-(--border)")
      }
    >
      {children}
    </article>
  );
}

function DafYomiCard() {
  const daf = dailyLearningState.dafYomi;
  if (!daf) return null;

  return (
    <CardShell done={daf.done}>
      <div className="series-cover flex items-center justify-between px-5 py-3.5 text-(--accent)" data-kind="book">
        <span className="text-[12px] font-medium">המחזור העולמי · כל יום</span>
        <BookMarked size={21} strokeWidth={1.5} aria-hidden="true" />
      </div>
      <div className="paper-card__body flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[20px] font-semibold">דף יומי</h3>
            <p className="mt-0.5 text-[12px] text-(--muted)">הדף של {dateLabel(daf.date)}</p>
          </div>
          {daf.done && (
            <span className="flex items-center gap-1 rounded-full bg-(--done)/12 px-2.5 py-1 text-[12px] font-medium text-(--done)">
              <Check size={13} aria-hidden="true" /> הושלם
            </span>
          )}
        </div>
        <p className="mt-5 font-display text-[25px] font-semibold text-(--foreground)">{daf.assignment}</p>
        <div className="mt-auto flex flex-wrap gap-2 pt-6">
          {daf.url && (
            <ToolButton
              label="פתח בספריא"
              onPress={() => window.open(daf.url!, "_blank", "noopener")}
            />
          )}
          <button
            type="button"
            disabled={dailyLearningState.pending.has("daf")}
          onClick={() => void setDafDone(!daf.done)}
            className={daf.done ? "learning-secondary inline-flex items-center gap-2" : "learning-primary inline-flex items-center gap-2"}
          >
            {daf.done ? <RotateCcw size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
            {daf.done ? "בטל סימון" : "סיימתי היום"}
          </button>
        </div>
      </div>
    </CardShell>
  );
}

function TextPlanCard({ plan }: { plan: TextPlan }) {
  const finished = plan.remaining === 0;
  const assignment = plan.assignment;
  const nextUnit = plan.firstUnit + plan.completedUnits;
  const paceWarning = plan.health && !plan.health.onPace;

  return (
    <CardShell done={plan.todayDone || finished}>
      <div className="series-cover flex items-center justify-between px-5 py-3.5 text-(--accent)" data-kind="book">
        <span className="text-[12px] font-medium">
          {plan.unitsPerDay} {plan.unitsPerDay === 1 ? plan.unitSingular : plan.unitPlural} · {plan.cadence === "daily" ? "כל יום" : "ימי לימוד"}
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => void textPlanDialog(plan)}
            aria-label={`ערוך את ${plan.title}`}
            className="grid size-7 place-items-center rounded-md hover:bg-(--surface) focus-visible:outline-2 focus-visible:outline-(--focus)"
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void removeTextPlan(plan)}
            aria-label={`מחק את ${plan.title}`}
            className="grid size-7 place-items-center rounded-md hover:bg-(--danger)/10 hover:text-(--danger) focus-visible:outline-2 focus-visible:outline-(--focus)"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="paper-card__body flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[20px] font-semibold leading-snug">{plan.title}</h3>
          {plan.todayDone && !finished && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-(--done)/12 px-2.5 py-1 text-[12px] font-medium text-(--done)">
              <Check size={13} aria-hidden="true" /> הושלם
            </span>
          )}
        </div>

        {finished ? (
          <div className="mt-5">
            <p className="font-display text-[23px] font-semibold text-(--done)">{plan.source ? 'סיימת את כל יחידות המסלול. יישר כוח' : 'סיימת את הספר. יישר כוח'}</p>
            <p className="mt-1 text-[13px] text-(--muted)">{plan.totalUnits} {plan.unitPlural} הושלמו</p>
          </div>
        ) : assignment ? (
          <div className="mt-5">
            <p className="text-[12px] font-medium text-(--muted)">{plan.todayDone ? "הושלם היום" : "הלימוד להיום"}</p>
            <p className="mt-0.5 font-display text-[25px] font-semibold">{assignmentLabel(plan, assignment)}</p>
          </div>
        ) : (
          <div className="mt-5">
            <p className="text-[12px] font-medium text-(--muted)">היום מנוחה במסלול הזה</p>
            <p className="mt-0.5 font-display text-[22px] font-semibold">
              הבא: {plan.nextAssignment?.label || `${plan.unitSingular} ${nextUnit}`}
            </p>
          </div>
        )}

        <div className="mt-auto pt-5">
          {plan.source && <p className="mb-2 text-[12px] text-(--muted)">היקף וחלוקה לפי ספריא{plan.source.updateAvailable ? ' · המבנה במקור השתנה; מסלול זה שומר על החלוקה הקודמת' : ''}</p>}
          {(assignment?.sourceUrl || plan.nextAssignment?.sourceUrl || plan.source?.sourceUrl) && <a className="learning-secondary mb-3 inline-block" href={assignment?.sourceUrl || plan.nextAssignment?.sourceUrl || plan.source?.sourceUrl} target="_blank" rel="noopener noreferrer">פתח בספריא ↗</a>}
          <div className="mb-2 flex justify-between gap-3 text-[12px] text-(--muted)">
            <span>{plan.completedUnits} מתוך {plan.totalUnits} {plan.unitPlural}</span>
            <span>{plan.percent}%</span>
          </div>
          <ProgressSliver pct={plan.percent} done={finished} />
          <p className={"mt-2 text-[12px] " + (paceWarning ? "font-medium text-(--danger)" : "text-(--muted)")}>
            {finished
              ? "המסלול הושלם"
              : plan.health?.passed
                ? "תאריך היעד עבר — אפשר לערוך יעד או להעלות את הקצב"
                : paceWarning
                ? plan.health!.neededPerDay
                  ? `כדי לעמוד ביעד צריך ${plan.health!.neededPerDay} ${plan.unitPlural} ביום`
                  : "אין עוד ימי לימוד לפני היעד שבחרת"
                : plan.finishBy
                  ? `בקצב הזה מסיימים ב-${dateLabel(plan.finishBy)}`
                  : "מועד הסיום יחושב לפי הקצב"}
          </p>
          {plan.todayDone && plan.nextAssignment && <div className="mt-4 rounded-lg border border-(--border) p-3">
            <p className="text-[12px] text-(--muted)">אפשר להמשיך: {assignmentLabel(plan, plan.nextAssignment)}</p>
            <button type="button" className="learning-primary mt-2" disabled={dailyLearningState.pending.has(`plan:${plan.planId}`)} onClick={() => void setTextPlanDone(plan, true, true)}>סיימתי גם את החלק הבא</button>
          </div>}
          {assignment && (!finished || plan.todayDone) && (
            <button
              type="button"
              disabled={dailyLearningState.pending.has(`plan:${plan.planId}`)}
              onClick={() => void setTextPlanDone(plan, !plan.todayDone)}
              className={(plan.todayDone ? "learning-secondary" : "learning-primary") + " mt-4 inline-flex items-center gap-2"}
            >
              {plan.todayDone ? <RotateCcw size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              {plan.todayDone ? "בטל את לימוד היום" : "סיימתי את החלק"}
            </button>
          )}
        </div>
      </div>
    </CardShell>
  );
}

function AddPlanCard() {
  return (
    <button
      type="button"
      onClick={() => void textPlanDialog()}
      className="group grid min-h-64 place-items-center rounded-(--radius) border border-dashed border-(--border) bg-(--surface)/40 p-6 text-center transition-colors hover:border-(--progress-fill) hover:bg-(--surface) focus-visible:outline-2 focus-visible:outline-(--focus)"
    >
      <span>
        <span className="mx-auto grid size-11 place-items-center rounded-full bg-(--surface-secondary) text-(--accent) transition-transform group-hover:scale-105">
          <Plus size={21} aria-hidden="true" />
        </span>
        <span className="mt-3 block font-display text-[19px] font-semibold">מסלול ספר חדש</span>
        <span className="mt-1 block max-w-56 text-[12.5px] leading-relaxed text-(--muted)">
          משנה, תנ״ך או כל ספר — בוחרים אורך וקצב ומתקדמים בכל יום
        </span>
      </span>
    </button>
  );
}

export function DailyLearningCards() {
  useDailyLearning();
  useEffect(() => {
    const refresh = () => { void loadDailyLearning(); };
    refresh();
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer); };
  }, []);

  if (!dailyLearningState.loaded) return <p role="status">טוען מסלולי ספרים…</p>;
  if (dailyLearningState.error) return <div role="alert" className="mb-6">{dailyLearningState.error} <button className="learning-secondary" onClick={() => void loadDailyLearning({ force: true })}>נסה שוב</button></div>;

  return (
    <section className="mb-9" aria-labelledby="daily-learning-title">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <h2 id="daily-learning-title" className="text-[18px] font-semibold">דף יומי ומסלולי ספרים</h2>
          <p className="mt-0.5 text-[12.5px] text-(--muted)">מעקב לפי יחידות: מסיימים את החלק, והמערכת מציעה את הבא</p>
        </div>
        <button type="button" onClick={() => void textPlanDialog()} className="text-[13px] text-(--link) hover:underline">
          + הוסף מסלול
        </button>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <DafYomiCard />
        {dailyLearningState.plans.map((plan) => <TextPlanCard key={plan.planId} plan={plan} />)}
        <AddPlanCard />
      </div>
    </section>
  );
}
