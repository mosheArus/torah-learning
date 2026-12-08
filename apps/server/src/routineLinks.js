import { all, get, run } from './db.js';
import { listTracks, remainingLessons } from './tracks.js';
import { listTextPlans, completeTextPlan } from './textPlans.js';
import { applyUpdates } from './progress.js';
import { addDays } from './hebcal.js';
import { rollupDay } from './study.js';

export function routineBinding(row) {
  const source = row.node_id ? get('SELECT track_id,text_plan_id FROM knowledge_node WHERE node_id=?', row.node_id) : row;
  return { trackId: source?.track_id ?? null, textPlanId: source?.text_plan_id ?? null };
}
export function validateBinding({ trackId, textPlanId }) {
  if (trackId !== null && textPlanId !== null) throw new Error('אפשר לקשר כרטיס למסלול אחד בלבד');
  for (const [id, table, column] of [[trackId, 'track', 'track_id'], [textPlanId, 'text_plan', 'plan_id']]) {
    if (id !== null && (!Number.isSafeInteger(id) || id <= 0 || !get(`SELECT 1 FROM ${table} WHERE ${column}=?`, id))) throw new Error('המסלול המקושר לא נמצא');
  }
}
function lessonRows(track) {
  const condition = track.playlist_id ? 'l.uid IN (SELECT uid FROM playlist_item WHERE playlist_id=?)' : 'l.series_id=?';
  return all(`SELECT l.uid,l.title,l.kind,p.done_at,p.updated_at FROM lesson l JOIN lesson_progress p USING(uid)
    WHERE ${condition} AND l.missing_since IS NULL AND p.done=1 ORDER BY p.done_at DESC,l.uid`, track.playlist_id ?? track.series_id);
}
const dayOf = timestamp => {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const rangeLabel = (plan, range) => !range ? '' : range.label || (range.count === 1 ? `${plan.unitSingular} ${range.from}` : `${plan.unitPlural} ${range.from}–${range.to}`);

// Always derived from canonical progress, including updates made by the player,
// schedule, other cards or another browser. No shadow completion counters.
export function linkedState(row, date) {
  const binding = routineBinding(row);
  if (binding.trackId) {
    const track = listTracks({ includeArchived: true }).find(t => t.trackId === binding.trackId);
    if (!track) return null;
    const raw = get('SELECT * FROM track WHERE track_id=?', binding.trackId);
    // Honour today's skipped lessons and lessons deliberately reserved for later.
    const deferred = new Set(all(`SELECT uid FROM schedule_entry WHERE
      (date=? AND status='skipped') OR (date>? AND status='planned')`, date, date).map(r => r.uid));
    const candidates = remainingLessons(raw, Math.max(track.total, 1));
    const next = candidates.find(l => !deferred.has(l.uid)) ?? null;
    const rows = lessonRows(raw);
    const today = rows.filter(l => l.done_at && dayOf(l.done_at) === date);
    const week = rows.filter(l => l.done_at && dayOf(l.done_at) >= addDays(date, -6) && dayOf(l.done_at) <= date);
    const last = today[0];
    return { kind: 'track', id: track.trackId, key: `track:${track.trackId}`, title: track.title,
      done: track.done, total: track.total, percent: track.percent, unit: 'שיעורים',
      active: track.active && !track.archived, eligible: track.active && !track.archived,
      finished: track.total > 0 && track.remaining === 0, missingSource: track.missingSource,
      next, nextLabel: next?.title ?? (track.remaining ? 'השיעורים הבאים נדחו או שובצו לתאריך אחר' : ''),
      target: next ? `track:${track.trackId}:${next.uid}` : null,
      todayCount: today.length, weekCount: week.length, weekKeys: week.map(l => `lesson:${l.uid}`),
      undoTarget: last ? `track:${track.trackId}:${last.uid}:${last.done_at}` : null,
      undoLabel: last ? `בטל השלמת שיעור: ${last.title}` : '', lastUid: last?.uid ?? null,
    };
  }
  if (binding.textPlanId) {
    const plan = listTextPlans({ includeInactive: true, date }).find(p => p.planId === binding.textPlanId);
    if (!plan) return null;
    const today = get('SELECT * FROM text_plan_completion WHERE plan_id=? AND date=?', plan.planId, date);
    const latest = get('SELECT completion_id FROM text_plan_completion WHERE plan_id=? ORDER BY completion_id DESC LIMIT 1', plan.planId);
    const week = all('SELECT date FROM text_plan_completion WHERE plan_id=? AND date BETWEEN ? AND ?', plan.planId, addDays(date, -6), date);
    return { kind: 'text', id: plan.planId, key: `text:${plan.planId}`, title: plan.title,
      done: plan.completedUnits, total: plan.totalUnits, percent: plan.percent, unit: plan.unitPlural,
      active: plan.active, eligible: plan.active && plan.todayEligible, finished: plan.remaining === 0, missingSource: false,
      next: null, nextLabel: rangeLabel(plan, plan.nextAssignment),
      target: plan.nextAssignment ? `text:${plan.planId}:${plan.firstUnit}:${plan.completedUnits}:${plan.nextAssignment.count}` : null,
      todayCount: today ? today.to_unit - today.from_unit + 1 : 0,
      weekCount: week.length, weekKeys: week.map(r => `text:${plan.planId}:${r.date}`),
      undoTarget: today && latest?.completion_id === today.completion_id ? `text:${plan.planId}:${today.completion_id}:${today.to_unit}:${today.completed_at}` : null,
      undoLabel: today ? 'בטל את לימוד היום במסלול (כולל החלקים הנוספים)' : '',
    };
  }
  return null;
}

export function changeLinkedRoutine(row, input, date, action) {
  if (typeof input.requestId !== 'string' || !input.requestId.trim() || input.requestId.length > 100) throw new Error('מזהה פעולה לא תקין');
  const previous = get('SELECT * FROM routine_action WHERE request_id=?', input.requestId);
  if (previous) {
    if (previous.routine_id !== row.routine_id || previous.action !== action) throw new Error('מזהה הפעולה כבר שימש לפעולה אחרת');
    return;
  }
  const state = linkedState(row, date);
  if (!state) throw new Error('הקישור למסלול השתנה. רענן את הכרטיס');
  const target = action === 'complete' ? state.target : state.undoTarget;
  if (!target || target !== input.target) throw new Error('ההתקדמות השתנתה. הכרטיס יעודכן לפני הסימון הבא');
  if (action === 'complete' && (!row.active || !state.eligible)) throw new Error('המסלול או הכרטיס אינם פעילים ללימוד היום');
  if (state.kind === 'track') {
    const uid = action === 'complete' ? state.next.uid : state.lastUid;
    const lesson = get('SELECT kind FROM lesson WHERE uid=?', uid);
    const current = get('SELECT updated_at FROM lesson_progress WHERE uid=?', uid);
    applyUpdates([{ uid, done: action === 'complete', ...(lesson.kind === 'catalog' ? { visited: action === 'complete' } : {}),
      source: 'manual', updatedAt: Math.max(Date.now(), (current?.updated_at ?? 0) + 1) }]);
  } else {
    completeTextPlan(state.id, { date, done: action === 'complete', extra: action === 'complete' && state.todayCount > 0, expectedCompletedUnits: state.done });
    rollupDay(date);
  }
  run('INSERT INTO routine_action(request_id,routine_id,action,target,created_at) VALUES(?,?,?,?,?)', input.requestId, row.routine_id, action, target, Date.now());
}
