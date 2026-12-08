import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeLibrary, startServer } from './helpers.js';

let lib, srv;
before(async () => { lib = makeLibrary(); srv = await startServer(lib.root); });
after(async () => { await srv?.stop(); lib?.cleanup(); });
const snapshot = async () => (await srv.get('/api/knowledge')).body;
const create = async (body) => {
  const res = await srv.send('POST', '/api/knowledge/nodes', body);
  assert.equal(res.status, 200, res.text);
  return res.body;
};

test('starting library separates self-reported coverage from knowledge and survives restarts without resurrection', async () => {
  const initial = await snapshot();
  assert.ok(initial.nodes.some(n => n.title.includes('שמונה שערים')));
  assert.ok(initial.nodes.some(n => n.title.includes('ברכות') && n.stage === 'completed'));
  assert.ok(initial.nodes.every(n => n.understanding === 'unknown'));
  assert.ok(initial.nodes.every(n => n.progress === null));
  assert.equal(initial.edges.length, 0, 'no fabricated scholarly connections');
  const removed = initial.nodes.find(n => n.title.includes('פנים מאירות'));
  await srv.send('DELETE', `/api/knowledge/nodes/${removed.id}`);
  const edited = initial.nodes.find(n => n.title.includes('חולין'));
  await srv.send('PATCH', `/api/knowledge/nodes/${edited.id}`, { position: 'דף קכה ע״ב' });
  await srv.stop(); srv = await startServer(lib.root);
  const afterRestart = await snapshot();
  assert.equal(afterRestart.nodes.length, initial.nodes.length - 1);
  assert.equal(afterRestart.nodes.find(n => n.id === edited.id).position, 'דף קכה ע״ב');
  assert.ok(!afterRestart.nodes.some(n => n.id === removed.id));
});

test('linked progress follows completion and undo, never changes comprehension, and detaches safely', async () => {
  const plan = (await srv.send('POST', '/api/text-plans', { title: 'מסלול בדיקה', totalUnits: 10, completedUnits: 2, unitsPerDay: 2 })).body;
  const n = await create({ title: 'ספר מקושר', kind: 'book', domain: 'הלכה', textPlanId: plan.planId });
  let linked = (await snapshot()).nodes.find(item => item.id === n.id);
  assert.equal(linked.progress.percent, 20);
  await srv.send('PATCH', `/api/text-plans/${plan.planId}/today`, { done: true });
  linked = (await snapshot()).nodes.find(item => item.id === n.id);
  assert.equal(linked.progress.percent, 40);
  assert.equal(linked.understanding, 'unknown');
  await srv.send('PATCH', `/api/text-plans/${plan.planId}/today`, { done: false });
  assert.equal((await snapshot()).nodes.find(item => item.id === n.id).progress.percent, 20);
  await srv.send('DELETE', `/api/text-plans/${plan.planId}`);
  linked = (await snapshot()).nodes.find(item => item.id === n.id);
  assert.equal(linked.textPlanId, null);
  assert.equal(linked.progress, null);
});

test('connections require distinct existing nodes and sources for sourced claims; suggestions remain explicit', async () => {
  const a = await create({ title: 'מקור א' });
  const b = await create({ title: 'מקור ב' });
  const input = { fromId: a.id, toId: b.id, relation: 'parallel', provenance: 'source', explanation: 'השוואה בין שני קטעים' };
  assert.equal((await srv.send('POST', '/api/knowledge/edges', input)).status, 400);
  const res = await srv.send('POST', '/api/knowledge/edges', { ...input, provenance: 'suggestion' });
  assert.equal(res.status, 200);
  assert.equal((await snapshot()).edges.find(e => e.id === res.body.id).provenance, 'suggestion');
  assert.equal((await srv.send('PATCH', `/api/knowledge/edges/${res.body.id}`, { ...input, sourceRef: 'מקור א, פרק ב; מקור ב, פרק ג' })).status, 200);
  assert.equal((await srv.send('POST', '/api/knowledge/edges', { ...input, toId: a.id })).status, 400);
  assert.equal((await srv.send('POST', '/api/knowledge/edges', { ...input, toId: 999999 })).status, 400);
  await srv.send('DELETE', `/api/knowledge/nodes/${a.id}`);
  assert.ok(!(await snapshot()).edges.some(e => e.id === res.body.id));
});

test('Quizlet export excludes drafts, retains provenance, and preserves exactly one physical line per card', async () => {
  const n = await create({ title: 'הלכה — שאלת בדיקה', domain: 'הלכה' });
  const draft = { nodeId: n.id, question: 'מה הדין?\nובאיזה מקרה?', answer: 'תשובה\tעם תנאי\nושורה שנייה', sourceRef: 'מקור\nסעיף א', approved: false };
  const card = (await srv.send('POST', '/api/knowledge/cards', draft)).body;
  assert.equal((await srv.get('/api/knowledge/quizlet.tsv')).text, '');
  assert.equal((await srv.send('PATCH', `/api/knowledge/cards/${card.id}`, { ...draft, approved: true })).status, 200);
  const exported = (await srv.get('/api/knowledge/quizlet.tsv')).text;
  assert.equal(exported.split('\n').length, 1);
  assert.equal(exported.split('\t').length, 2);
  assert.match(exported, /מקור: מקור סעיף א/);
  assert.equal((await srv.send('POST', '/api/knowledge/cards', { ...draft, sourceRef: '' })).status, 400);
  await srv.send('DELETE', `/api/knowledge/nodes/${n.id}`);
  assert.equal((await srv.get('/api/knowledge/quizlet.tsv')).text, '');
});

test('note import is idempotent and retains source identity without asserting understanding', async () => {
  const video = (await srv.get('/api/videos')).body[0];
  const note = (await srv.send('POST', '/api/notes', { uid: video.uid, text: 'שאלה מתוך השיעור\nמה פירוש הדברים?', atSec: 83 })).body;
  const first = await srv.send('POST', `/api/knowledge/from-note/${note.noteId}`, {});
  assert.equal(first.status, 200, first.text);
  const second = await srv.send('POST', `/api/knowledge/from-note/${note.noteId}`, {});
  assert.equal(first.body.id, second.body.id);
  assert.equal(first.body.noteId, note.noteId);
  assert.equal(first.body.lessonUid, video.uid);
  assert.equal(first.body.understanding, 'unknown');
  assert.match(first.body.sourceRef, /1:23/);
  assert.equal(first.body.summary, 'שאלה מתוך השיעור\nמה פירוש הדברים?');
});

test('recall is explicit, advances a review schedule, and rejects malformed updates without losing content', async () => {
  const n = await create({ title: 'רעיון לחזרה', summary: 'הסבר מקורי', understanding: 'explain' });
  await srv.send('POST', `/api/knowledge/nodes/${n.id}/schedule-review`, {});
  assert.ok((await snapshot()).nodes.find(item => item.id === n.id).reviewDueAt <= Date.now());
  assert.equal((await srv.send('POST', `/api/knowledge/nodes/${n.id}/review`, { remembered: 'yes' })).status, 400);
  const recalled = (await srv.send('POST', `/api/knowledge/nodes/${n.id}/review`, { remembered: true })).body;
  assert.equal(recalled.understanding, 'recalled');
  assert.equal(recalled.reviewCount, 1);
  assert.ok(recalled.reviewDueAt > Date.now());
  assert.equal((await srv.send('PATCH', `/api/knowledge/nodes/${n.id}`, { sourceUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await srv.send('PATCH', `/api/knowledge/nodes/${n.id}`, { title: '' })).status, 400);
  assert.equal((await srv.send('PATCH', `/api/knowledge/nodes/${n.id}`, { understanding: 'all-knowing' })).status, 400);
  assert.equal((await snapshot()).nodes.find(item => item.id === n.id).summary, 'הסבר מקורי');
  const failed = (await srv.send('POST', `/api/knowledge/nodes/${n.id}/review`, { remembered: false })).body;
  assert.equal(failed.reviewCount, 0);
  assert.equal(failed.summary, 'הסבר מקורי');
  const backup = await srv.get('/api/knowledge/export.json');
  assert.equal(backup.status, 200);
  assert.equal(backup.body.version, 1);
  assert.ok(backup.body.nodes.some(item => item.id === n.id));
});
