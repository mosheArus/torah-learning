import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { makeLibrary, startServer } from './helpers.js';

async function fixture(fn) {
  const lib = makeLibrary(); let srv;
  try { srv = await startServer(lib.root); await fn(srv, lib); }
  finally { if (srv) await srv.stop(); lib.cleanup(); }
}
const complete = (srv, id, date, options = {}) => srv.send('POST', `/api/daily-routines/${id}/complete`, { date, requestId: randomUUID(), extra: false, ...options });

test('personal day starts from the agreed 180-minute core without claiming completion or mastery', () => fixture(async srv => {
  const { body } = await srv.get('/api/daily-routines');
  assert.equal(body.routines.length, 6);
  assert.equal(body.routines.reduce((sum, r) => sum + r.minutes, 0), 180);
  assert.ok(body.routines.every(r => r.todayCount === 0 && r.totalCount === 0 && r.nodeId));
  assert.ok(body.routines.some(r => r.title.includes('Quizlet')));
  assert.ok(body.routines.find(r => r.title.includes('גמרא')).instruction.includes('דרך תבונות'));
}));

test('completion, extra learning, retry and undo update the map without changing mastery or measured minutes', () => fixture(async srv => {
  const { date, routines } = (await srv.get('/api/daily-routines')).body;
  const r = routines.find(r => r.title.startsWith('נ״ך'));
  const priorMinutes = (await srv.get('/api/knowledge')).body.history.reduce((sum, d) => sum + d.minutes, 0);
  const requestId = randomUUID();
  let result = await complete(srv, r.id, date, { requestId, nextPosition: 'מלכים א יג, פסוק ג' });
  assert.equal(result.status, 200); assert.equal(result.body.totalCount, 1);
  assert.equal((await complete(srv, r.id, date, { requestId })).body.totalCount, 1);
  assert.equal((await complete(srv, r.id, date)).body.totalCount, 1);
  const firstId = result.body.lastCompletionId;
  result = await complete(srv, r.id, date, { extra: true, expectedCount: 1, nextPosition: 'מלכים א יד' });
  assert.equal(result.status, 200); assert.equal(result.body.totalCount, 2);
  assert.equal((await complete(srv, r.id, date, { extra: true, expectedCount: 1 })).status, 400);
  assert.equal((await srv.send('POST', `/api/daily-routines/${r.id}/undo`, { date, completionId: firstId })).status, 400);
  let map = (await srv.get('/api/knowledge')).body;
  assert.equal(map.nodes.find(n => n.id === r.nodeId).position, 'מלכים א יד');
  assert.equal(map.nodes.find(n => n.id === r.nodeId).learningSessions, 2);
  assert.equal(map.nodes.find(n => n.id === r.nodeId).understanding, 'unknown');
  assert.equal(map.history.reduce((sum, d) => sum + d.minutes, 0), priorMinutes);
  assert.equal(map.history.find(d => d.date === date).routines, 2);
  result = await srv.send('POST', `/api/daily-routines/${r.id}/undo`, { date, completionId: result.body.lastCompletionId });
  assert.equal(result.body.position, 'מלכים א יג, פסוק ג');
  assert.equal(result.body.todayCount, 1);
  await srv.send('POST', `/api/daily-routines/${r.id}/undo`, { date, completionId: firstId });
  assert.equal((await complete(srv, r.id, date, { requestId })).body.totalCount, 0, 'retry of an undone request must not resurrect it');
  map = (await srv.get('/api/knowledge')).body;
  assert.equal(map.nodes.find(n => n.id === r.nodeId).position, r.position);
}));

test('invalid dates, inactive cards and invalid links cannot record learning; manual map corrections survive undo', () => fixture(async srv => {
  const { date, routines } = (await srv.get('/api/daily-routines')).body;
  const r = routines[0];
  assert.equal((await complete(srv, r.id, '2000-01-01')).status, 400);
  assert.equal((await srv.send('PATCH', `/api/daily-routines/${r.id}`, { minutes: 0 })).status, 400);
  assert.equal((await srv.send('PATCH', `/api/daily-routines/${r.id}`, { nodeId: 987654 })).status, 400);
  await srv.send('PATCH', `/api/daily-routines/${r.id}`, { active: false });
  assert.equal((await complete(srv, r.id, date)).status, 400);
  await srv.send('PATCH', `/api/daily-routines/${r.id}`, { active: true });
  const completed = (await complete(srv, r.id, date, { nextPosition: 'מקום חדש' })).body;
  await srv.send('PATCH', `/api/knowledge/nodes/${r.nodeId}`, { position: 'תיקון ידני מאוחר יותר' });
  const undone = await srv.send('POST', `/api/daily-routines/${r.id}/undo`, { date, completionId: completed.lastCompletionId });
  assert.equal(undone.body.position, 'תיקון ידני מאוחר יותר');
}));

test('daily cards keep edits across restart and a new day resets only today counts', async () => {
  const lib = makeLibrary(); let srv;
  try {
    srv = await startServer(lib.root);
    const { date, routines } = (await srv.get('/api/daily-routines')).body;
    const r = routines[0];
    await srv.send('PATCH', `/api/daily-routines/${r.id}`, { title: 'השם שלי', minutes: 40 });
    await complete(srv, r.id, date, { nextPosition: 'דף קכה עמוד ב' });
    await srv.stop(); srv = null;
    const db = new DatabaseSync(path.join(lib.root, 'data/torah.db'));
    const yesterday = new Date(`${date}T12:00:00Z`); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    db.prepare('UPDATE routine_completion SET date=?').run(yesterday.toISOString().slice(0, 10)); db.close();
    srv = await startServer(lib.root);
    const result = (await srv.get('/api/daily-routines')).body.routines;
    assert.equal(result.length, 6);
    assert.equal(result[0].title, 'השם שלי'); assert.equal(result[0].minutes, 40);
    assert.equal(result[0].todayCount, 0); assert.equal(result[0].totalCount, 1); assert.equal(result[0].weekCount, 1);
    assert.equal(result[0].position, 'דף קכה עמוד ב');
  } finally { if (srv) await srv.stop(); lib.cleanup(); }
});

test('deleting a daily card removes only its own history and preserves linked knowledge and plans', () => fixture(async srv => {
  const snapshot = (await srv.get('/api/daily-routines')).body;
  const card = snapshot.routines[0];
  await complete(srv, card.id, snapshot.date, { nextPosition: 'מקום שנשמר' });

  const plan = (await srv.send('POST', '/api/text-plans', { title: 'מסלול שנשאר', totalUnits: 10, completedUnits: 2, unitsPerDay: 1 })).body;
  const linkedCard = (await srv.send('POST', '/api/daily-routines', { title: 'כרטיס זמני', instruction: 'ללמוד', minutes: 10, textPlanId: plan.planId })).body;
  assert.equal((await srv.send('DELETE', `/api/daily-routines/${linkedCard.id}`)).body.deleted, true);
  assert.ok((await srv.get('/api/daily-learning')).body.plans.some(item => item.planId === plan.planId), 'deleting a card must not delete its plan');

  const deleted = await srv.send('DELETE', `/api/daily-routines/${card.id}`);
  assert.equal(deleted.status, 200); assert.equal(deleted.body.deleted, true);
  assert.equal((await srv.get('/api/daily-routines')).body.routines.length, 5);
  const map = (await srv.get('/api/knowledge')).body;
  assert.ok(map.nodes.some(node => node.id === card.nodeId), 'deleting a card must not delete its knowledge item');
  assert.equal(map.nodes.find(node => node.id === card.nodeId).learningSessions, 0, 'the deleted card history must be removed');
  assert.equal((await complete(srv, card.id, snapshot.date)).status, 400);
}));

test('additional book portions advance precisely, cap at the end, reject stale requests and undo the full day', () => fixture(async srv => {
  const date = (await srv.get('/api/daily-learning')).body.date;
  const plan = (await srv.send('POST', '/api/text-plans', { title: 'ספר לבדיקה', firstUnit: 10, totalUnits: 8, completedUnits: 1, unitsPerDay: 3 })).body;
  const endpoint = `/api/text-plans/${plan.planId}/today`;
  let next = (await srv.send('PATCH', endpoint, { date, done: true })).body;
  assert.equal(next.completedUnits, 4);
  assert.deepEqual(next.nextAssignment, { from: 14, to: 16, count: 3 });
  const edited = await srv.send('PATCH', `/api/text-plans/${plan.planId}`, { completedUnits: 4, firstUnit: 10, unitsPerDay: 3 });
  assert.equal(edited.body.todayDone, true, 'editing unchanged progress must not erase daily history');
  next = (await srv.send('PATCH', endpoint, { date, done: true, extra: true, expectedCompletedUnits: 4 })).body;
  assert.equal(next.completedUnits, 7);
  assert.deepEqual(next.nextAssignment, { from: 17, to: 17, count: 1 });
  assert.equal((await srv.send('PATCH', endpoint, { date, done: true, extra: true, expectedCompletedUnits: 4 })).status, 400);
  next = (await srv.send('PATCH', endpoint, { date, done: true, extra: true, expectedCompletedUnits: 7 })).body;
  assert.equal(next.completedUnits, 8); assert.equal(next.nextAssignment, null);
  next = (await srv.send('PATCH', endpoint, { date, done: false })).body;
  assert.equal(next.completedUnits, 1); assert.equal(next.todayDone, false);
}));
