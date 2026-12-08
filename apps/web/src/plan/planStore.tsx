// The סדר יום data layer: today's docket, the tracks (goals with a pace), the study
// stats, the calendar month, the track dialogs and the onboarding. Port of
// plan.js minus its DOM builders — those became React components.

import { useSyncExternalStore } from "react";
import { apiJson, postJson } from "../api";
import { setProgress, markVisited, unmarkVisited, flushNow } from "../lib/progressStore";
import { confirmModal, formModal } from "../ui/dialogs";
import { notify, notifyError } from "../ui/notify";

// ---------- Types (shapes served by apps/server schedule/tracks routes) ----------

export interface PlanItem {
  uid: string;
  title: string;
  kind: "local" | "catalog";
  filename: string | null;
  url: string | null;
  trackId: number | null;
  trackTitle?: string;
  seriesTitle?: string;
  done: boolean;
  pinned?: boolean;
  positionSec?: number;
  durationSec?: number;
}

export interface DayStats {
  streak: number;
  bestStreak: number;
  thresholdSeconds: number;
  today: { seconds: number };
  week: { seconds: number; lessonsDone: number; dailyLearningTarget?: number };
  history?: { date: string; hebrew: string; seconds: number; isRestDay: boolean }[];
}

export interface TodayPlan {
  date: string;
  hebrew: string;
  parsha?: string;
  holiday?: string;
  isRestDay: boolean;
  items: PlanItem[];
  stats?: DayStats;
  suggestions?: { label?: string; items: PlanItem[] };
}

export interface Track {
  trackId: number;
  title: string;
  active: boolean;
  seriesId: number | null;
  playlistId: number | null;
  seriesKind?: string;
  seriesTitle?: string;
  section?: string;
  total: number;
  done: number;
  remaining: number;
  percent: number;
  perWeek: number;
  weeklyTarget?: number;
  deadline?: string | null;
  missingSource?: boolean;
  health?: {
    passed?: boolean;
    onPace?: boolean;
    finishBy?: string | null;
    neededPerWeek?: number | null;
    studyDaysLeft?: number;
    neededPerStudyDay?: number | null;
  } | null;
}

export interface TrackSource {
  kind: "playlist" | "local" | "catalog";
  playlistId?: number;
  seriesId?: number;
  title: string;
  remaining: number;
}

export interface CalendarDay {
  date: string;
  hebrew: string;
  weekday: number;
  parsha?: string;
  holiday?: string;
  isRestDay: boolean;
  items: PlanItem[];
  seconds: number;
}

export const planState = {
  today: null as TodayPlan | null,
  tracks: [] as Track[],
  sources: [] as TrackSource[],
  stats: null as DayStats | null,
  settings: null as { onboarded?: boolean } | null,
  month: null as { from: string; to: string; days: CalendarDay[] } | null,
};

const listeners = new Set<() => void>();
let version = 0;
function emit() {
  version++;
  for (const fn of listeners) fn();
}

export function usePlan(): number {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version
  );
}

// ---------- Formatting ----------

export function formatMinutes(seconds: number): string {
  const total = Math.round((seconds || 0) / 60);
  if (total < 60) return `${total} דק׳`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} ש׳ ${m} דק׳` : `${h} ש׳`;
}

export const WEEKDAY_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------- Loading ----------

let planRequest = 0;
let monthRequest = 0;
let statsRequest = 0;
export async function loadPlan() {
  const request = ++planRequest;
  const statsVersion = ++statsRequest;
  const [today, tracks, settings] = await Promise.all([
    apiJson<TodayPlan>("/api/schedule/today").catch(() => null),
    apiJson<{ tracks: Track[]; sources: TrackSource[] }>("/api/tracks").catch(() => ({
      tracks: [],
      sources: [],
    })),
    apiJson<{ onboarded?: boolean }>("/api/settings").catch(() => null),
  ]);
  if (request !== planRequest) return;
  planState.today = today;
  if (statsVersion === statsRequest) planState.stats = today?.stats ?? null;
  planState.tracks = tracks.tracks || [];
  planState.sources = tracks.sources || [];
  planState.settings = settings;
  emit();
}

export async function loadMonth(fromDate: string) {
  const request = ++monthRequest;
  const [y, m] = fromDate.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(y, m, 0).getDate();
  const to = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  const res = await apiJson<{ days: CalendarDay[] }>(`/api/schedule?from=${from}&to=${to}`);
  if (request !== monthRequest) return;
  planState.month = { from, to, days: res.days };
  emit();
}

export async function shiftMonth(delta: number) {
  if (!planState.month) return;
  const [y, m] = planState.month.from.split("-").map(Number);
  const first = new Date(y, m - 1 + delta, 1);
  await loadMonth(`${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-01`);
}

export async function refreshPlan() {
  await loadPlan();
  if (planState.month) await loadMonth(planState.month.from);
}

// The stats strip would otherwise only refresh on navigation, so a lesson
// watched for ten minutes would show today's total as zero the whole time.
let statsTimer: ReturnType<typeof setTimeout> | null = null;
export function refreshStatsSoon() {
  if (statsTimer) clearTimeout(statsTimer);
  statsTimer = setTimeout(async () => {
    try {
      const version = ++statsRequest;
      const stats = await apiJson<DayStats>("/api/study/stats");
      if (version !== statsRequest) return;
      planState.stats = stats;
      emit();
    } catch {}
  }, 400);
}

// ---------- Mutations ----------

export async function updateTrack(trackId: number, patch: Record<string, unknown>) {
  await postJson(`/api/tracks/${trackId}`, patch, "PATCH");
  await refreshPlan();
}

export async function deleteTrack(track: Track) {
  const ok = await confirmModal({
    title: "מחיקת מסלול",
    body: (
      <>
        <p>{track.title} יימחק.</p>
        <p>ההתקדמות בשיעורים עצמם נשארת — רק היעד והקצב נמחקים.</p>
      </>
    ),
    confirmLabel: "מחק",
    danger: true,
  });
  if (!ok) return;
  await apiJson(`/api/tracks/${track.trackId}?purge=1`, { method: "DELETE" });
  notify("המסלול נמחק");
  await refreshPlan();
}

export async function markPlanItemDone(item: PlanItem, done: boolean) {
  if (item.kind === "catalog") {
    if (!item.url) return;
    if (done) markVisited(item.url);
    else unmarkVisited(item.url);
  } else if (item.filename) {
    setProgress(item.filename, { done, dismissed: false, updatedAt: Date.now() });
  }
  await flushNow();
  await refreshPlan();
}

export async function skipPlanItem(item: PlanItem, date: string) {
  const res = await postJson<{ movedTo: string }>("/api/schedule/skip", {
    date,
    uid: item.uid,
    trackId: item.trackId,
  });
  notify(`נדחה ל-${res.movedTo}`);
  await refreshPlan();
}

export async function pinSuggestion(item: PlanItem) {
  await postJson("/api/schedule/pin", { date: planState.today?.date ?? todayKey(), uid: item.uid });
  notify("נוסף לסדר היום");
  await refreshPlan();
}

// ---------- Creating and editing a track ----------

// A source is a playlist ("p:<id>") or a series ("s:<id>") — one select, the
// playlists the user curated leading, and the payload derived from the prefix.
export const sourceValue = (s: TrackSource) => (s.kind === "playlist" ? `p:${s.playlistId}` : `s:${s.seriesId}`);
const sourceLabelOf = (s: TrackSource) => {
  const where = s.kind === "playlist" ? "פלייליסט" : s.kind === "catalog" ? "מניטו" : "סדרה";
  return `${s.title} · ${s.remaining} שיעורים שנותרו (${where})`;
};
const sourcePayload = (value: string) => {
  const id = Number(String(value).slice(2));
  return String(value).startsWith("p:") ? { playlistId: id } : { seriesId: id };
};

export async function trackDialog(existing: Track | null = null) {
  const sources = planState.sources;
  if (!sources.length) {
    notifyError("אין עדיין ממה לבנות מסלול — צור פלייליסט או הורד סדרה");
    return;
  }

  const result = await formModal({
    title: existing ? "עריכת מסלול" : "מסלול לימוד חדש",
    intro: existing
      ? undefined
      : "מסלול הוא יעד עם קצב. בוחרים פלייליסט או סדרה, כמה שיעורים בשבוע, ואם רוצים גם תאריך יעד — וסדר היום נבנה מעצמו.",
    fields: [
      {
        name: "source",
        type: "select",
        label: "מה לומדים",
        value: existing ? (existing.playlistId ? `p:${existing.playlistId}` : `s:${existing.seriesId}`) : undefined,
        disabled: !!existing,
        options: sources.map((s) => ({ value: sourceValue(s), label: sourceLabelOf(s) })),
      },
      { name: "title", type: "text", label: "שם המסלול", value: existing?.title || "", placeholder: "לדוגמה: דף יומי" },
      {
        name: "perWeek",
        type: "number",
        label: "שיעורים בשבוע",
        value: existing?.perWeek ?? 3,
        min: 1,
        hint: "שבתות וחגים לא נספרים — קצב גבוה מפוזר על פני כמה שיעורים ביום",
      },
      {
        name: "deadline",
        type: "date",
        label: "תאריך יעד (לא חובה)",
        value: existing?.deadline || "",
        hint: "אם תגדיר יעד, נגיד לך אם הקצב מספיק",
      },
    ],
    confirmLabel: existing ? "שמור" : "צור מסלול",
  });
  if (!result) return;

  const payload = {
    title: result.title,
    perWeek: Number(result.perWeek),
    deadline: result.deadline || null,
  };

  if (existing) await updateTrack(existing.trackId, payload);
  else {
    await postJson("/api/tracks", { ...payload, ...sourcePayload(result.source) });
    notify("המסלול נוצר");
    await refreshPlan();
  }
}

// ---------- Onboarding ----------
// Runs once, on the first launch with no tracks. All skippable — the app is
// perfectly usable as a plain library, and the schedule should feel like an
// offer rather than a toll gate.

export async function startOnboarding({ force = false } = {}): Promise<boolean> {
  if (!force && (planState.settings?.onboarded || planState.tracks.length)) return false;

  const welcome = await confirmModal({
    title: "ברוך הבא לבית מדרש",
    body: (
      <>
        <p>עד עכשיו זו הייתה ספרייה. אפשר גם להפוך אותה לסדר יום של לימוד:</p>
        <ul className="list-disc ps-5">
          <li>בוחרים סדרה וקצב — וכל יום מחכה לך שיעור אחד</li>
          <li>שבתות וחגים מדולגים, והרצף לא נשבר בגללם</li>
          <li>אם תגדיר תאריך יעד, נגיד לך אם הקצב מספיק</li>
        </ul>
        <p>שתי שאלות ואפשר להתחיל.</p>
      </>
    ),
    confirmLabel: "בוא נתחיל",
    cancelLabel: "אולי אחר כך",
  });

  if (!welcome) {
    await postJson("/api/settings", { onboarded: true });
    notify("אפשר להגדיר מסלול בכל רגע, מתוך ״סדר יום״");
    return false;
  }

  if (!planState.sources.length) {
    notifyError("אין עדיין ממה לבנות מסלול — הורד שיעור או שניים ונחזור לזה");
    return false;
  }

  const answers = await formModal({
    title: "מה תרצה ללמוד?",
    intro: "אפשר לשנות הכל אחר כך, ואפשר להוסיף עוד מסלולים בהמשך.",
    fields: [
      {
        name: "source",
        type: "select",
        label: "במה נתחיל",
        options: planState.sources.map((s) => ({ value: sourceValue(s), label: sourceLabelOf(s) })),
      },
      {
        name: "perWeek",
        type: "number",
        label: "כמה שיעורים בשבוע",
        value: 3,
        min: 1,
        hint: "עדיף קצב שתעמוד בו לאורך זמן מאשר קצב מרשים לשבוע",
      },
      {
        name: "minutes",
        type: "number",
        label: "כמה דקות ביום נחשבות ״למדתי״",
        value: 15,
        min: 5,
        max: 240,
        hint: "זה הסף שקובע אם היום נספר לרצף",
      },
      { name: "deadline", type: "date", label: "תאריך יעד (לא חובה)", value: "" },
    ],
    confirmLabel: "צור לי סדר יום",
  });

  if (!answers) return false;

  await postJson("/api/settings", {
    onboarded: true,
    streakThresholdSeconds: Math.round(Number(answers.minutes) * 60) || 900,
  });

  const source = planState.sources.find((s) => sourceValue(s) === String(answers.source));
  await postJson("/api/tracks", {
    ...sourcePayload(answers.source),
    title: source?.title,
    perWeek: Number(answers.perWeek),
    deadline: answers.deadline || null,
  });

  await refreshPlan();
  notify("סדר היום מוכן. בהצלחה");
  return true;
}
