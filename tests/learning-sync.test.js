import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { makeLibrary, startServer } from './helpers.js';

async function fixture(fn) {
  const lib = makeLibrary(); let srv;
  try { srv = await startServer(lib.root); await fn(srv, lib); }
  finally { if (srv) await srv.stop(); lib.cleanup(); }
}
async function setup(srv, kind = 'track') {
  const { date, routines } = (await srv.get('/api/daily-routines')).body;
  const card = routines[0];
  let id;
  if (kind === 'track') {
    const source = (await srv.get('/api/tracks')).body.sources.find(s => s.kind === 'local');
    const made = await srv.send('POST', '/api/tracks', { title: 'מסלול מסונכרן', seriesId: source.seriesId, perWeek: 5 });
    assert.equal(made.status, 200); id = made.body.trackId;
  } else id = (await srv.send('POST', '/api/text-plans', { title: 'ספר מסונכרן', totalUnits: 5, firstUnit: 1, unitsPerDay: 2 })).body.planId;
  const bound = await srv.send('PATCH', `/api/daily-routines/${card.id}`, { trackId: kind === 'track' ? id : null, textPlanId: kind === 'text' ? id : null });
  assert.equal(bound.status, 200);
  return { date, id, card: bound.body };
}
const getCard = async (srv, id) => (await srv.get('/api/daily-routines')).body.routines.find(r => r.id === id);
const mark = (srv, card, date, extra = {}) => srv.send('POST', `/api/daily-routines/${card.id}/complete`, { date, requestId: randomUUID(), extra: false, target: card.linked.target, ...extra });
const undo = (srv, card, date, extra = {}) => srv.send('POST', `/api/daily-routines/${card.id}/undo`, { date, requestId: randomUUID(), target: card.linked.undoTarget, ...extra });

test('daily, library, tracks, knowledge and stats share one media completion; stale cards and retries never advance the next lesson', () => fixture(async srv => {
  const { card, id, date } = await setup(srv);
  assert.equal(card.linked.done, 0);
  const firstUid = card.linked.next.uid;
  const requestId = randomUUID();
  let result = await mark(srv, card, date, { requestId });
  assert.equal(result.status, 200); assert.equal(result.body.linked.done, 1);
  assert.equal((await mark(srv, card, date, { requestId })).body.linked.done, 1);
  assert.equal((await mark(srv, card, date)).status, 400);
  const track = (await srv.get('/api/tracks')).body.tracks.find(t => t.trackId === id);
  assert.equal(track.done, 1); assert.notEqual(track.nextUp[0].uid, firstUid);
  const map = (await srv.get('/api/knowledge')).body;
  const node = map.nodes.find(n => n.id === card.nodeId);
  assert.equal(node.trackId, id); assert.equal(node.progress.done, 1);
  assert.equal(node.learningSessions, 0, 'linked completion must not fabricate a free session');
  assert.equal(node.understanding, 'unknown');
  assert.equal(map.history.find(d => d.date === date).lessons, 1);
  assert.equal(map.history.find(d => d.date === date).routines, 0);
  assert.equal((await srv.get('/api/study/stats')).body.week.lessonsDone, 1);
  assert.equal((await srv.get('/api/study/stats')).body.today.seconds, 0);
  const progress = (await srv.get('/api/progress')).body.lessons;
  assert.equal(progress[card.linked.next.filename].done, true);
  // Completing from another surface updates the daily card without a mirror row.
  const second = result.body.linked.next;
  await srv.send('POST', '/api/progress', { updates: [{ uid: second.uid, done: true, updatedAt: Date.now() }] });
  let current = await getCard(srv, card.id);
  assert.equal(current.todayCount, 2); assert.equal(current.totalCount, 2);
  assert.equal((await mark(srv, result.body, date)).status, 400);
  const undoId = randomUUID();
  result = await undo(srv, current, date, { requestId: undoId });
  assert.equal(result.body.linked.done, 1);
  assert.equal((await undo(srv, current, date, { requestId: undoId })).body.linked.done, 1);
  assert.equal((await undo(srv, current, date)).status, 400);
  // Duplicate linked cards still produce one completion in the shared summary.
  await srv.send('POST', '/api/daily-routines', { title: 'אותו מסלול', instruction: 'חזרה', minutes: 10, trackId: id });
  assert.equal((await srv.get('/api/daily-routines')).body.weekCount, 1);
}));

test('text plans sync in both directions, cap extra portions, undo consistently and never count text as media', () => fixture(async srv => {
  const { card, id, date } = await setup(srv, 'text');
  await srv.send('PATCH', `/api/text-plans/${id}/today`, { date, done: true });
  let current = await getCard(srv, card.id);
  assert.equal(current.linked.done, 2); assert.equal(current.todayCount, 2);
  assert.equal(current.linked.nextLabel, 'יחידות 3–4');
  assert.equal((await mark(srv, card, date)).status, 400);
  current = (await mark(srv, current, date)).body;
  assert.equal(current.linked.done, 4);
  current = (await mark(srv, current, date)).body;
  assert.equal(current.linked.done, 5); assert.equal(current.linked.finished, true); assert.equal(current.linked.target, null);
  const plans = (await srv.get('/api/daily-learning')).body.plans;
  assert.equal(plans.find(p => p.planId === id).completedUnits, 5);
  const map = (await srv.get('/api/knowledge')).body;
  assert.equal(map.nodes.find(n => n.id === card.nodeId).progress.done, 5);
  const day = map.history.find(d => d.date === date);
  assert.equal(day.lessons, 0); assert.equal(day.portions, 1); assert.equal(day.routines, 0);
  assert.equal((await srv.get('/api/daily-routines')).body.weekCount, 1);
  current = (await undo(srv, current, date)).body;
  assert.equal(current.totalCount, 0); assert.equal(current.todayCount, 0);
  assert.equal((await srv.get('/api/study/stats')).body.week.lessonsDone, 0);
}));

test('bindings follow map edits, survive deleting the map node, and detach safely when a track is deleted', () => fixture(async srv => {
  const { card, id, date } = await setup(srv);
  const plan = (await srv.send('POST', '/api/text-plans', { title: 'מסלול חלופי', totalUnits: 3 })).body;
  await srv.send('PATCH', `/api/knowledge/nodes/${card.nodeId}`, { trackId: null, textPlanId: plan.planId });
  let current = await getCard(srv, card.id);
  assert.equal(current.linked.kind, 'text'); assert.equal(current.textPlanId, plan.planId);
  assert.equal((await mark(srv, card, date)).status, 400, 'old binding cannot complete a new target');
  await srv.send('DELETE', `/api/knowledge/nodes/${card.nodeId}`);
  current = await getCard(srv, card.id);
  assert.equal(current.nodeId, null); assert.equal(current.textPlanId, plan.planId);
  assert.equal((await mark(srv, current, date)).body.linked.done, 1);
  await srv.send('DELETE', `/api/text-plans/${plan.planId}`);
  assert.equal((await getCard(srv, card.id)).linked, null);
  assert.equal((await srv.get('/api/tracks')).body.tracks.find(t => t.trackId === id).done, 0);
}));

test('archived tracks, invalid bindings and changed assignments cannot accidentally record learning', () => fixture(async srv => {
  const { card, id, date } = await setup(srv);
  assert.equal((await srv.send('PATCH', `/api/daily-routines/${card.id}`, { trackId: 123456 })).status, 400);
  const text = (await srv.send('POST', '/api/text-plans', { title: 'בדיקה', totalUnits: 2 })).body;
  assert.equal((await srv.send('PATCH', `/api/daily-routines/${card.id}`, { trackId: id, textPlanId: text.planId })).status, 400);
  await srv.send('DELETE', `/api/tracks/${id}`);
  const current = await getCard(srv, card.id);
  assert.equal(current.linked.active, false); assert.equal(current.eligible, false);
  assert.equal((await mark(srv, card, date)).status, 400);
  assert.equal((await srv.get('/api/knowledge')).body.nodes.find(n => n.id === card.nodeId).progress.done, 0);
}));

test('playlist order and deferred lessons are respected by the daily card', () => fixture(async srv => {
  const videos = (await srv.get('/api/videos')).body;
  const order = [videos[3], videos[1], videos[5]];
  const playlist = (await srv.send('POST', '/api/playlists', { title: 'סדר אישי', uids: order.map(v => v.uid) })).body;
  const track = (await srv.send('POST', '/api/tracks', { playlistId: playlist.playlistId, perWeek: 3 })).body;
  const initial = (await srv.get('/api/daily-routines')).body;
  const card = (await srv.send('PATCH', `/api/daily-routines/${initial.routines[0].id}`, { trackId: track.trackId })).body;
  assert.equal(card.linked.next.uid, order[0].uid);
  await srv.send('POST', '/api/schedule/skip', { date: initial.date, uid: order[0].uid, trackId: track.trackId });
  let current = await getCard(srv, card.id);
  assert.equal(current.linked.next.uid, order[1].uid);
  assert.equal((await mark(srv, card, initial.date)).status, 400);
  current = (await mark(srv, current, initial.date)).body;
  assert.equal(current.linked.next.uid, order[2].uid);
}));

test('clearing a historical completion rebuilds its original day, not only today', () => fixture(async srv => {
  const { card } = await setup(srv);
  const stamp = Date.now() - 86400000;
  const before = new Date(stamp);
  const date = `${before.getFullYear()}-${String(before.getMonth()+1).padStart(2,'0')}-${String(before.getDate()).padStart(2,'0')}`;
  await srv.send('POST', '/api/progress', { updates: [{ uid: card.linked.next.uid, done: true, updatedAt: stamp }] });
  let map = (await srv.get('/api/knowledge')).body;
  assert.equal(map.history.find(d => d.date === date).lessons, 1);
  assert.equal((await getCard(srv, card.id)).todayCount, 0);
  await srv.send('POST', '/api/progress/clear-all', { local: true });
  map = (await srv.get('/api/knowledge')).body;
  assert.equal(map.history.find(d => d.date === date).lessons, 0);
  assert.equal((await srv.get('/api/study/stats')).body.week.lessonsDone, 0);
}));


test('upgrade from v13 preserves free sessions, map links and canonical progress across restarts', async () => {
  const lib = makeLibrary(); let srv;
  try {
    srv = await startServer(lib.root);
    const { date, routines } = (await srv.get('/api/daily-routines')).body;
    const card = routines[0];
    await srv.send('POST', `/api/daily-routines/${card.id}/complete`, { date, requestId: randomUUID(), extra: false, nextPosition: 'נקודה שנשמרה קודם' });
    const source = (await srv.get('/api/tracks')).body.sources.find(s => s.kind === 'local');
    const track = (await srv.send('POST', '/api/tracks', { title: 'מסלול קודם לשדרוג', seriesId: source.seriesId, perWeek: 3 })).body;
    await srv.send('PATCH', `/api/knowledge/nodes/${card.nodeId}`, { trackId: track.trackId });
    await srv.send('POST', '/api/progress', { updates: [{ uid: track.nextUp[0].uid, done: true, updatedAt: Date.now() }] });
    await srv.stop(); srv = null;
    const db = new DatabaseSync(path.join(lib.root, 'data/torah.db'));
    db.exec(`DROP TRIGGER preserve_routine_link;
      DROP TABLE voice_timeline;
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
      DROP TABLE routine_action;
      ALTER TABLE daily_routine DROP COLUMN text_plan_id;
      ALTER TABLE daily_routine DROP COLUMN track_id;
      PRAGMA user_version=13;`);
    db.close();
    for (let i=0; i<2; i++) {
      srv = await startServer(lib.root);
      const current = await getCard(srv, card.id);
      assert.equal(current.trackId, track.trackId);
      assert.equal(current.linked.done, 1);
      assert.equal(current.pastSessions, 1);
      assert.equal(current.position, 'נקודה שנשמרה קודם');
      assert.equal((await srv.get('/api/daily-routines')).body.routines.length, 6);
      await srv.stop(); srv = null;
    }
  } finally { if(srv) await srv.stop(); lib.cleanup(); }
});
