import { useSyncExternalStore } from "react";
import { apiJson, postJson } from "../api";
import { refreshStatsSoon } from "../plan/planStore";
import { confirmModal, formModal, type FormField } from "../ui/dialogs";
import { notify, notifyError } from "../ui/notify";

export interface DailyDaf {
  date: string;
  title: string;
  assignment: string;
  url: string | null;
  done: boolean;
}

export interface TextAssignment {
  from: number;
  to: number;
  count: number;
  label?: string;
  fromRef?: string;
  toRef?: string;
  sourceUrl?: string;
}

export interface TextPlan {
  source?: { provider: 'sefaria'; title: string; optionKey: string; sourceUrl: string; fetchedAt: number; updateAvailable: boolean } | null;
  planId: number;
  title: string;
  unitSingular: string;
  unitPlural: string;
  firstUnit: number;
  totalUnits: number;
  completedUnits: number;
  remaining: number;
  unitsPerDay: number;
  cadence: "daily" | "study_days";
  deadline: string | null;
  active: boolean;
  percent: number;
  todayEligible: boolean;
  todayDone: boolean;
  assignment: TextAssignment | null;
  nextAssignment: TextAssignment | null;
  finishBy: string | null;
  health: {
    passed: boolean;
    daysLeft: number;
    neededPerDay: number | null;
    onPace: boolean;
  } | null;
}

interface DailyLearningPayload {
  date: string;
  dafYomi: DailyDaf | null;
  plans: TextPlan[];
}

export const dailyLearningState = {
  date: "",
  dafYomi: null as DailyDaf | null,
  plans: [] as TextPlan[],
  loaded: false,
  error: "",
  pending: new Set<string>(),
};

const listeners = new Set<() => void>();
let version = 0;
let loading: Promise<void> | null = null;
let requestVersion = 0;

function emit() {
  version++;
  for (const listener of listeners) listener();
}

export function useDailyLearning(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version
  );
}

export async function loadDailyLearning({ force = false } = {}) {
  if (loading && !force) return loading;
  const request = ++requestVersion;
  loading = apiJson<DailyLearningPayload>("/api/daily-learning")
    .then((payload) => {
      if (request !== requestVersion) return;
      dailyLearningState.error = "";
      dailyLearningState.date = payload?.date || "";
      dailyLearningState.dafYomi = payload?.dafYomi || null;
      dailyLearningState.plans = payload?.plans || [];
      dailyLearningState.loaded = true;
      emit();
    })
    .catch(() => {
      if (request !== requestVersion) return;
      dailyLearningState.error = "לא הצלחנו לטעון את הלימוד היומי";
      dailyLearningState.loaded = true;
      emit();
    })
    .finally(() => {
      if (request === requestVersion) loading = null;
    });
  return loading;
}

export async function setDafDone(done: boolean) {
  const daf = dailyLearningState.dafYomi;
  if (!daf || dailyLearningState.pending.has("daf")) return;
  dailyLearningState.pending.add("daf"); emit();
  try {
    dailyLearningState.dafYomi = await postJson<DailyDaf>(
      "/api/daily-learning/daf-yomi",
      { date: daf.date, done },
      "PATCH"
    );
    emit();
    refreshStatsSoon();
    notify(done ? "הדף של היום הושלם" : "הסימון בוטל");
  } catch (error) {
    notifyError(error instanceof Error ? error.message : "לא הצלחנו לשמור את הסימון");
  } finally { dailyLearningState.pending.delete("daf"); emit(); }
}

export async function setTextPlanDone(plan: TextPlan, done: boolean, extra = false) {
  const key = `plan:${plan.planId}`;
  if (dailyLearningState.pending.has(key)) return;
  dailyLearningState.pending.add(key); emit();
  try {
    const updated = await postJson<TextPlan>(
      `/api/text-plans/${plan.planId}/today`,
      { date: dailyLearningState.date, done, extra, expectedCompletedUnits: plan.completedUnits },
      "PATCH"
    );
    dailyLearningState.plans = dailyLearningState.plans.map((item) =>
      item.planId === plan.planId ? updated : item
    );
    emit();
    refreshStatsSoon();
    notify(extra ? "החלק הנוסף נשמר — ההתקדמות עודכנה" : done ? "הלימוד של היום הושלם" : "כל סימוני היום במסלול בוטלו");
  } catch (error) {
    notifyError(error instanceof Error ? error.message : "לא הצלחנו לשמור את ההתקדמות");
    await loadDailyLearning({ force: true });
  } finally { dailyLearningState.pending.delete(key); emit(); }
}

type Preset = {
  title: string;
  unitSingular: string;
  unitPlural: string;
  firstUnit: number;
};

const PRESETS: Record<string, Preset> = {
  pages: { title: "", unitSingular: "עמוד", unitPlural: "עמודים", firstUnit: 1 },
  mishna_chapters: { title: "משנה ", unitSingular: "פרק", unitPlural: "פרקים", firstUnit: 1 },
  mishnayot: { title: "משנה ", unitSingular: "משנה", unitPlural: "משניות", firstUnit: 1 },
  tanakh: { title: "", unitSingular: "פרק", unitPlural: "פרקים", firstUnit: 1 },
  custom: { title: "", unitSingular: "יחידה", unitPlural: "יחידות", firstUnit: 1 },
};

async function choosePreset(): Promise<Preset | null> {
  const result = await formModal({
    title: "מסלול לימוד חדש",
    intro: "בחר איך נוח לך לחלק את הספר. אחר כך נגדיר את האורך והקצב.",
    fields: [
      {
        name: "preset",
        type: "select",
        label: "סוג המסלול",
        options: [
          { value: "pages", label: "ספר לפי עמודים" },
          { value: "mishna_chapters", label: "משנה לפי פרקים" },
          { value: "mishnayot", label: "משנה לפי משניות" },
          { value: "tanakh", label: "תנ״ך לפי פרקים" },
          { value: "custom", label: "חלוקה אחרת" },
        ],
      },
    ],
    confirmLabel: "המשך",
  });
  return result ? PRESETS[result.preset] || PRESETS.custom : null;
}

export async function textPlanDialog(existing: TextPlan | null = null) {
  const preset = existing
    ? {
        title: existing.title,
        unitSingular: existing.unitSingular,
        unitPlural: existing.unitPlural,
        firstUnit: existing.firstUnit,
      }
    : await choosePreset();
  if (!preset) return;

  const fields: FormField[] = [
    {
      name: "title",
      type: "text",
      label: "שם הספר או המסלול",
      value: preset.title,
      placeholder: "לדוגמה: משנה ברכות",
    },
    {
      name: "unitSingular",
      type: "text",
      label: "שם יחידה אחת",
      value: preset.unitSingular,
      placeholder: "עמוד, פרק, משנה…",
    },
    {
      name: "unitPlural",
      type: "text",
      label: "שם היחידות ברבים",
      value: preset.unitPlural,
      placeholder: "עמודים, פרקים, משניות…",
    },
    {
      name: "firstUnit",
      type: "number",
      label: "מספר היחידה הראשונה",
      value: preset.firstUnit,
      min: 0,
      hint: "בדרך כלל 1; בספר שמתחיל בעמוד ב׳ אפשר לבחור 2",
    },
    {
      name: "totalUnits",
      type: "number",
      label: "כמה יחידות יש בסך הכול",
      value: existing?.totalUnits ?? "",
      min: 1,
      hint: "מספר העמודים, הפרקים או המשניות שברצונך לסיים",
    },
    {
      name: "completedUnits",
      type: "number",
      label: "כמה יחידות כבר סיימת",
      value: existing?.completedUnits ?? 0,
      min: 0,
    },
    {
      name: "unitsPerDay",
      type: "number",
      label: "כמה יחידות בכל יום",
      value: existing?.unitsPerDay ?? 1,
      min: 1,
      hint: "אפשר לבחור יחידה אחת ביום או קצב מהיר יותר",
    },
    {
      name: "cadence",
      type: "select",
      label: "באילו ימים",
      value: existing?.cadence ?? "daily",
      options: [
        { value: "daily", label: "כל יום — כמו דף יומי" },
        { value: "study_days", label: "ימי לימוד — מדלג על שבת וחג" },
      ],
    },
    {
      name: "deadline",
      type: "date",
      label: "תאריך יעד (לא חובה)",
      value: existing?.deadline || "",
      hint: "נחשב אם הקצב שבחרת מספיק כדי להגיע ליעד",
    },
  ];

  const result = await formModal({
    title: existing ? "עריכת מסלול ספר" : "פרטי מסלול הספר",
    intro: existing?.source ? 'החלוקה וההיקף נקבעים מספריא. מספר היחידות שסיימת הוא כמות מצטברת, לא מספר דף. תיקון ההתקדמות מאפס את סימוני הימים הקודמים. לשינוי החלוקה היכנס לספר במפת הידע.' : existing ? undefined : "בכל יום יופיע כאן החלק הבא, וסימון ההשלמה יקדם אותך אוטומטית.",
    fields: fields.map(f => existing?.source && ['unitSingular', 'unitPlural', 'firstUnit', 'totalUnits'].includes(f.name) ? { ...f, disabled: true, hint: 'נקבע אוטומטית לפי מבנה הספר בספריא' } : f),
    confirmLabel: existing ? "שמור" : "צור מסלול",
  });
  if (!result) return;

  const totalUnits = existing?.source ? existing.totalUnits : Number(result.totalUnits);
  const completedUnits = Number(result.completedUnits);
  const unitsPerDay = Number(result.unitsPerDay);
  if (!result.title.trim()) return notifyError("צריך להזין שם לספר או למסלול");
  if (!Number.isInteger(totalUnits) || totalUnits < 1) return notifyError("צריך להזין מספר יחידות תקין");
  if (!Number.isInteger(completedUnits) || completedUnits < 0 || completedUnits > totalUnits) {
    return notifyError("ההתקדמות שכבר הושלמה צריכה להיות בין 0 לאורך הספר");
  }
  if (!Number.isInteger(unitsPerDay) || unitsPerDay < 1) return notifyError("הקצב היומי חייב להיות לפחות יחידה אחת");

  const payload = {
    title: result.title,
    unitSingular: existing?.source ? existing.unitSingular : result.unitSingular,
    unitPlural: existing?.source ? existing.unitPlural : result.unitPlural,
    firstUnit: existing?.source ? existing.firstUnit : Number(result.firstUnit),
    totalUnits,
    completedUnits,
    unitsPerDay,
    cadence: result.cadence,
    deadline: result.deadline || null,
  };

  try {
    if (existing) await postJson(`/api/text-plans/${existing.planId}`, payload, "PATCH");
    else await postJson("/api/text-plans", payload);
    await loadDailyLearning({ force: true });
    refreshStatsSoon();
    notify(existing ? "המסלול עודכן" : "מסלול הספר נוצר");
  } catch (error) {
    notifyError(error instanceof Error ? error.message : "לא הצלחנו לשמור את המסלול");
  }
}

export async function removeTextPlan(plan: TextPlan) {
  const ok = await confirmModal({
    title: "מחיקת מסלול ספר",
    body: (
      <>
        <p>המסלול ״{plan.title}״ וההתקדמות שלו יימחקו.</p>
        <p>הספר עצמו כמובן לא מושפע.</p>
      </>
    ),
    confirmLabel: "מחק",
    danger: true,
  });
  if (!ok) return;

  try {
    await apiJson(`/api/text-plans/${plan.planId}`, { method: "DELETE" });
    dailyLearningState.plans = dailyLearningState.plans.filter((item) => item.planId !== plan.planId);
    emit();
    refreshStatsSoon();
    notify("המסלול נמחק");
  } catch (error) {
    notifyError(error instanceof Error ? error.message : "לא הצלחנו למחוק את המסלול");
  }
}
