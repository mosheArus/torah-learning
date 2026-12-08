import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { normalizeBook } from '../apps/server/src/sefariaStructure.js';
import { makeLibrary, startServer } from './helpers.js';

const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/sefaria/${name}.json`, import.meta.url)));
const normalized = name => { const { index, shape } = fixture(name); return normalizeBook(index, shape); };
const option = (book, suffix) => book.options.find(o => o.key.endsWith(suffix));

test('Sefaria counts actual chapter/verse/mishnah addresses, including chapter boundaries', () => {
  const genesis = normalized('genesis');
  assert.equal(option(genesis, 'level:0').units.length, 50);
  assert.equal(option(genesis, 'level:1').units.length, 1533);
  assert.equal(option(genesis, 'level:1').units.at(-1).ref, 'Genesis 50:26');
  const mishnah = normalized('mishnah');
  assert.equal(option(mishnah, 'level:0').units.length, 9);
  const units = option(mishnah, 'level:1').units;
  assert.equal(units.length, 57);
  assert.deepEqual(units.slice(4, 6).map(u => u.ref), ['Mishnah Berakhot 1:5', 'Mishnah Berakhot 2:1']);
});

test('Bavli counts do not confuse padded length, amudim, dafim and chapters', () => {
  const book = normalized('chullin');
  const amudim = option(book, 'level:0').units, dafim = option(book, '|daf').units;
  assert.equal(amudim.length, 281); assert.equal(dafim.length, 141);
  assert.equal(amudim[0].ref, 'Chullin 2a'); assert.equal(amudim.at(-1).ref, 'Chullin 142a');
  assert.equal(dafim[0].ref, 'Chullin 2a-2b'); assert.equal(dafim.at(-1).ref, 'Chullin 142a');
  assert.equal(option(book, 'alt|chapters').units.length, 12);
});

test('complex books preserve named sections rather than inventing gate numbers', () => {
  const book = normalized('shaarei');
  assert.equal(book.title, "Sha'arei Orah");
  const parts = option(book, 'all|parts').units;
  assert.equal(parts.length, 10);
  assert.match(parts[0].ref, /Introduction$/);
  assert.match(parts[3].ref, /Third and Fourth Gates/);
  assert.equal(option(book, 'all|פסקאות').units.length, 1559);
});

test('offset numbering and sparse commentary are preserved; unsupported addresses are not guessed', () => {
  const index = { title: 'Example', schema: { depth: 2, addressTypes: ['Integer', 'Integer'], sectionNames: ['Chapter', 'Paragraph'], index_offsets_by_depth: { 2: [0, 3] } } };
  let book = normalizeBook(index, [{ title: 'Example', chapters: [3, 2] }]);
  assert.equal(option(book, 'level:1').units[3].ref, 'Example 2:4');
  book = normalizeBook({ ...index, schema: { ...index.schema, index_offsets_by_depth: undefined } }, [{ title: 'Example', chapters: [0, 2] }]);
  assert.equal(option(book, 'level:0').units[0].ref, 'Example 2');
  index.schema.addressTypes = ['UnsupportedAddress', 'Integer'];
  book = normalizeBook(index, [{ title: 'Example', chapters: [3, 2] }]);
  assert.equal(book.options.length, 0); assert.ok(book.notes.length);
});

// Fixtures record public Sefaria structure metadata, not full text. Every
// integration test uses an isolated local API and a disposable personal DB.
async function setup(fn) {
  const lib = makeLibrary();
  const books = Object.fromEntries(['genesis', 'chullin', 'shaarei', 'mishnah'].map(n => { const b = fixture(n); return [b.index.title, b]; }));
  const state = { offline: false, books, calls: 0 };
  const upstream = createServer((req, res) => {
    state.calls++;
    if (state.offline) { res.writeHead(503); res.end('{}'); return; }
    const url = new URL(req.url, 'http://localhost');
    const key = decodeURIComponent(url.pathname.split('/').at(-1));
    const book = books[key] || (key === 'משנה ברכות' ? books['Mishnah Berakhot'] : null);
    let data;
    if (url.pathname.startsWith('/api/name/')) data = book ? { is_book: true, index: book.index.title, ref: book.index.title, completion_objects: [{ title: book.index.title, key: book.index.title, type: 'ref' }] } : { completion_objects: [] };
    else if (url.pathname.startsWith('/api/v2/raw/index/')) data = book?.index;
    else if (url.pathname.startsWith('/api/shape/')) data = book?.shape;
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data || { error: 'not found' }));
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const env = { SEFARIA_API_ORIGIN: `http://127.0.0.1:${upstream.address().port}` };
  let srv;
  try {
    srv = await startServer(lib.root, env);
    await fn(srv, state, { lib, restart: async () => { await srv.stop(); srv = await startServer(lib.root, env); return srv; } });
  } finally { if (srv) await srv.stop(); await new Promise(r => upstream.close(r)); lib.cleanup(); }
}
const load = (srv, title) => srv.get(`/api/sefaria/book?title=${encodeURIComponent(title)}`);
const payload = (extra = {}) => ({ requestId: randomUUID(), title: 'Mishnah Berakhot', optionKey: 'Mishnah Berakhot|level:1', domain: 'משנה ותלמוד', stage: 'active', createPlan: true, nextRef: 'Mishnah Berakhot 1:5', unitsPerDay: 2, cadence: 'daily', ...extra });
const importBook = (srv, extra) => srv.send('POST', '/api/sefaria/import', extra);
const plans = async srv => (await srv.get('/api/daily-learning')).body.plans;

test('import is idempotent and uses server totals; daily, routine and map follow exact refs across chapters', () => setup(async srv => {
  assert.equal((await load(srv, 'משנה ברכות')).status, 200);
  const input = payload({ totalUnits: 999 });
  const created = await importBook(srv, input);
  assert.equal(created.status, 200, created.text);
  assert.equal((await importBook(srv, input)).body.id, created.body.id);
  assert.equal((await importBook(srv, payload())).body.id, created.body.id);
  assert.equal((await plans(srv)).length, 1);
  let plan = (await plans(srv))[0];
  assert.equal(plan.totalUnits, 57); assert.equal(plan.completedUnits, 4);
  assert.equal(plan.assignment.fromRef, 'Mishnah Berakhot 1:5');
  assert.equal(plan.assignment.toRef, 'Mishnah Berakhot 2:1');
  assert.match(plan.assignment.sourceUrl, /^https:\/\/www.sefaria.org\//);
  const routine = (await srv.send('POST', '/api/daily-routines', { title: 'משניות', minutes: 20, instruction: 'ללמוד', nodeId: created.body.id })).body;
  const daily = (await srv.get('/api/daily-routines')).body;
  const marked = await srv.send('POST', `/api/daily-routines/${routine.id}/complete`, { requestId: randomUUID(), date: daily.date, target: routine.linked.target, extra: false });
  assert.equal(marked.status, 200, marked.text);
  plan = (await plans(srv))[0];
  assert.equal(plan.completedUnits, 6); assert.equal(plan.nextAssignment.fromRef, 'Mishnah Berakhot 2:2');
  const node = (await srv.get('/api/knowledge')).body.nodes.find(n => n.id === created.body.id);
  assert.equal(node.progress.done, 6); assert.equal(node.progress.nextLabel, plan.nextAssignment.label);
  assert.equal(marked.body.linked.nextLabel, plan.nextAssignment.label);
  assert.equal(node.understanding, 'unknown');
  assert.equal((await srv.send('PATCH', `/api/text-plans/${plan.planId}`, { totalUnits: 100 })).status, 400);
  assert.equal((await srv.send('PATCH', `/api/text-plans/${plan.planId}`, { firstUnit: 2 })).status, 400);
  assert.equal((await srv.send('PATCH', `/api/text-plans/${plan.planId}`, { completedUnits: 100 })).status, 400);
  assert.equal((await srv.send('PATCH', `/api/text-plans/${plan.planId}/today`, { done: false })).status, 200);
  assert.equal((await plans(srv))[0].nextAssignment.fromRef, 'Mishnah Berakhot 1:5');
}));

test('linking metadata preserves personal explanations and existing track; replacing link requires explicit choice', () => setup(async srv => {
  await load(srv, 'Chullin');
  const node = (await srv.get('/api/knowledge')).body.nodes.find(n => n.title.includes('חולין'));
  const source = (await srv.get('/api/tracks')).body.sources.find(s => s.kind === 'local');
  const track = (await srv.send('POST', '/api/tracks', { title: 'שיעורי חולין', seriesId: source.seriesId, perWeek: 3 })).body;
  await srv.send('PATCH', `/api/knowledge/nodes/${node.id}`, { trackId: track.trackId, summary: 'הבנתי את הסוגיה', understanding: 'explain' });
  const input = payload({ nodeId: node.id, title: 'Chullin', optionKey: 'Chullin|level:0', createPlan: false });
  assert.equal((await importBook(srv, input)).status, 200);
  let saved = (await srv.get('/api/knowledge')).body.nodes.find(n => n.id === node.id);
  assert.equal(saved.trackId, track.trackId); assert.equal(saved.position, node.position);
  assert.equal(saved.summary, 'הבנתי את הסוגיה'); assert.equal(saved.understanding, 'explain');
  const replacement = { ...input, requestId: randomUUID(), createPlan: true, nextRef: 'Chullin 124a' };
  assert.equal((await importBook(srv, replacement)).status, 400);
  const result = await importBook(srv, { ...replacement, replaceLink: true });
  assert.equal(result.status, 200, result.text);
  saved = (await srv.get('/api/knowledge')).body.nodes.find(n => n.id === node.id);
  assert.equal(saved.trackId, null); assert.equal(saved.textPlanId, result.body.planId);
  assert.equal((await plans(srv))[0].nextAssignment.fromRef, 'Chullin 124a');
  assert.ok((await srv.get('/api/tracks')).body.tracks.find(t => t.trackId === track.trackId));
}));

test('cache survives restart/offline; source refresh cannot shift learned references; deletion preserves plan and prevents retry resurrection', () => setup(async (initial, state, context) => {
  let srv = initial;
  await load(srv, 'Mishnah Berakhot');
  const input = payload();
  const made = (await importBook(srv, input)).body;
  const before = (await plans(srv))[0];
  state.books['Mishnah Berakhot'].shape[0].chapters.push(1);
  let refreshed = await srv.send('POST', '/api/sefaria/refresh', { title: input.title });
  assert.equal(refreshed.status, 200); assert.deepEqual(refreshed.body.unchangedPlans, []);
  assert.equal((await plans(srv))[0].totalUnits, 58);
  assert.equal((await plans(srv))[0].completedUnits, before.completedUnits);
  // Insertion before the cursor makes old numeric positions ambiguous.
  state.books['Mishnah Berakhot'].shape[0].chapters[0]++;
  refreshed = await srv.send('POST', '/api/sefaria/refresh', { title: input.title });
  assert.deepEqual(refreshed.body.unchangedPlans, [made.planId]);
  let plan = (await plans(srv))[0];
  assert.equal(plan.totalUnits, 58); assert.equal(plan.source.updateAvailable, true);
  assert.equal(plan.nextAssignment.toRef, before.nextAssignment.toRef);
  state.offline = true;
  srv = await context.restart();
  const offline = await srv.send('POST', '/api/sefaria/refresh', { title: input.title });
  assert.equal(offline.status, 200); assert.equal(offline.body.stale, true);
  assert.equal((await srv.get('/api/sefaria/search?q=Mishnah')).body.offline, true);
  assert.equal((await load(srv, 'Unknown Book')).status, 400);
  assert.equal((await srv.send('DELETE', `/api/knowledge/nodes/${made.id}`)).status, 200);
  assert.equal((await plans(srv))[0].completedUnits, before.completedUnits);
  assert.equal((await importBook(srv, input)).status, 400);
  assert.ok(!(await srv.get('/api/knowledge')).body.nodes.some(n => n.id === made.id));
}));

test('invalid imports never create partial books/plans; locations are searchable and bounded', () => setup(async srv => {
  await load(srv, 'Chullin');
  const results = await srv.get('/api/sefaria/units?title=Chullin&optionKey=Chullin%7Clevel%3A0&q=124');
  assert.deepEqual(results.body.units.map(u => u.ref), ['Chullin 124a', 'Chullin 124b']);
  assert.equal((await srv.get('/api/sefaria/units?title=Chullin&optionKey=Chullin%7Clevel%3A0')).body.units.length, 100);
  await load(srv, 'Mishnah Berakhot');
  for (const extra of [{ domain: 'bad' }, { nextRef: 'Mishnah Berakhot 999:1' }, { optionKey: 'bad' }, { unitsPerDay: 1.5 }]) {
    assert.equal((await importBook(srv, payload(extra))).status, 400);
  }
  assert.equal((await plans(srv)).length, 0);
  assert.ok(!(await srv.get('/api/knowledge')).body.nodes.some(n => n.book));
}));

test('migration 15 preserves previous personal data and upgrades only once', async () => {
  const lib = makeLibrary(); let srv;
  try {
    srv = await startServer(lib.root);
    const before = (await srv.get('/api/knowledge')).body.nodes;
    await srv.stop(); srv = null;
    const db = new DatabaseSync(path.join(lib.root, 'data/torah.db'));
    db.exec(`DROP TABLE voice_timeline;
      DROP TABLE voice_weekly_reflection;
      DROP TABLE voice_entry_creation;
      DROP TABLE voice_creation;
      DROP TABLE voice_practice;
      DROP TABLE voice_entry_version;
      DROP TABLE voice_entry;
      DROP TABLE voice_question_version;
      DROP TABLE voice_question;
      DROP TABLE voice_direction_version;
      DROP TABLE voice_direction;
      DROP TABLE ai_skill;
      DROP TABLE book_import;
      DROP TABLE knowledge_book;
      DROP TABLE text_plan_source;
      DROP TABLE sefaria_book;
      PRAGMA user_version=14;`); db.close();
    for (let i = 0; i < 2; i++) {
      srv = await startServer(lib.root);
      assert.deepEqual((await srv.get('/api/knowledge')).body.nodes, before);
      await srv.stop(); srv = null;
    }
  } finally { if (srv) await srv.stop(); lib.cleanup(); }
});
