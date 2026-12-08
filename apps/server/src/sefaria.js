import { Router } from 'express';
import { all, get, run, tx } from './db.js';
import { cachedBook } from './bookSources.js';
import { normalizeBook, summarizeBook, SEFARIA_ORIGIN } from './sefariaStructure.js';
import { createTextPlan } from './textPlans.js';
import { saveNode } from './knowledge.js';

const TTL = 7 * 86400000;
const pending = new Map();
const inputText = value => {
  if (typeof value !== 'string' || !value.trim() || value.length > 300) throw new Error('שם ספר לא תקין');
  return value.trim();
};
async function remote(path) {
  const response = await fetch(`${process.env.SEFARIA_API_ORIGIN || SEFARIA_ORIGIN}${path}`, {
    signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('ספריא אינה זמינה כרגע. אפשר לנסות שוב או להוסיף ספר ידנית.');
  const chunks = []; let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new Error('החיבור גדול מדי. בחר חלק או ספר מסוים.');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString());
  if (data.error) throw new Error('הספר לא נמצא בספריא. נסה את שם החיבור או הוסף ספר ידנית.');
  return data;
}
function saveBook(book) {
  return tx(() => {
    run('INSERT INTO sefaria_book(title,data_json,fetched_at) VALUES(?,?,?) ON CONFLICT(title) DO UPDATE SET data_json=excluded.data_json,fetched_at=excluded.fetched_at', book.title, JSON.stringify(book), book.fetchedAt);
    const unchangedPlans = [];
    for (const source of all('SELECT * FROM text_plan_source WHERE title=?', book.title)) {
      const previous = JSON.parse(source.units_json);
      const option = book.options.find(o => o.key === source.option_key);
      // Only append-only or label-only updates preserve every existing reference
      // and every historical completion. Other changes need a new explicit plan.
      if (!option || previous.length > option.units.length || previous.some((u, i) => u.ref !== option.units[i].ref)) {
        unchangedPlans.push(source.plan_id); continue;
      }
      run('UPDATE text_plan_source SET units_json=?,fetched_at=? WHERE plan_id=?', JSON.stringify(option.units), book.fetchedAt, source.plan_id);
      run('UPDATE text_plan SET total_units=? WHERE plan_id=?', option.units.length, source.plan_id);
    }
    return unchangedPlans;
  });
}
export async function loadBook(value, refresh = false) {
  const requested = inputText(value), cached = cachedBook(requested);
  if (!refresh && cached && Date.now() - cached.fetchedAt < TTL) return { book: cached, stale: false, unchangedPlans: [] };
  const key = requested;
  if (pending.has(key)) return pending.get(key);
  const promise = (async () => {
    try {
      const resolved = await remote(`/api/name/${encodeURIComponent(requested)}?type=ref&limit=1`);
      const canonical = inputText(resolved.index || (resolved.is_book ? resolved.ref : ''));
      const encoded = encodeURIComponent(canonical);
      const [index, shape] = await Promise.all([remote(`/api/v2/raw/index/${encoded}`), remote(`/api/shape/${encoded}`)]);
      const book = normalizeBook(index, shape);
      const unchangedPlans = saveBook(book);
      return { book, stale: false, unchangedPlans };
    } catch (e) {
      if (cached) return { book: cached, stale: true, unchangedPlans: [], warning: 'ספריא אינה זמינה. מוצגים הנתונים האחרונים שנשמרו, עם תאריך העדכון שלהם.' };
      throw new Error(e.name === 'TimeoutError' || e instanceof TypeError ? 'החיבור לספריא לא הצליח. נסה שוב או הוסף ספר ידנית.' : e.message);
    }
  })();
  pending.set(key, promise);
  try { return await promise; } finally { pending.delete(key); }
}
export async function searchBooks(value) {
  const query = inputText(value);
  const stored = all('SELECT title,data_json FROM sefaria_book').map(r => JSON.parse(r.data_json))
    .filter(b => `${b.title} ${b.heTitle}`.toLowerCase().includes(query.toLowerCase()))
    .map(b => ({ title: b.heTitle, key: b.title }));
  try {
    const data = await remote(`/api/name/${encodeURIComponent(query)}?type=ref&limit=15`);
    const matches = (data.completion_objects || []).filter(r => r.type === 'ref').map(r => ({ title: r.title, key: r.key }));
    if (data.is_book && data.index) matches.unshift({ title: data.heRef || data.ref || query, key: data.index });
    return { results: [...new Map([...stored, ...matches].map(r => [r.key, r])).values()].slice(0, 20), offline: false };
  } catch (e) {
    if (stored.length) return { results: stored, offline: true, warning: 'החיפוש בספריא אינו זמין. מוצגים ספרים שנשמרו במערכת.' };
    throw e;
  }
}
export function importBook(input) {
  if (typeof input.requestId !== 'string' || !/^[\w-]{16,100}$/.test(input.requestId)) throw new Error('מזהה בקשה לא תקין');
  const receipt = get('SELECT * FROM book_import WHERE request_id=?', input.requestId);
  if (receipt) {
    if (!receipt.node_id) throw new Error('הספר מהבקשה הזאת כבר הוסר. פתח הוספה חדשה.');
    return { id: receipt.node_id, alreadyExists: true };
  }
  const book = cachedBook(inputText(input.title));
  if (!book) throw new Error('יש לבחור ספר ולטעון את המבנה שלו תחילה');
  const option = book.options.find(o => o.key === input.optionKey);
  if (!option) throw new Error('חלוקת הלימוד אינה זמינה. טען מחדש את הספר.');
  const duplicate = get('SELECT node_id FROM knowledge_book WHERE title=?', book.title);
  if (duplicate && duplicate.node_id !== input.nodeId) return { id: duplicate.node_id, alreadyExists: true };
  const old = input.nodeId ? get('SELECT * FROM knowledge_node WHERE node_id=?', input.nodeId) : null;
  if (input.nodeId && (!old || old.kind !== 'book')) throw new Error('הספר הקיים לא נמצא במפה');
  const binding = old && get('SELECT title,option_key FROM knowledge_book WHERE node_id=?', old.node_id);
  if (binding && binding.title !== book.title) throw new Error('הספר כבר מחובר לחיבור אחר. הוסף את החיבור החדש כפריט נפרד.');
  if (typeof input.createPlan !== 'boolean') throw new Error('יש לבחור האם ליצור מסלול יומי');
  let completed = 0;
  if (input.createPlan) {
    completed = input.nextRef === '__finished__' ? option.units.length : option.units.findIndex(u => u.ref === input.nextRef);
    if (completed < 0) throw new Error('יש לבחור את המקום הבא ללימוד מתוך מבנה הספר');
    if (!Number.isSafeInteger(input.unitsPerDay) || input.unitsPerDay < 1 || input.unitsPerDay > 1000) throw new Error('הקצב היומי צריך להיות בין 1 ל־1000');
    if (!['daily', 'study_days'].includes(input.cadence)) throw new Error('יש לבחור ימי לימוד');
    if ((old?.text_plan_id || old?.track_id) && input.replaceLink !== true) throw new Error('יצירת המסלול מחליפה את הקישור הקיים של הספר. יש לאשר את הבחירה.');
  }
  return tx(() => {
    let planId;
    if (input.createPlan) {
      planId = createTextPlan({ title: option.scope === book.title ? book.heTitle : option.label.replace(/ — לפי .+$/, ''), unitSingular: option.unitSingular, unitPlural: option.unitPlural,
        firstUnit: 1, totalUnits: option.units.length, completedUnits: completed,
        unitsPerDay: input.unitsPerDay, cadence: input.cadence }).planId;
      run('INSERT INTO text_plan_source(plan_id,title,option_key,units_json,fetched_at) VALUES(?,?,?,?,?)', planId, book.title, option.key, JSON.stringify(option.units), book.fetchedAt);
    }
    const node = saveNode({ ...(old ? {} : { title: book.heTitle, kind: 'book', domain: input.domain, stage: input.stage, sourceRef: book.title, sourceUrl: book.sourceUrl }),
      ...(planId ? { textPlanId: planId, trackId: null } : {}) }, old?.node_id);
    run('INSERT INTO knowledge_book(node_id,title,option_key) VALUES(?,?,?) ON CONFLICT(node_id) DO UPDATE SET option_key=excluded.option_key', node.id, book.title, option.key);
    run('INSERT INTO book_import(request_id,node_id) VALUES(?,?)', input.requestId, node.id);
    return { id: node.id, planId: planId || null };
  });
}

export const sefariaRouter = Router();
const route = fn => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message }); }
};
sefariaRouter.get('/search', route(req => searchBooks(req.query.q)));
const details = async (title, refresh) => {
  const { book, ...state } = await loadBook(title, refresh);
  return { book: summarizeBook(book), ...state };
};
sefariaRouter.get('/book', route(req => details(req.query.title, false)));
sefariaRouter.post('/refresh', route(req => details(req.body.title, true)));
sefariaRouter.get('/units', route(req => {
  const book = cachedBook(inputText(req.query.title));
  const option = book?.options.find(o => o.key === req.query.optionKey);
  if (!option) throw new Error('יש לטעון את הספר ולבחור חלוקת לימוד');
  const q = String(req.query.q || '').trim().toLowerCase();
  const matches = option.units.map((u, index) => ({ ...u, index })).filter(u => !q || `${u.label} ${u.ref}`.toLowerCase().includes(q));
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  return { units: matches.slice(offset, offset + 100), total: matches.length, offset };
}));
sefariaRouter.post('/import', route(req => importBook(req.body)));
