import { Router } from 'express';
import { all, get, run, tx, getSetting, setSetting } from './db.js';
import { listTextPlans } from './textPlans.js';
import { listTracks } from './tracks.js';
import { addDays, todayKey } from './hebcal.js';
import { mediaDoneOn } from './study.js';
import { nodeBook } from './bookSources.js';

const DAY = 86400000;
const DOMAINS = ['מקרא', 'משנה ותלמוד', 'הלכה', 'מדרש', 'מחשבה ופנימיות', 'כלי לימוד', 'עבודת ה׳'];
const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
function text(value, max = 12000) {
  if (typeof value !== 'string') throw new Error('נדרש טקסט');
  const result = value.trim();
  if (result.length > max) throw new Error(`הטקסט ארוך מדי (עד ${max} תווים)`);
  return result;
}
function required(value, max) {
  const result = text(value, max);
  if (!result) throw new Error('יש למלא את שדות החובה');
  return result;
}
function choice(value, options) {
  if (!options.includes(value)) throw new Error('ערך לא מוכר');
  return value;
}
function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('מזהה לא תקין');
  return n;
}
function nodeRow(value) {
  const row = get('SELECT * FROM knowledge_node WHERE node_id = ?', id(value));
  if (!row) throw new Error('הפריט לא נמצא במפה');
  return row;
}
function sourceUrl(value) {
  const url = text(value, 2000);
  if (url && !/^https?:\/\//i.test(url)) throw new Error('קישור חייב להתחיל ב־https:// או http://');
  if (url) { try { new URL(url); } catch { throw new Error('הקישור אינו תקין'); } }
  return url;
}
function ref(value, table, column) {
  if (value === null || value === '') return null;
  const key = column === 'uid' ? required(value, 300) : id(value);
  if (!get(`SELECT 1 FROM ${table} WHERE ${column} = ?`, key)) throw new Error('המקור המקושר לא נמצא');
  return key;
}
function event(node, action) {
  run('INSERT INTO knowledge_event(node_id,title,action,created_at) VALUES(?,?,?,?)', node.node_id, node.title, action, Date.now());
}

// Once-only starting library from the user's learning-plan conversation. No
// mastery, numeric percentage, or scholarly relationship is inferred from it.
export function initializeKnowledge() {
  if (getSetting('knowledge.library.v1')) return;
  const books = [
    ['torah', 'תורה עם רש״י', 'מקרא', 'active', 'פרשת השבוע'],
    ['or-hachaim', 'אור החיים', 'מקרא', 'reference', 'עיון נבחר בשבת'],
    ['nakh', 'נ״ך — רש״י ומלבי״ם', 'מקרא', 'active', 'מלכים א יב — לפי הדיווח בשיחה'],
    ['mikraot', 'גר״א ומפרשי מקראות גדולות', 'מקרא', 'reference', 'לפי שאלה בלימוד'],
    ['chullin', 'בבלי — חולין', 'משנה ותלמוד', 'active', 'דף קכד — העמוד המדויק טרם צוין'],
    ['berakhot', 'בבלי — ברכות', 'משנה ותלמוד', 'completed', 'נלמדה בעבר — לפי הדיווח בשיחה'],
    ['megillah', 'בבלי — מגילה', 'משנה ותלמוד', 'completed', 'נלמדה בעבר — לפי הדיווח בשיחה'],
    ['kehati', 'משנה עם קהתי', 'משנה ותלמוד', 'reference', 'עזר כעת; מסלול היקף בהמשך'],
    ['yerushalmi', 'תלמוד ירושלמי', 'משנה ותלמוד', 'later', 'מקבילות כעת; לימוד רצוף בהמשך'],
    ['midrash-aggadah', 'מדרשי אגדה', 'מדרש', 'reference', 'טרם נבחר חיבור ללימוד רצוף'],
    ['midrash-halakhah', 'מדרשי הלכה', 'מדרש', 'later', 'טרם נבחר חיבור ללימוד רצוף'],
    ['halakhah', 'הלכה ברורה — הרב דוד יוסף', 'הלכה', 'active', 'תפילה וברכות — נושא הפתיחה שנבחר'],
    ['derekh', 'דרך תבונות — רמח״ל', 'כלי לימוד', 'active', 'לימוד הדרגתי לצד הגמרא'],
    ['aramaic', 'ארמית — Quizlet', 'כלי לימוד', 'active', 'חזרה מתוך הסטים הקיימים'],
    ['shaarei', 'שערי אורה עם מניטו', 'מחשבה ופנימיות', 'active', 'הסדרה החלה; שיעור נוכחי טרם צוין'],
    ['zohar', 'זוהר — מהדורת יהודה יודל רוזנברג', 'מחשבה ופנימיות', 'reference', 'קריאה בשבת; המהדורה המדויקת טרם אומתה'],
    ['pardes', 'פרדס רימונים — רמ״ק', 'מחשבה ופנימיות', 'later', 'מסלול המשך'],
    ['shemonah', 'שמונה שערים — אהבת שלום', 'מחשבה ופנימיות', 'later', 'בסיס מתוכנן ללימוד כתבי האר״י'],
    ['panim', 'עץ חיים — פנים מאירות ומסבירות', 'מחשבה ופנימיות', 'later', 'פירוש אפשרי להעמקה בהמשך'],
  ];
  tx(() => {
    const now = Date.now();
    for (const [key, title, domain, stage, position] of books) {
      run(`INSERT INTO knowledge_node(seed_key,title,kind,domain,stage,position,created_at,updated_at)
        VALUES(?,?,'book',?,?,?,?,?)`, key, title, domain, stage, position, now, now);
    }
    for (const [key, title] of [
      ['identity', 'היחס בין ישראל לאומות'], ['redemption', 'גאולה וקיבוץ גלויות'],
      ['creator', 'היחס בין הבורא לנברא'], ['avodah', 'איך הלימוד מתבטא בעבודת ה׳ שלי?'],
    ]) {
      run(`INSERT INTO knowledge_node(seed_key,title,kind,domain,stage,summary,created_at,updated_at)
        VALUES(?,?,'question','עבודת ה׳','active',?,?,?)`, key, title, 'שאלת עניין אישית מתוך השיחה. מקורות וקשרים יתווספו מתוך הלימוד.', now, now);
    }
    setSetting('knowledge.library.v1', '1');
  });
}

function shape(row, plans = [], tracks = []) {
  const plan = plans.find(p => p.planId === row.text_plan_id);
  const track = tracks.find(t => t.trackId === row.track_id);
  const progress = plan ? { kind: 'text', title: plan.title, done: plan.completedUnits, total: plan.totalUnits, percent: plan.percent, unit: plan.unitPlural, nextLabel: plan.nextAssignment ? plan.nextAssignment.label || `${plan.unitSingular} ${plan.nextAssignment.from}${plan.nextAssignment.count > 1 ? '–' + plan.nextAssignment.to : ''}` : '' }
    : track ? { kind: 'track', title: track.title, done: track.done, total: track.total, percent: track.percent, unit: 'שיעורים', nextLabel: track.nextUp[0]?.title ?? '' } : null;
  return {
    id: row.node_id, title: row.title, kind: row.kind, domain: row.domain, stage: row.stage,
    understanding: row.understanding, summary: row.summary, sourceRef: row.source_ref,
    sourceUrl: row.source_url, position: row.position, questionStatus: row.question_status,
    textPlanId: row.text_plan_id, trackId: row.track_id, lessonUid: row.lesson_uid, noteId: row.note_id,
    reviewDueAt: row.review_due_at, reviewCount: row.review_count,
    createdAt: row.created_at, updatedAt: row.updated_at, progress, book: nodeBook(row.node_id),
    learningSessions: get(`SELECT COUNT(*) count FROM routine_completion c JOIN daily_routine r USING(routine_id) WHERE r.node_id=? AND c.undone=0`, row.node_id).count,
  };
}
function nodeInput(input, old = {}) {
  const read = (key, fallback) => own(input, key) ? input[key] : fallback;
  const result = {
    title: required(read('title', old.title), 250),
    kind: choice(read('kind', old.kind ?? 'concept'), ['book', 'concept', 'question']),
    domain: choice(read('domain', old.domain ?? 'מחשבה ופנימיות'), DOMAINS),
    stage: choice(read('stage', old.stage ?? 'active'), ['active', 'reference', 'later', 'completed']),
    understanding: choice(read('understanding', old.understanding ?? 'unknown'), ['unknown', 'encountered', 'explain', 'recalled']),
    summary: text(read('summary', old.summary ?? '')),
    sourceRef: text(read('sourceRef', old.source_ref ?? ''), 2000),
    sourceUrl: sourceUrl(read('sourceUrl', old.source_url ?? '')),
    position: text(read('position', old.position ?? ''), 1000),
    questionStatus: choice(read('questionStatus', old.question_status ?? 'open'), ['open', 'resolved']),
    textPlanId: ref(read('textPlanId', old.text_plan_id ?? null), 'text_plan', 'plan_id'),
    trackId: ref(read('trackId', old.track_id ?? null), 'track', 'track_id'),
    lessonUid: ref(read('lessonUid', old.lesson_uid ?? null), 'lesson', 'uid'),
    noteId: ref(read('noteId', old.note_id ?? null), 'lesson_note', 'note_id'),
  };
  if (result.textPlanId && result.trackId) throw new Error('יש לבחור מסלול ספר או מסלול שיעורים אחד');
  return result;
}

export function saveNode(input, nodeId) {
  const old = nodeId ? nodeRow(nodeId) : null;
  const n = nodeInput(input, old ?? {});
  return tx(() => {
    const now = Date.now();
    const params = [n.title, n.kind, n.domain, n.stage, n.understanding, n.summary, n.sourceRef, n.sourceUrl, n.position, n.questionStatus, n.textPlanId, n.trackId, n.lessonUid, n.noteId];
    const resultId = old ? old.node_id : Number(run(`INSERT INTO knowledge_node
      (title,kind,domain,stage,understanding,summary,source_ref,source_url,position,question_status,text_plan_id,track_id,lesson_uid,note_id,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...params, now, now).lastInsertRowid);
    if (old) run(`UPDATE knowledge_node SET title=?,kind=?,domain=?,stage=?,understanding=?,summary=?,source_ref=?,source_url=?,position=?,question_status=?,text_plan_id=?,track_id=?,lesson_uid=?,note_id=?,updated_at=? WHERE node_id=?`, ...params, now, resultId);
    const row = nodeRow(resultId);
    event(row, old ? 'עודכן במפה' : 'נוסף למפה');
    return shape(row);
  });
}

export function knowledgeSnapshot() {
  const plans = listTextPlans({ includeInactive: true });
  const tracks = listTracks({ includeArchived: true });
  const nodes = all('SELECT * FROM knowledge_node ORDER BY created_at, node_id').map(r => shape(r, plans, tracks));
  const edges = all(`SELECT edge_id id,from_id fromId,to_id toId,relation,provenance,explanation,source_ref sourceRef,created_at createdAt FROM knowledge_edge ORDER BY edge_id`);
  const cards = all(`SELECT card_id id,node_id nodeId,question,answer,source_ref sourceRef,approved,created_at createdAt,updated_at updatedAt FROM knowledge_card ORDER BY card_id DESC`).map(c => ({ ...c, approved: !!c.approved }));
  const from = addDays(todayKey(), -13);
  const study = all('SELECT date, seconds, lessons_done FROM study_day WHERE date >= ?', from);
  const portions = all('SELECT date, COUNT(*) count FROM text_plan_completion WHERE date >= ? GROUP BY date', from);
  const routines = all('SELECT date, COUNT(*) count FROM routine_completion WHERE date >= ? AND undone=0 GROUP BY date', from);
  const history = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(from, i);
    const day = study.find(d => d.date === date);
    return { date, minutes: Math.round((day?.seconds ?? 0) / 60), lessons: mediaDoneOn(date), portions: portions.find(p => p.date === date)?.count ?? 0, routines: routines.find(r => r.date === date)?.count ?? 0 };
  });
  return { nodes, edges, cards, domains: DOMAINS, plans, tracks, history,
    recent: all('SELECT event_id id,node_id nodeId,title,action,created_at createdAt FROM knowledge_event ORDER BY event_id DESC LIMIT 20') };
}

export function saveEdge(input, edgeId) {
  const from = nodeRow(input.fromId);
  const to = nodeRow(input.toId);
  if (from.node_id === to.node_id) throw new Error('יש לקשר בין שני פריטים שונים');
  const relation = choice(input.relation, ['contains', 'parallel', 'supports', 'disagrees', 'question', 'personal']);
  const provenance = choice(input.provenance, ['source', 'personal', 'suggestion']);
  const explanation = required(input.explanation, 6000);
  const source = text(input.sourceRef ?? '', 2000);
  if (provenance === 'source' && !source) throw new Error('לקשר המבוסס על מקור יש לציין מראה מקום');
  if (edgeId && !get('SELECT 1 FROM knowledge_edge WHERE edge_id=?', id(edgeId))) throw new Error('הקשר לא נמצא');
  return tx(() => {
    const args = [from.node_id, to.node_id, relation, provenance, explanation, source];
    const resultId = edgeId ? id(edgeId) : Number(run(`INSERT INTO knowledge_edge(from_id,to_id,relation,provenance,explanation,source_ref,created_at) VALUES(?,?,?,?,?,?,?)`, ...args, Date.now()).lastInsertRowid);
    if (edgeId) run('UPDATE knowledge_edge SET from_id=?,to_id=?,relation=?,provenance=?,explanation=?,source_ref=? WHERE edge_id=?', ...args, resultId);
    event(from, edgeId ? 'עודכן קשר' : 'נוסף קשר');
    return { id: resultId };
  });
}

export function saveCard(input, cardId) {
  const node = nodeRow(input.nodeId);
  const question = required(input.question, 2000);
  const answer = required(input.answer, 6000);
  const source = required(input.sourceRef, 2000);
  if (typeof input.approved !== 'boolean') throw new Error('יש לציין אם הכרטיסייה נבדקה');
  if (cardId && !get('SELECT 1 FROM knowledge_card WHERE card_id=?', id(cardId))) throw new Error('הכרטיסייה לא נמצאה');
  return tx(() => {
    const now = Date.now();
    const args = [node.node_id, question, answer, source, input.approved];
    const resultId = cardId ? id(cardId) : Number(run('INSERT INTO knowledge_card(node_id,question,answer,source_ref,approved,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', ...args, now, now).lastInsertRowid);
    if (cardId) run('UPDATE knowledge_card SET node_id=?,question=?,answer=?,source_ref=?,approved=?,updated_at=? WHERE card_id=?', ...args, now, resultId);
    event(node, 'נשמרה כרטיסיית חזרה');
    return { id: resultId };
  });
}

export function quizletExport(nodeId) {
  const rows = nodeId ? all('SELECT * FROM knowledge_card WHERE approved=1 AND node_id=? ORDER BY card_id', id(nodeId))
    : all('SELECT * FROM knowledge_card WHERE approved=1 ORDER BY node_id,card_id');
  // One physical row per card. Tabs/newlines within an answer must not create
  // extra terms during Quizlet import. There is intentionally no header row.
  const clean = value => value.replace(/[\t\r\n]+/g, ' ').trim();
  return rows.map(r => `${clean(r.question)}\t${clean(r.answer)} — מקור: ${clean(r.source_ref)}`).join('\n');
}

export function reviewNode(nodeId, input) {
  const node = nodeRow(nodeId);
  if (typeof input.remembered !== 'boolean') throw new Error('יש לציין אם הצלחת לשחזר');
  return tx(() => {
    const count = input.remembered ? Math.min(node.review_count + 1, 5) : 0;
    const days = input.remembered ? [1, 3, 7, 14, 30][Math.min(count - 1, 4)] : 1;
    // A missed recall does not erase an explanation. A successful recall is an
    // explicit user report, never inferred from a video completion.
    run('UPDATE knowledge_node SET review_count=?,review_due_at=?,understanding=?,updated_at=? WHERE node_id=?', count, Date.now() + days * DAY, input.remembered ? 'recalled' : node.understanding, Date.now(), node.node_id);
    event(node, input.remembered ? 'שוחזר מהזיכרון' : 'נקבעה חזרה נוספת');
    return shape(nodeRow(nodeId));
  });
}

export function fromNote(noteId) {
  const note = get(`SELECT n.*, l.title lesson_title, l.url, l.source_url FROM lesson_note n JOIN lesson l ON l.uid=n.uid WHERE n.note_id=?`, id(noteId));
  if (!note) throw new Error('ההערה לא נמצאה');
  const existing = get('SELECT * FROM knowledge_node WHERE note_id=?', note.note_id);
  if (existing) return shape(existing);
  const timestamp = note.at_sec === null ? '' : `, ${Math.floor(note.at_sec / 60)}:${String(Math.floor(note.at_sec % 60)).padStart(2, '0')}`;
  return saveNode({ title: note.text.split('\n').find(s => s.trim())?.slice(0, 120) || note.lesson_title,
    summary: note.text, kind: 'concept', domain: 'מחשבה ופנימיות', noteId: note.note_id,
    lessonUid: note.uid, sourceRef: note.lesson_title + timestamp, sourceUrl: note.url || note.source_url || '' });
}

export const knowledgeRouter = Router();
const route = fn => (req, res) => {
  try { res.set('Cache-Control', 'no-store'); fn(req, res); }
  catch (e) { res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'הפריט או הקשר כבר קיימים' : e.message }); }
};
knowledgeRouter.get('/', route((req, res) => res.json(knowledgeSnapshot())));
knowledgeRouter.post('/nodes', route((req, res) => res.json(saveNode(req.body ?? {}))));
knowledgeRouter.patch('/nodes/:id', route((req, res) => res.json(saveNode(req.body ?? {}, req.params.id))));
knowledgeRouter.delete('/nodes/:id', route((req, res) => res.json({ deleted: run('DELETE FROM knowledge_node WHERE node_id=?', id(req.params.id)).changes })));
knowledgeRouter.post('/nodes/:id/review', route((req, res) => res.json(reviewNode(req.params.id, req.body ?? {}))));
knowledgeRouter.post('/nodes/:id/schedule-review', route((req, res) => {
  nodeRow(req.params.id);
  run('UPDATE knowledge_node SET review_due_at=? WHERE node_id=?', Date.now(), id(req.params.id));
  res.json({ scheduled: true });
}));
knowledgeRouter.post('/from-note/:id', route((req, res) => res.json(fromNote(req.params.id))));
knowledgeRouter.post('/edges', route((req, res) => res.json(saveEdge(req.body ?? {}))));
knowledgeRouter.patch('/edges/:id', route((req, res) => res.json(saveEdge(req.body ?? {}, req.params.id))));
knowledgeRouter.delete('/edges/:id', route((req, res) => res.json({ deleted: run('DELETE FROM knowledge_edge WHERE edge_id=?', id(req.params.id)).changes })));
knowledgeRouter.post('/cards', route((req, res) => res.json(saveCard(req.body ?? {}))));
knowledgeRouter.patch('/cards/:id', route((req, res) => res.json(saveCard(req.body ?? {}, req.params.id))));
knowledgeRouter.delete('/cards/:id', route((req, res) => res.json({ deleted: run('DELETE FROM knowledge_card WHERE card_id=?', id(req.params.id)).changes })));
knowledgeRouter.get('/quizlet.tsv', route((req, res) => {
  res.type('text/tab-separated-values; charset=utf-8').attachment('torah-quizlet.tsv').send(quizletExport(req.query.nodeId));
}));
knowledgeRouter.get('/export.json', route((req, res) => {
  res.attachment('torah-knowledge.json').json({ version: 1, exportedAt: new Date().toISOString(), ...knowledgeSnapshot() });
}));
