// The browser-side progress store, exercised against a real server.
//
// There is no browser here and no need for one: the module deliberately touches
// only `fetch` and `localStorage`, both of which are stubbed below. What is being
// checked is the contract main.js depends on — that reads stay synchronous, that
// writes coalesce, and that nothing is lost when the server is unreachable.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeLibrary, startServer, REPO } from "./helpers.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let lib;
let srv;
let P;
const realFetch = globalThis.fetch;

const CATALOG_URL = "https://manitou.org.il/arcive/mp3/bereshit-1";

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
  // The module fetches relative URLs the way a page would.
  globalThis.fetch = (url, opts) => realFetch(String(url).startsWith("http") ? url : srv.base + url, opts);

  // A browser that has been using the app since before the database existed.
  store.set(
    "torah-progress-v1",
    JSON.stringify({
      [lib.lessons[0]]: { time: 640, duration: 3200, done: false, updatedAt: 111 },
      [lib.lessons[1]]: { time: 3200, duration: 3200, done: true, updatedAt: 222 },
      "deleted_long_ago.mp4": { time: 80, duration: 600, done: false, updatedAt: 333 },
    })
  );
  store.set("torah-marks-v1", JSON.stringify({ [CATALOG_URL]: { seconds: 2700, updatedAt: 444 } }));
  store.set("torah-visited-v1", JSON.stringify({ [CATALOG_URL]: true }));

  // Live copy moved to apps/web during the HeroUI migration (frozen duplicate
  // stays in apps/client until cutover).
  P = await import(path.join(REPO, "apps/web/src/lib/progress.js"));
});

after(async () => {
  globalThis.fetch = realFetch;
  await srv.stop();
  lib.cleanup();
});

describe("boot", () => {
  test("imports the old localStorage stores and reports what it moved", async () => {
    const boot = await P.initProgress();
    assert.equal(boot.offline, false);
    assert.equal(boot.imported.lessons, 3);
    assert.equal(boot.imported.marks, 1);
    assert.equal(boot.imported.missing, 1, "the lesson whose file is gone was not carried over");
  });

  test("hydrates into the exact shape main.js reads synchronously", () => {
    assert.equal(P.progress[lib.lessons[0]].time, 640);
    assert.equal(P.progress[lib.lessons[0]].duration, 3200);
    assert.equal(P.progress[lib.lessons[1]].done, true);
    assert.equal(P.marks[CATALOG_URL].seconds, 2700);
    assert.equal(P.visited[CATALOG_URL], true);
  });

  test("pct() still computes from that shape", () => {
    assert.equal(P.pct(lib.lessons[0]), 20);
    assert.equal(P.pct(lib.lessons[1]), 100);
    assert.equal(P.pct("something that was never watched"), 0);
  });

  test("a lesson whose file is gone is not offered as a library entry", () => {
    assert.equal(P.progress["deleted_long_ago.mp4"], undefined);
  });

  test("the browser copy is kept as a safety net, not deleted", () => {
    assert.equal(P.hasLegacyBackup(), true);
  });

  test("a second boot does not import again", async () => {
    const boot = await P.initProgress();
    assert.equal(boot.imported, null);
    assert.equal(P.progress[lib.lessons[0]].time, 640, "the second boot lost the data");
  });
});

describe("writing", () => {
  test("a write is readable immediately, before it reaches the server", () => {
    P.setProgress(lib.lessons[0], { time: 1500, duration: 3200, updatedAt: Date.now() });
    assert.equal(P.progress[lib.lessons[0]].time, 1500);
  });

  test("and lands on the server once flushed", async () => {
    await P.flushNow();
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[lib.lessons[0]].positionSec, 1500);
  });

  test("a burst of scrubbing collapses into a single queued patch", async () => {
    const target = lib.lessons[2];
    for (let i = 0; i < 40; i++) {
      P.setProgress(target, { time: i * 10, duration: 3000, updatedAt: Date.now() + i });
    }
    const queued = JSON.parse(localStorage.getItem("torah-pending-v1")).updates;
    assert.equal(queued.filter((u) => u.filename === target).length, 1);

    await P.flushNow();
    assert.equal(JSON.parse(localStorage.getItem("torah-pending-v1")).updates.length, 0);
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[target].positionSec, 390);
  });

  test("a minute-mark reaches the server as a manual catalog position", async () => {
    P.setMark(CATALOG_URL, 3300);
    await P.flushNow();
    const { body } = await srv.get("/api/progress");
    assert.equal(body.catalog[CATALOG_URL].positionSec, 3300);
    assert.equal(body.catalog[CATALOG_URL].source, "manual");
  });

  test("resetting a minute-mark removes the resume point in memory and on the server", async () => {
    P.clearMark(CATALOG_URL);
    assert.equal(P.marks[CATALOG_URL], undefined);
    await P.flushNow();
    const { body } = await srv.get("/api/progress");
    assert.equal(body.catalog[CATALOG_URL].positionSec, 0);
  });

  test("marking a catalog lesson watched, and unmarking it, both stick", async () => {
    const url = "https://manitou.org.il/arcive/mp3/shemot-1";
    P.markVisited(url);
    await P.flushNow();
    assert.equal((await srv.get("/api/progress")).body.catalog[url].done, true);

    P.unmarkVisited(url);
    await P.flushNow();
    assert.equal((await srv.get("/api/progress")).body.catalog[url].done, false);
  });
});

describe("rename", () => {
  test("the queue is drained and the in-memory key moves with the file", async () => {
    const original = lib.lessons[0];
    await P.flushNow();

    const renamed = await srv.send("POST", `/api/videos/${encodeURIComponent(original)}/rename`, {
      title: "שם חדש",
    });
    P.renameKey(original, renamed.body.id);

    assert.equal(P.progress[renamed.body.id]?.time, 1500);
    assert.equal(P.progress[original], undefined);
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[renamed.body.id].positionSec, 1500);

    await srv.send("POST", `/api/videos/${encodeURIComponent(renamed.body.id)}/rename`, {
      title: original.replace(/\.mp4$/, ""),
    });
    await P.refreshProgress();
    assert.equal(P.progress[original]?.time, 1500, "refreshProgress did not pull the lesson back");
  });
});

describe("when the server is unreachable", () => {
  test("the loss is noticed, the write is kept, and it is sent on reconnect", async () => {
    const target = lib.lessons[3];
    let wentOffline = false;
    P.onConnectionChange((up) => {
      if (!up) wentOffline = true;
    });

    const connected = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("network down"));

    P.setProgress(target, { time: 42, duration: 100, updatedAt: Date.now() });
    await P.flushNow();

    assert.equal(wentOffline, true, "going offline was not reported");
    assert.equal(P.progress[target].time, 42, "the view lost the write while offline");
    const queued = JSON.parse(localStorage.getItem("torah-pending-v1")).updates;
    assert.ok(queued.some((u) => u.filename === target), "the unsent write was dropped");

    globalThis.fetch = connected;
    await P.flushNow();
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[target].positionSec, 42);
  });

  test("booting with no server at all falls back to the local copy instead of showing nothing", async () => {
    const connected = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("network down"));
    const boot = await P.initProgress();
    assert.equal(boot.offline, true);
    assert.ok(Object.keys(P.progress).length > 0, "an offline boot showed an empty library");
    globalThis.fetch = connected;
    await P.initProgress();
  });
});

describe('cross-surface progress synchronization', () => {
  test('a position-only player tick cannot undo a completion made through another surface', async () => {
    const target = lib.lessons[6];
    P.setProgress(target, { time: 10, duration: 100, done: false, updatedAt: Date.now() });
    await P.flushNow();
    await srv.send('POST', '/api/progress', { updates: [{ filename: target, done: true, updatedAt: Date.now() + 1 }] });
    // The player's local object deliberately still contains done:false.
    P.setProgress(target, { time: 25, updatedAt: Date.now() + 2 });
    await P.flushNow();
    let stored = (await srv.get('/api/progress')).body.lessons[target];
    assert.equal(stored.done, true); assert.equal(stored.positionSec, 25);
    await P.refreshProgress();
    assert.equal(P.progress[target].done, true);
  });

  test('a queued edit that arrives during a refresh is retained in memory and later saved', async () => {
    const target = lib.lessons[7];
    await P.flushNow();
    const connected = globalThis.fetch;
    let release, entered;
    const started = new Promise(resolve => { entered = resolve; });
    globalThis.fetch = async (url, options) => {
      const response = await connected(url, options);
      if (url === '/api/progress' && !options?.method) {
        const body = await response.text();
        entered();
        await new Promise(resolve => { release = resolve; });
        return new Response(body, { status: 200 });
      }
      return response;
    };
    try {
      const refreshing = P.refreshProgress();
      await started;
      P.setProgress(target, { time: 33, updatedAt: Date.now() });
      release(); await refreshing;
      assert.equal(P.progress[target].time, 33);
    } finally { globalThis.fetch = connected; }
    await P.flushNow();
    assert.equal((await srv.get('/api/progress')).body.lessons[target].positionSec, 33);
  });
});

describe('maintenance preserves independent data and waits for the server', () => {
  test('clearing marks preserves catalog completion and pending local progress', async () => {
    P.markVisited(CATALOG_URL);
    P.setMark(CATALOG_URL, 123);
    P.setProgress(lib.lessons[8], { time: 45 });
    await P.clearAllMarks();
    const { body } = await srv.get('/api/progress');
    assert.equal(body.catalog[CATALOG_URL].done, true);
    assert.ok(body.catalog[CATALOG_URL].doneAt);
    assert.equal(body.catalog[CATALOG_URL].positionSec, 0);
    assert.equal(body.lessons[lib.lessons[8]].positionSec, 45);
    assert.equal(P.visited[CATALOG_URL], true);
    assert.equal(P.marks[CATALOG_URL], undefined);
  });

  test('clearing catalog completions preserves their resume points', async () => {
    P.setMark(CATALOG_URL, 456);
    await P.clearAllVisited();
    const { body } = await srv.get('/api/progress');
    assert.equal(body.catalog[CATALOG_URL].done, false);
    assert.equal(body.catalog[CATALOG_URL].doneAt, null);
    assert.equal(body.catalog[CATALOG_URL].positionSec, 456);
    assert.equal(P.marks[CATALOG_URL].seconds, 456);
  });

  test('a rejected clear retains the UI state and can be retried', async () => {
    const connected = globalThis.fetch;
    globalThis.fetch = (url, options) => url === '/api/progress/clear-all'
      ? Promise.resolve(new Response('{}', { status: 503 })) : connected(url, options);
    try {
      await assert.rejects(P.clearAllMarks());
      assert.equal(P.marks[CATALOG_URL].seconds, 456);
    } finally { globalThis.fetch = connected; }
    await P.clearAllMarks();
    assert.equal(P.marks[CATALOG_URL], undefined);
  });

  test('an in-flight save lands before clearing, without clearing catalog data', async () => {
    const connected = globalThis.fetch;
    let release, entered;
    const started = new Promise(resolve => { entered = resolve; });
    globalThis.fetch = async (url, options) => {
      if (url === '/api/progress' && options?.method === 'POST') {
        entered(); await new Promise(resolve => { release = resolve; });
      }
      return connected(url, options);
    };
    try {
      P.setProgress(lib.lessons[9], { time: 99 });
      P.setMark(CATALOG_URL, 777);
      const flushing = P.flushNow();
      await started;
      const clearing = P.clearAllProgress();
      release(); await flushing; await clearing;
      assert.deepEqual(P.progress, {});
      assert.equal(P.marks[CATALOG_URL].seconds, 777);
      const { body } = await srv.get('/api/progress');
      assert.deepEqual(body.lessons, {});
      assert.equal(body.catalog[CATALOG_URL].positionSec, 777);
    } finally { globalThis.fetch = connected; }
  });
});
