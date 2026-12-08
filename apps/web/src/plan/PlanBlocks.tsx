// The סדר יום building blocks as React components: the stats strip, today's
// docket, the goals (tracks), the month calendar, the 30-day history bars and
// the seasonal suggestions. Port of plan.js's render* functions.

import { Flame } from "lucide-react";

import { pctFromRaw } from "../lib/progressStore";
import { LessonRow, EmptyState, ToolButton } from "../ui/rows";
import { IconButton } from "../ui/icons";
import { getLibrary } from "../api";
import { playVideo } from "../player/playerStore";
import { notifyError } from "../ui/notify";
import { go } from "../useRoute";
import {
  planState,
  usePlan,
  formatMinutes,
  todayKey,
  WEEKDAY_LETTERS,
  markPlanItemDone,
  skipPlanItem,
  pinSuggestion,
  updateTrack,
  deleteTrack,
  trackDialog,
  startOnboarding,
  shiftMonth,
  type PlanItem,
  type Track,
} from "./planStore";

// A scheduled lesson is opened the way its kind is opened: a local one plays
// in our player, a catalog one opens on the Manitou site.
export function openPlanItem(item: PlanItem) {
  if (item.kind === "catalog") {
    if (item.url) window.open(item.url, "_blank", "noopener");
    return;
  }
  const video = getLibrary().videos.find((v) => v.id === item.filename);
  if (video) return playVideo(video);
  notifyError("הקובץ של השיעור לא נמצא בספרייה");
}

// ---------- The stats strip ----------
// Three numbers, because three is what someone actually takes in at a glance.

function StatCard({
  value,
  unit,
  label,
  hint,
  ring,
  flame,
}: {
  value: string;
  unit?: string;
  label: string;
  hint?: string;
  ring?: number | null;
  flame?: boolean;
}) {
  return (
    <div className="flex-1 rounded-(--radius) border border-(--border) bg-(--surface) p-5">
      <div className="flex items-baseline gap-1.5">
        {flame && <Flame size={20} strokeWidth={1.75} className="text-(--flame)" aria-hidden="true" />}
        <span className="text-2xl font-bold">{value}</span>
        {unit && <span className="text-[13px] text-(--muted)">{unit}</span>}
      </div>
      <div className="mt-1 text-[13px] font-medium">{label}</div>
      {hint && <div className="mt-0.5 text-[13px] text-(--muted)">{hint}</div>}
      {ring != null && (
        <div className="mt-3 h-[5px] overflow-hidden rounded-full bg-(--progress-track)">
          <div className="h-full rounded-full bg-(--progress-fill)" style={{ width: `${ring}%` }} />
        </div>
      )}
    </div>
  );
}

export function StatsStrip() {
  usePlan();
  const s = planState.stats;
  if (!s) return null;

  const quota =
    planState.tracks.reduce((n, t) => n + (t.active ? t.weeklyTarget || 0 : 0), 0) +
    (s.week.dailyLearningTarget || 0);
  const goalMinutes = Math.round(s.thresholdSeconds / 60);
  const todayMet = s.today.seconds >= s.thresholdSeconds;
  const todayParts = formatMinutes(s.today.seconds).split(" ");

  // A deadline raises a fourth question the other three don't answer: is the
  // pace actually going to get there, and if not, how much more it would take.
  const behind = planState.tracks.filter((t) => t.active && t.health && !t.health.passed && !t.health.onPace);
  const neededPerWeek = behind.reduce((n, t) => n + (t.health!.neededPerWeek || 0), 0);

  return (
    <div className="mb-8 flex gap-4">
      <StatCard
        value={String(s.streak)}
        unit={s.streak === 1 ? "יום" : "ימים"}
        label="רצף זמן מתועד"
        hint={s.bestStreak > s.streak ? `השיא שלך: ${s.bestStreak}` : s.streak ? "ממשיכים" : "מתחילים היום"}
        flame={s.streak > 0}
      />
      <StatCard
        value={todayParts[0]}
        unit={todayParts.slice(1).join(" ") || "דק׳"}
        label="זמן מתועד היום"
        hint={
          todayMet
            ? `עברת את היעד (${goalMinutes} דק׳)`
            : `עוד ${Math.max(0, goalMinutes - Math.round(s.today.seconds / 60))} דק׳ ליעד היומי`
        }
        ring={Math.min(100, Math.round((s.today.seconds / s.thresholdSeconds) * 100))}
      />
      <StatCard
        value={String(s.week.lessonsDone)}
        unit={quota ? `מתוך ${quota} יחידות לימוד` : "יחידות לימוד"}
        label="השבוע"
        hint={formatMinutes(s.week.seconds) + " של לימוד"}
        ring={quota ? Math.min(100, Math.round((s.week.lessonsDone / quota) * 100)) : null}
      />
      {behind.length > 0 && neededPerWeek > 0 && (
        <StatCard
          value={String(neededPerWeek)}
          unit="בשבוע"
          label="כדי לעמוד ביעד"
          hint={behind.length === 1 ? behind[0].title : `${behind.length} מסלולים מפגרים אחרי הקצב`}
        />
      )}
    </div>
  );
}

// A month of daily totals as a row of bars — enough to see whether learning is
// a habit yet, which no single number shows.
export function HistoryBars() {
  usePlan();
  const s = planState.stats;
  if (!s?.history?.length) return null;
  const max = Math.max(s.thresholdSeconds, ...s.history.map((d) => d.seconds));

  return (
    <div className="flex h-20 items-end gap-1">
      {s.history.map((day) => (
        <div key={day.date} className="flex h-full flex-1 items-end" title={`${day.hebrew} · ${day.seconds ? formatMinutes(day.seconds) : "לא נלמד"}`}>
          <div
            className={
              "w-full rounded-t " +
              (day.isRestDay
                ? "bg-(--progress-track)"
                : day.seconds >= s.thresholdSeconds
                  ? "bg-(--progress-fill)"
                  : "bg-(--progress-fill)/40")
            }
            style={{ height: `${Math.max(3, Math.round((day.seconds / max) * 100))}%` }}
          />
        </div>
      ))}
    </div>
  );
}

// ---------- Today ----------

function PlanItemRow({ item, date, number }: { item: PlanItem; date: string; number: number }) {
  // Same formula as everywhere else — סדר היום must not disagree with the
  // library about a lesson.
  const pctDone = pctFromRaw(item.positionSec, item.durationSec, item.done);
  return (
    <LessonRow
      title={item.title}
      number={number}
      seriesTitle={item.seriesTitle}
      onOpen={() => openPlanItem(item)}
      pct={pctDone}
      done={item.done}
      isLink={item.kind === "catalog"}
      statusText={item.trackTitle || undefined}
      actions={
        <>
          <IconButton
            action={{
              label: item.done ? "בטל סימון ״הושלם״" : "סמן כהושלם",
              icon: item.done ? "undo" : "check",
              active: item.done,
              run: () => void markPlanItemDone(item, !item.done),
            }}
          />
          <IconButton
            action={{ label: "דחה למחר", icon: "clock", run: () => void skipPlanItem(item, date) }}
          />
        </>
      }
    />
  );
}

export function TodayBlock({ compact = false }: { compact?: boolean }) {
  usePlan();
  const plan = planState.today;
  if (!plan) return null;

  return (
    <section className="mb-9">
      <blockquote className="mb-5 flex items-baseline gap-3 border-s-2 border-(--progress-fill) ps-4">
        <p className="font-display text-[23px] text-(--foreground)">״עשה תורתך קבע״</p>
        <cite className="text-[12px] text-(--muted) not-italic"><a href="https://www.sefaria.org/Pirkei_Avot.1.15?lang=he" target="_blank" rel="noopener noreferrer" className="underline decoration-(--border) underline-offset-4 hover:text-(--link)">שמאי · אבות א, טו</a></cite>
      </blockquote>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[16px] font-semibold">{plan.isRestDay ? "שבת ומועד" : "היום על הפרק"}</h2>
        <div className="text-[13px] text-(--muted)">
          {[plan.hebrew, plan.parsha, plan.holiday].filter(Boolean).join(" · ")}
        </div>
      </div>

      {plan.isRestDay && <p className="mb-3 text-[13px] text-(--muted)">אין שיבוץ אוטומטי בשבת ובחג. שיעורים שננעצו ידנית עדיין מוצגים, והרצף לא נשבר.</p>}
      {!plan.items.length ? (plan.isRestDay ? null : (
        <EmptyState>
          <div className="mb-3">
            {planState.tracks.length
              ? "אין שיעור משובץ להיום לפי הקצב שהגדרת."
              : "עדיין לא הגדרת מסלול לימוד, אז אין מה לשבץ."}
          </div>
          {planState.tracks.length ? (
            <ToolButton label="פתח את סדר היום" onPress={() => go({ view: "plan" })} />
          ) : (
            <ToolButton label="בוא נגדיר מסלול" primary onPress={() => void startOnboarding({ force: true })} />
          )}
        </EmptyState>
      )) : (
        <>
          <div className="flex flex-col gap-0.5">
            {plan.items.map((item, index) => (
              <PlanItemRow key={item.uid + String(item.trackId)} item={item} date={plan.date} number={index + 1} />
            ))}
          </div>
          {!compact && (
            <div className="mt-2">
              <ToolButton label="סדר היום המלא" onPress={() => go({ view: "plan" })} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------- Goals (tracks) ----------

function TrackCard({ track, compact }: { track: Track; compact: boolean }) {
  const sub =
    track.seriesKind === "playlist"
      ? `פלייליסט · ${track.seriesTitle || ""}`.trim()
      : track.seriesKind === "catalog"
        ? `${track.section || "מניטו"} · באתר מניטו`
        : "בספרייה המקומית";
  const studyDays = track.health?.studyDaysLeft;
  const neededPerWeek = track.health?.neededPerWeek;

  return (
    <article
      className={
        "rounded-(--radius) border border-(--border) bg-(--surface) p-5 " + (track.active ? "" : "opacity-60")
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[16px] font-semibold">{track.title}</h3>
          <div className="text-[13px] text-(--muted)">{sub}</div>
        </div>
        {!compact && (
          <div className="flex shrink-0 gap-1">
            <IconButton
              action={{
                label: track.active ? "השהה מסלול" : "הפעל מסלול",
                icon: track.active ? "hide" : "restore",
                run: () => void updateTrack(track.trackId, { active: !track.active }),
              }}
            />
            <IconButton action={{ label: "ערוך", icon: "pencil", run: () => void trackDialog(track) }} />
            <IconButton
              action={{ label: "מחק מסלול", icon: "trash", danger: true, run: () => void deleteTrack(track) }}
            />
          </div>
        )}
      </div>

      <div className="mt-3 h-[5px] overflow-hidden rounded-full bg-(--progress-track)">
        <div className="h-full rounded-full bg-(--progress-fill)" style={{ width: `${track.percent}%` }} />
      </div>

      {!compact && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-(--muted)">
          <span>
            {track.done} מתוך {track.total} שיעורים
          </span>
          <span>{track.weeklyTarget || track.perWeek} בשבוע</span>
          {track.deadline && <span>יעד: {track.deadline}</span>}
        </div>
      )}

      {track.missingSource ? (
        <p className="mt-2 text-[13px] text-(--warning)">
          המקור של המסלול לא נמצא — ייתכן שהסדרה נמחקה או שהקטלוג רוענן.
        </p>
      ) : track.remaining === 0 ? (
        <div className="mt-2 text-[13px] font-medium text-(--done)">סיימת את המסלול. יישר כוח</div>
      ) : track.health && !track.health.passed ? (
        <>
          <div
            className={
              "mt-2 text-[13px] " + (track.health.onPace ? "text-(--done)" : "font-medium text-(--danger)")
            }
          >
            {track.health.onPace
              ? track.health.finishBy === track.deadline
                ? `בקצב הזה תסיים ב-${track.health.finishBy} — בדיוק ביום היעד`
                : `בקצב הזה תסיים ב-${track.health.finishBy || "זמן"} — לפני היעד`
              : neededPerWeek
                ? `בקצב הנוכחי לא תספיק. צריך ${neededPerWeek} בשבוע כדי לעמוד ביעד`
                : "בקצב ובימי הלימוד הנוכחיים לא ניתן להשלים עד היעד"}
          </div>
          {studyDays !== undefined && (
            <div className="mt-1 text-[12px] text-(--muted)">
              {studyDays > 0
                ? `עד היעד נשארו ${track.remaining} שיעורים על פני ${studyDays === 1 ? "יום לימוד אחד" : `${studyDays} ימי לימוד`}${
                    track.health.neededPerStudyDay
                      ? ` — כ-${track.health.neededPerStudyDay} שיעורים בכל יום לימוד`
                      : ""
                  }`
                : "אין עוד ימי לימוד זמינים עד היעד"}
            </div>
          )}
          {!track.health.onPace && neededPerWeek && (
            <div className="mt-2">
              <ToolButton
                label={`העלה ל-${neededPerWeek} בשבוע`}
                onPress={() => void updateTrack(track.trackId, { perWeek: neededPerWeek })}
              />
            </div>
          )}
        </>
      ) : track.health?.passed ? (
        <div className="mt-2 text-[13px] font-medium text-(--danger)">תאריך היעד עבר</div>
      ) : null}
    </article>
  );
}

export function GoalsBlock({ compact = false }: { compact?: boolean }) {
  usePlan();
  return (
    <section className="mb-9">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[16px] font-semibold">המסלולים שלי</h2>
        <div className="text-[13px] text-(--muted)">{planState.tracks.filter((t) => t.active).length} פעילים</div>
      </div>

      {!planState.tracks.length ? (
        <EmptyState>
          <div className="mb-3">מסלול הוא יעד עם קצב: סדרה, כמה שיעורים בשבוע, ואם בא לך — תאריך יעד.</div>
          <ToolButton label="צור מסלול ראשון" primary onPress={() => void startOnboarding({ force: true })} />
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {planState.tracks.map((track) => (
              <TrackCard key={track.trackId} track={track} compact={compact} />
            ))}
          </div>
          {!compact && (
            <div className="mt-3">
              <ToolButton label="מסלול חדש" onPress={() => void trackDialog()} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------- The calendar ----------

export function CalendarBlock() {
  usePlan();
  const month = planState.month;
  if (!month) return null;
  const { from, days } = month;

  const first = days.find((d) => d.date >= from) || days[0];
  const today = todayKey();

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <IconButton action={{ label: "חודש קודם", icon: "restore", run: () => void shiftMonth(-1) }} />
        <div className="text-center">
          <div className="font-semibold">{first ? first.hebrew.split(" ").slice(1).join(" ") : ""}</div>
          <div className="text-[12px] text-(--muted)">
            {new Date(from).toLocaleDateString("he-IL", { month: "long", year: "numeric" })}
          </div>
        </div>
        <IconButton action={{ label: "חודש הבא", icon: "undo", run: () => void shiftMonth(1) }} />
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WEEKDAY_LETTERS.map((letter) => (
          <div key={letter} className="pb-1 text-center text-[12px] font-semibold text-(--muted)">
            {letter}
          </div>
        ))}
        {Array.from({ length: days[0]?.weekday ?? 0 }, (_, i) => (
          <div key={`blank-${i}`} />
        ))}
        {days.map((day) => (
          <div
            key={day.date}
            className={
              "min-h-20 rounded-lg border p-1.5 text-[11.5px] " +
              (day.date === today
                ? "border-(--progress-fill) bg-(--surface)"
                : day.isRestDay
                  ? "border-(--separator) bg-(--surface-secondary)"
                  : "border-(--separator) bg-(--surface) ") +
              (day.date < today ? " opacity-60" : "")
            }
          >
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">{day.hebrew.split(" ")[0]}</span>
              <span className="text-(--muted)">{Number(day.date.slice(8))}</span>
            </div>
            {day.holiday ? (
              <div className="truncate text-(--progress-fill)">{day.holiday}</div>
            ) : day.weekday === 6 && day.parsha ? (
              <div className="truncate text-(--muted)">{day.parsha.replace("פרשת ", "")}</div>
            ) : null}
            {day.items.map((item, i) => (
              <button
                key={item.uid + String(i)}
                type="button"
                onClick={() => openPlanItem(item)}
                title={`${item.title}${item.trackTitle ? ` · ${item.trackTitle}` : ""}`}
                className={
                  "mt-0.5 block w-full truncate rounded px-1 text-start " +
                  (item.done
                    ? "bg-(--progress-track) text-(--muted) line-through"
                    : "bg-(--progress-fill)/15 text-(--foreground) hover:bg-(--progress-fill)/30")
                }
              >
                {item.title}
              </button>
            ))}
            {day.seconds > 0 && <div className="mt-0.5 text-(--done)">{formatMinutes(day.seconds)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Suggestions ----------

export function SuggestionsBlock() {
  usePlan();
  const sug = planState.today?.suggestions;
  if (!sug?.items?.length) return null;

  return (
    <section className="mt-9">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[16px] font-semibold">מתאים לתקופה</h2>
        <div className="text-[13px] text-(--muted)">{sug.label || ""}</div>
      </div>
      <div className="flex flex-col gap-0.5">
        {sug.items.map((item, index) => (
          <LessonRow
            key={item.uid}
            title={item.title}
            number={index + 1}
            seriesTitle={item.seriesTitle}
            onOpen={() => openPlanItem(item)}
            isLink={item.kind === "catalog"}
            statusText={item.seriesTitle || undefined}
            actions={<IconButton action={{ label: "שבץ להיום", icon: "check", run: () => void pinSuggestion(item) }} />}
          />
        ))}
      </div>
    </section>
  );
}
