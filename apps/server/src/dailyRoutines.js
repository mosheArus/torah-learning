import { routineBinding, validateBinding, linkedState, changeLinkedRoutine } from './routineLinks.js';
import { Router } from 'express';
import { all, get, run, tx, getSetting, setSetting } from './db.js';
import { todayKey, dayInfo, addDays } from './hebcal.js';

export function initializeDailyRoutines() {
  if (getSetting('daily.routines.v1')) return;
  const core = [
    ['chullin', 'גמרא וכלי עיון', 75, '10 דקות שחזור, 45 דקות המשך בחולין ו־20 דקות עיון ברש״י או בתוספות. פעמיים בשבוע משלבים דרך תבונות בתוך זמן העיון.'],
    ['torah', 'תורה עם רש״י', 15, 'קטע רציף בפרשת השבוע עם רש״י. בשבת אפשר להרחיב באור החיים.'],
    ['nakh', 'נ״ך עם רש״י ומלבי״ם', 15, 'המשך מהמקום ששמרת במלכים. למד קטע מובן והסבר לעצמך מה קרה בו.'],
    ['halakhah', 'הלכה ברורה — תפילה וברכות', 30, '5 דקות חזרה, 20 דקות לימוד רציף ו־5 דקות הסבר הדין במקרה פשוט. פעם בשבוע מעמיקים במקור במסגרת אותו הזמן.'],
    ['shaarei', 'שערי אורה עם מניטו', 30, 'המשך בטקסט או בשיעור הנוכחי. חזור על מושג אחד ובדוק את ההסבר מול המקור.'],
    ['aramaic', 'Quizlet וחזרה בעל פה', 15, '10 דקות חזרה בסטים שלך — ארמית, הלכה ומושגים — ועוד 5 דקות הסבר בעל פה של רעיון מהיום.'],
  ];
  tx(() => {
    core.forEach(([key, title, minutes, instruction], sort) => {
      const node = get('SELECT node_id,position FROM knowledge_node WHERE seed_key=?', key);
      // Respect deletions made in the personal library before this migration.
      if (node) run('INSERT INTO daily_routine(node_id,title,instruction,minutes,position,sort) VALUES(?,?,?,?,?,?)', node.node_id, title, instruction, minutes, node.position, sort);
    });
    setSetting('daily.routines.v1', '1');
  });
}

function routine(id) {
  const row = get('SELECT * FROM daily_routine WHERE routine_id=?', Number(id));
  if (!row) throw new Error('כרטיס הלימוד לא נמצא');
  return row;
}
function position(row) {
  return (row.node_id && get('SELECT position FROM knowledge_node WHERE node_id=?', row.node_id)?.position) ?? row.position;
}
function savePosition(row, value) {
  run('UPDATE daily_routine SET position=? WHERE routine_id=?', value, row.routine_id);
  if (row.node_id) run('UPDATE knowledge_node SET position=?,updated_at=? WHERE node_id=?', value, Date.now(), row.node_id);
}
function text(value, max, required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new Error('יש להזין טקסט תקין בשדות הלימוד');
  return value.trim();
}
function shape(row, date) {
  const counts = get(`SELECT COUNT(*) total, COALESCE(SUM(date=?),0) today,
    COALESCE(SUM(date>=?),0) week FROM routine_completion WHERE routine_id=? AND undone=0`, date, addDays(date, -6), row.routine_id);
  const linked = linkedState(row, date);
  const last = get('SELECT completion_id,date FROM routine_completion WHERE routine_id=? AND undone=0 ORDER BY completion_id DESC LIMIT 1', row.routine_id);
  return { id: row.routine_id, nodeId: row.node_id, title: row.title, instruction: row.instruction,
    minutes: row.minutes, position: position(row), cadence: row.cadence, active: !!row.active,
    ...routineBinding(row), linked,
    eligible: !!row.active && (!linked || (linked.eligible && (!!linked.target || linked.todayCount > 0))) && (row.cadence === 'daily' || !dayInfo(date).isRestDay),
    todayCount: linked?.todayCount ?? counts.today, totalCount: linked?.done ?? counts.total, weekCount: linked?.weekCount ?? counts.week,
    pastSessions: counts.total,
    lastCompletionId: !linked && last?.date === date ? last.completion_id : null };
}
export function routinesSnapshot() {
  const date = todayKey();
  const routines = all('SELECT * FROM daily_routine ORDER BY sort,routine_id').map(row => shape(row, date));
  const keys = new Set(routines.flatMap(r => r.linked?.weekKeys ?? []));
  // Old independent sessions remain historical records; linked completions are
  // unique canonical items even when two cards point to the same track.
  const free = get('SELECT COUNT(*) count FROM routine_completion WHERE undone=0 AND date BETWEEN ? AND ?', addDays(date, -6), date).count;
  return { date, routines, weekCount: keys.size + free };

}
export function saveRoutine(input, id) {
  const old = id ? routine(id) : null;
  const title = text(input.title ?? old?.title, 200, true);
  const instruction = text(input.instruction ?? old?.instruction ?? '', 2000, true);
  const minutes = Number(input.minutes ?? old?.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) throw new Error('זמן הלימוד צריך להיות בין 1 ל־600 דקות');
  const cadence = input.cadence ?? old?.cadence ?? 'daily';
  if (!['daily', 'study_days'].includes(cadence)) throw new Error('ימי לימוד לא תקינים');
  const nodeId = input.nodeId === undefined ? old?.node_id ?? null : input.nodeId === null || input.nodeId === '' ? null : Number(input.nodeId);
  if (nodeId !== null && (!Number.isSafeInteger(nodeId) || !get('SELECT 1 FROM knowledge_node WHERE node_id=?', nodeId))) throw new Error('הפריט המקושר לא נמצא במפה');
  if (input.active !== undefined && typeof input.active !== 'boolean') throw new Error('מצב הכרטיס לא תקין');
  const active = input.active ?? (old ? !!old.active : true);
  const currentBinding = !nodeId && old?.node_id ? routineBinding(old) : routineBinding({ ...(old ?? {}), node_id: nodeId });
  const parsedId = value => value === null || value === '' ? null : Number(value);
  const binding = {
    trackId: input.trackId === undefined ? currentBinding.trackId : parsedId(input.trackId),
    textPlanId: input.textPlanId === undefined ? currentBinding.textPlanId : parsedId(input.textPlanId),
  };
  validateBinding(binding);
  const nextPosition = input.position === undefined ? undefined : text(input.position, 1000);
  return tx(() => {
    if (old) run('UPDATE daily_routine SET node_id=?,title=?,instruction=?,minutes=?,cadence=?,active=? WHERE routine_id=?', nodeId, title, instruction, minutes, cadence, active, id);
    else id = Number(run('INSERT INTO daily_routine(node_id,title,instruction,minutes,cadence,active,sort) VALUES(?,?,?,?,?,?,(SELECT COALESCE(MAX(sort),-1)+1 FROM daily_routine))', nodeId, title, instruction, minutes, cadence, active).lastInsertRowid);
    if (nodeId) {
      run('UPDATE knowledge_node SET track_id=?,text_plan_id=?,updated_at=? WHERE node_id=?', binding.trackId, binding.textPlanId, Date.now(), nodeId);
      run('UPDATE daily_routine SET track_id=NULL,text_plan_id=NULL WHERE routine_id=?', id);
    } else run('UPDATE daily_routine SET track_id=?,text_plan_id=? WHERE routine_id=?', binding.trackId, binding.textPlanId, id);
    if (nextPosition !== undefined) savePosition(routine(id), nextPosition);
    return shape(routine(id), todayKey());
  });
}
export function deleteRoutine(id) {
  const row = routine(id);
  return tx(() => ({ deleted: !!run('DELETE FROM daily_routine WHERE routine_id=?', row.routine_id).changes }));
}
export function completeRoutine(id, input) {
  if (input.date !== todayKey()) throw new Error('יום הלימוד התחלף. רענן את הדף לפני הסימון');
  const requestId = text(input.requestId, 100, true);
  if (typeof input.extra !== 'boolean') throw new Error('סוג הסימון לא תקין');
  const nextPosition = text(input.nextPosition ?? '', 1000);
  return tx(() => {
    const row = routine(id);
    const previous = get('SELECT routine_id FROM routine_completion WHERE request_id=?', requestId);
    if (previous) {
      if (previous.routine_id !== row.routine_id) throw new Error('מזהה הסימון כבר שימש בכרטיס אחר');
      return shape(row, input.date);
    }
    const state = shape(row, input.date);
    if (state.linked || input.target) {
      if (!state.eligible) throw new Error('הכרטיס אינו פעיל ללימוד היום');
      changeLinkedRoutine(row, input, input.date, 'complete');
      return shape(routine(id), input.date);
    }
    if (!state.eligible) throw new Error('הכרטיס אינו פעיל ללימוד היום');
    if (!input.extra && state.todayCount > 0) return state;
    if (input.extra && (state.todayCount === 0 || state.todayCount !== input.expectedCount)) throw new Error('ההתקדמות השתנתה. רענן לפני סימון לימוד נוסף');
    const before = position(row);
    run('INSERT INTO routine_completion(request_id,routine_id,date,previous_position,next_position,completed_at) VALUES(?,?,?,?,?,?)', requestId, row.routine_id, input.date, before, nextPosition || before, Date.now());
    if (nextPosition) savePosition(row, nextPosition);
    return shape(routine(id), input.date);
  });
}
export function undoRoutine(id, input) {
  if (input.date !== todayKey()) throw new Error('יום הלימוד התחלף. רענן את הדף');
  return tx(() => {
    const row = routine(id);
    if (linkedState(row, input.date) || input.target) {
      changeLinkedRoutine(row, input, input.date, 'undo');
      return shape(routine(id), input.date);
    }
    const entry = get('SELECT * FROM routine_completion WHERE completion_id=? AND routine_id=?', Number(input.completionId), row.routine_id);
    if (!entry || entry.date !== input.date) throw new Error('הסימון לא נמצא ביום הזה');
    if (entry.undone) return shape(row, input.date);
    const state = shape(row, input.date);
    if (state.lastCompletionId !== entry.completion_id) throw new Error('אפשר לבטל רק את הסימון האחרון');
    run('UPDATE routine_completion SET undone=1 WHERE completion_id=?', entry.completion_id);
    // Do not overwrite a later manual correction in the knowledge map.
    if (position(row) === entry.next_position) savePosition(row, entry.previous_position);
    return shape(routine(id), input.date);
  });
}

export const dailyRoutinesRouter = Router();
const handle = fn => (req, res) => { try { res.json(fn(req)); } catch (e) { res.status(400).json({ error: e.message }); } };
dailyRoutinesRouter.get('/', handle(() => routinesSnapshot()));
dailyRoutinesRouter.post('/', handle(req => saveRoutine(req.body)));
dailyRoutinesRouter.patch('/:id', handle(req => saveRoutine(req.body, Number(req.params.id))));
dailyRoutinesRouter.delete('/:id', handle(req => deleteRoutine(Number(req.params.id))));
dailyRoutinesRouter.post('/:id/complete', handle(req => completeRoutine(req.params.id, req.body)));
dailyRoutinesRouter.post('/:id/undo', handle(req => undoRoutine(req.params.id, req.body)));
