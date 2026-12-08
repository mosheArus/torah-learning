import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLibrary, startServer } from './helpers.js';

test('past days contain real completions and pins; future pins are reserved even outside the displayed range', async () => {
  const lib = makeLibrary();
  const srv = await startServer(lib.root);
  try {
    const { sources } = (await srv.get('/api/tracks')).body;
    await srv.send('POST', '/api/tracks', { seriesId: sources.find(s => s.kind === 'local').seriesId, perWeek: 14 });
    const { days } = (await srv.get('/api/schedule')).body;
    const first = days.find(d => !d.isRestDay && d.items.length);
    const target = first.items[0];
    const { body: emptyHistory } = await srv.get('/api/schedule?from=2020-01-01&to=2020-01-04');
    assert.ok(emptyHistory.days.every(d => d.items.length === 0));
    const stamp = new Date(2020, 0, 2, 12).getTime();
    await srv.send('POST', '/api/progress', { updates: [{ uid: target.uid, done: true, updatedAt: stamp }] });
    const historical = (await srv.get('/api/schedule?from=2020-01-02&to=2020-01-02')).body.days[0];
    assert.equal(historical.items.length, 1);
    assert.equal(historical.items[0].uid, target.uid);
    assert.equal(historical.items[0].origin, 'completed');
    assert.equal(historical.items[0].done, true);
    await srv.send('POST', '/api/progress', { updates: [{ uid: target.uid, done: false, updatedAt: Date.now() }] });
    assert.equal((await srv.get('/api/schedule?from=2020-01-02&to=2020-01-02')).body.days[0].items.length, 0);
    const future = `${Number(first.date.slice(0, 4)) + 1}-12-01`;
    await srv.send('POST', '/api/schedule/pin', { date: future, uid: target.uid });
    const single = (await srv.get(`/api/schedule?from=${first.date}&to=${first.date}`)).body.days[0];
    assert.ok(!single.items.some(i => i.uid === target.uid));
    assert.ok(!(await srv.get('/api/schedule/today')).body.items.some(i => i.uid === target.uid));
    assert.ok((await srv.get(`/api/schedule?from=${future}&to=${future}`)).body.days[0].items.some(i => i.uid === target.uid && i.pinned));
  } finally { await srv.stop(); lib.cleanup(); }
});
