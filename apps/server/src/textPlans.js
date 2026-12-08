import { all, get, run, tx } from "./db.js";
import { addDays, dayInfo, todayKey } from "./hebcal.js";
import { planSource, sourceAssignment, cachedBook } from './bookSources.js';

const now = () => Date.now();
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
const cleanText = (value, fallback = "") => String(value || "").trim() || fallback;
const cleanInt = (value, fallback, min = 0) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
};
const cleanDeadline = (value) => (isDate(value) ? String(value) : null);
const cleanCadence = (value) => (value === "study_days" ? "study_days" : "daily");

const isPlanDay = (cadence, date) => cadence === "daily" || !dayInfo(date).isRestDay;

function eligibleDays(from, to, cadence) {
  if (!isDate(to) || to < from) return 0;
  let count = 0;
  for (let date = from, guard = 0; date <= to && guard < 4000; date = addDays(date, 1), guard++) {
    if (isPlanDay(cadence, date)) count++;
  }
  return count;
}

function projectFinish(remaining, perDay, cadence, from, todayDone) {
  if (remaining <= 0) return from;
  let left = remaining;
  let date = todayDone ? addDays(from, 1) : from;
  for (let guard = 0; guard < 20000; guard++, date = addDays(date, 1)) {
    if (!isPlanDay(cadence, date)) continue;
    left -= perDay;
    if (left <= 0) return date;
  }
  return null;
}

function deadlineHealth(row, remaining, date, todayDone) {
  if (!row.deadline) return null;
  const start = todayDone ? addDays(date, 1) : date;
  const daysLeft = eligibleDays(start, row.deadline, row.cadence);
  const neededPerDay = remaining > 0 && daysLeft > 0 ? Math.ceil(remaining / daysLeft) : remaining > 0 ? null : 0;
  return {
    passed: row.deadline < date,
    daysLeft,
    neededPerDay,
    onPace: remaining === 0 || (neededPerDay !== null && neededPerDay <= row.units_per_day),
  };
}

function completionFor(planId, date) {
  return get("SELECT * FROM text_plan_completion WHERE plan_id = ? AND date = ?", planId, date);
}

function shapePlan(row, date = todayKey()) {
  const source = planSource(row.plan_id);
  const book = source && cachedBook(source.title);
  const total = row.total_units;
  const completed = Math.min(Math.max(row.completed_units, 0), total);
  const remaining = total - completed;
  const completion = completionFor(row.plan_id, date);
  const todayEligible = isPlanDay(row.cadence, date);
  const nextFrom = row.first_unit + completed;
  const nextCount = Math.min(row.units_per_day, remaining);
  const assignment = completion
    ? {
        from: completion.from_unit,
        to: completion.to_unit,
        count: completion.to_unit - completion.from_unit + 1,
      }
    : todayEligible && remaining > 0
      ? { from: nextFrom, to: nextFrom + nextCount - 1, count: nextCount }
      : null;
  const finishBy = projectFinish(remaining, row.units_per_day, row.cadence, date, !!completion);

  return {
    planId: row.plan_id,
    title: row.title,
    unitSingular: row.unit_singular,
    unitPlural: row.unit_plural,
    firstUnit: row.first_unit,
    totalUnits: total,
    completedUnits: completed,
    remaining,
    unitsPerDay: row.units_per_day,
    cadence: row.cadence,
    deadline: row.deadline,
    active: !!row.active,
    percent: total ? Math.round((completed / total) * 100) : 0,
    todayEligible,
    todayDone: !!completion,
    assignment: sourceAssignment(assignment, source, row.first_unit),
    nextAssignment: sourceAssignment(remaining > 0 ? { from: nextFrom, to: nextFrom + nextCount - 1, count: nextCount } : null, source, row.first_unit),
    source: source ? { provider: 'sefaria', title: source.title, optionKey: source.optionKey,
      sourceUrl: book?.sourceUrl, fetchedAt: source.fetchedAt,
      updateAvailable: book?.fetchedAt > source.fetchedAt } : null,
    finishBy,
    health: deadlineHealth(row, remaining, date, !!completion),
  };
}

export function listTextPlans({ includeInactive = false, date = todayKey() } = {}) {
  const rows = all(
    `SELECT * FROM text_plan ${includeInactive ? "" : "WHERE active = 1"} ORDER BY sort, plan_id`
  );
  return rows.map((row) => shapePlan(row, date));
}

// Weekly stats count one completed portion per plan/day. This is the matching
// denominator, including the always-visible Daf Yomi portion.
export function dailyLearningTargetForWeek(date = todayKey()) {
  const info = dayInfo(date);
  const start = addDays(date, -info.weekday);
  const end = addDays(start, 6);
  const plans = all("SELECT cadence FROM text_plan WHERE active = 1");
  const customTargets = plans.reduce((sum, plan) => sum + eligibleDays(start, end, plan.cadence), 0);
  return 7 + customTargets;
}

export function createTextPlan(input) {
  const title = cleanText(input.title);
  if (!title) throw new Error("צריך להזין שם לספר או למסלול");

  const totalUnits = cleanInt(input.totalUnits, 0, 0);
  if (totalUnits < 1) throw new Error("מספר היחידות חייב להיות לפחות 1");
  const completedUnits = Math.min(cleanInt(input.completedUnits, 0, 0), totalUnits);
  const sort = (get("SELECT COALESCE(MAX(sort), -1) m FROM text_plan").m ?? -1) + 1;

  const id = run(
    `INSERT INTO text_plan
       (title, unit_singular, unit_plural, first_unit, total_units, completed_units,
        units_per_day, cadence, deadline, active, sort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    title,
    cleanText(input.unitSingular, "יחידה"),
    cleanText(input.unitPlural, cleanText(input.unitSingular, "יחידות")),
    cleanInt(input.firstUnit, 1, 0),
    totalUnits,
    completedUnits,
    cleanInt(input.unitsPerDay, 1, 1),
    cleanCadence(input.cadence),
    cleanDeadline(input.deadline),
    sort,
    now()
  ).lastInsertRowid;

  return shapePlan(get("SELECT * FROM text_plan WHERE plan_id = ?", id));
}

export function updateTextPlan(planId, patch) {
  const row = get("SELECT * FROM text_plan WHERE plan_id = ?", planId);
  if (!row) throw new Error("מסלול הלימוד לא נמצא");
  if (planSource(planId)) {
    for (const [key, column] of [['totalUnits', 'total_units'], ['firstUnit', 'first_unit'], ['unitSingular', 'unit_singular'], ['unitPlural', 'unit_plural']]) {
      if (patch[key] !== undefined && patch[key] !== row[column]) throw new Error('מבנה המסלול נקבע לפי ספריא. לשינוי חלוקת הלימוד צור מסלול חדש דרך הספר במפה.');
    }
    if (patch.completedUnits !== undefined && (!Number.isSafeInteger(patch.completedUnits) || patch.completedUnits < 0 || patch.completedUnits > row.total_units)) throw new Error('המיקום צריך להיות בתוך היקף הספר');
  }

  const totalUnits = patch.totalUnits !== undefined ? cleanInt(patch.totalUnits, row.total_units, 1) : row.total_units;
  const completedUnits = patch.completedUnits !== undefined
    ? Math.min(cleanInt(patch.completedUnits, row.completed_units, 0), totalUnits)
    : Math.min(row.completed_units, totalUnits);
  const next = {
    title: patch.title !== undefined ? cleanText(patch.title, row.title) : row.title,
    unitSingular: patch.unitSingular !== undefined ? cleanText(patch.unitSingular, row.unit_singular) : row.unit_singular,
    unitPlural: patch.unitPlural !== undefined ? cleanText(patch.unitPlural, row.unit_plural) : row.unit_plural,
    firstUnit: patch.firstUnit !== undefined ? cleanInt(patch.firstUnit, row.first_unit, 0) : row.first_unit,
    totalUnits,
    completedUnits,
    unitsPerDay: patch.unitsPerDay !== undefined ? cleanInt(patch.unitsPerDay, row.units_per_day, 1) : row.units_per_day,
    cadence: patch.cadence !== undefined ? cleanCadence(patch.cadence) : row.cadence,
    deadline: patch.deadline !== undefined ? cleanDeadline(patch.deadline) : row.deadline,
    active: patch.active !== undefined ? (patch.active ? 1 : 0) : row.active,
  };

  tx(() => {
    run(
      `UPDATE text_plan SET title = ?, unit_singular = ?, unit_plural = ?, first_unit = ?,
       total_units = ?, completed_units = ?, units_per_day = ?, cadence = ?, deadline = ?, active = ?
       WHERE plan_id = ?`,
      next.title, next.unitSingular, next.unitPlural, next.firstUnit, next.totalUnits,
      next.completedUnits, next.unitsPerDay, next.cadence, next.deadline, next.active, planId
    );
    // A manual progress correction changes what every stored range means. The
    // numeric progress is kept exactly as entered; old daily checkmarks are
    // cleared so none of them can point at stale page/chapter numbers.
    if (next.completedUnits !== row.completed_units || next.firstUnit !== row.first_unit) {
      run("DELETE FROM text_plan_completion WHERE plan_id = ?", planId);
    }
  });

  return shapePlan(get("SELECT * FROM text_plan WHERE plan_id = ?", planId));
}

export function completeTextPlan(planId, { date = todayKey(), done = true, extra = false, expectedCompletedUnits } = {}) {
  if (!isDate(date)) throw new Error("תאריך לא תקין");
  if (typeof done !== 'boolean' || typeof extra !== 'boolean' || (extra && !done)) throw new Error('סימון לא תקין');
  return tx(() => {
    const row = get("SELECT * FROM text_plan WHERE plan_id = ?", planId);
    if (!row) throw new Error("מסלול הלימוד לא נמצא");
    const existing = completionFor(planId, date);

    if (done) {
      if (existing && !extra) return shapePlan(row, date);
      if (extra && (!existing || expectedCompletedUnits !== row.completed_units)) throw new Error('ההתקדמות השתנתה. רענן לפני סימון חלק נוסף');
      if (!row.active) throw new Error('המסלול אינו פעיל');
      if (get('SELECT 1 FROM text_plan_completion WHERE plan_id=? AND date>?', planId, date)) throw new Error('כבר סומן לימוד בתאריך מאוחר יותר');
      if (extra && existing.to_unit !== row.first_unit + row.completed_units - 1) throw new Error('אפשר להוסיף רק לסימון האחרון');
      if (!isPlanDay(row.cadence, date)) throw new Error("היום אינו יום לימוד במסלול הזה");
      if (row.completed_units >= row.total_units) return shapePlan(row, date);

      const count = Math.min(row.units_per_day, row.total_units - row.completed_units);
      const fromUnit = row.first_unit + row.completed_units;
      const toUnit = fromUnit + count - 1;
      if (extra) run('UPDATE text_plan_completion SET to_unit=?,completed_at=? WHERE completion_id=?', toUnit, now(), existing.completion_id);
      else run(
        `INSERT INTO text_plan_completion (plan_id, date, from_unit, to_unit, completed_at)
         VALUES (?, ?, ?, ?, ?)`,
        planId, date, fromUnit, toUnit, now()
      );
      run("UPDATE text_plan SET completed_units = completed_units + ? WHERE plan_id = ?", count, planId);
    } else if (existing) {
      const newer = get(
        "SELECT completion_id FROM text_plan_completion WHERE plan_id = ? AND completion_id > ? LIMIT 1",
        planId, existing.completion_id
      );
      if (newer) throw new Error("אפשר לבטל רק את הסימון האחרון במסלול");
      const restoredCount = Math.max(0, existing.from_unit - row.first_unit);
      run("UPDATE text_plan SET completed_units = ? WHERE plan_id = ?", restoredCount, planId);
      run("DELETE FROM text_plan_completion WHERE completion_id = ?", existing.completion_id);
    }

    return shapePlan(get("SELECT * FROM text_plan WHERE plan_id = ?", planId), date);
  });
}

export function deleteTextPlan(planId) {
  return { deleted: run("DELETE FROM text_plan WHERE plan_id = ?", planId).changes };
}

export function dailyLearningDone(learningKey, date = todayKey()) {
  return !!get("SELECT 1 FROM daily_learning_completion WHERE learning_key = ? AND date = ?", learningKey, date);
}

export function setDailyLearningDone(learningKey, { date = todayKey(), done = true } = {}) {
  if (!isDate(date)) throw new Error("תאריך לא תקין");
  if (done) {
    run(
      `INSERT INTO daily_learning_completion (learning_key, date, completed_at)
       VALUES (?, ?, ?) ON CONFLICT(learning_key, date) DO NOTHING`,
      learningKey, date, now()
    );
  } else {
    run("DELETE FROM daily_learning_completion WHERE learning_key = ? AND date = ?", learningKey, date);
  }
  return { date, done: dailyLearningDone(learningKey, date) };
}
