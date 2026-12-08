// The watch clock decides how much study time a lesson is credited, which is the
// number the whole streak rests on. A streak kept by a laptop that slept, or by
// dragging the scrub bar, is worse than no streak at all — so the rule that
// prevents it gets tested directly.
//
// The rule is one line: credit = min(wall time elapsed, media time played / rate).

import { test, before, after, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { REPO } from "./helpers.js";

// A stand-in for <video>: the clock only ever reads currentTime, playbackRate and
// paused, and subscribes to events. None of that needs a media pipeline.
function fakeMedia() {
  const listeners = new Map();
  return {
    currentTime: 0,
    playbackRate: 1,
    paused: true,
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    emit(name) {
      for (const fn of listeners.get(name) || []) fn();
    },
  };
}

// A clock the test drives by hand. Real sleeps would make these assertions
// approximate and the suite slow; the rule being tested is exact arithmetic.
function fakeTime() {
  let ms = 0;
  return { now: () => ms, advance: (seconds) => (ms += seconds * 1000) };
}

let plan;
let sent;

// The clock takes its page-level event targets as parameters, so no global
// `window` or `document` has to be faked — which matters, because assigning them
// on globalThis makes Node's own tooling think it is running in a browser.
const noTarget = { addEventListener() {}, visibilityState: "visible" };

before(async () => {
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes("/api/study/session")) sent.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({}) };
  };
  // The clock's live copy moved to the React client (apps/web) during the
  // HeroUI migration; plan.js keeps a frozen duplicate until cutover. The new
  // module needs no configure() — the logged-callback is an injected option.
  plan = await import(path.join(REPO, "apps/web/src/lib/studyclock.js"));
});

beforeEach(() => {
  sent = [];
});

// Runs the clock through a scenario and returns the seconds it decided to credit.
async function credited(scenario) {
  const media = fakeMedia();
  const time = fakeTime();
  const clock = plan.createStudyClock({
    media, getUid: () => "loc:test", doc: noTarget, win: noTarget, now: time.now,
  });
  await scenario(media, time);
  await clock.flush({ final: true });
  clock.dispose();
  return sent.reduce((n, chunk) => n + chunk.seconds, 0);
}

describe("the watch clock credits time honestly", () => {
  test("normal playback credits the time that passed", async () => {
    const seconds = await credited(async (media, time) => {
      media.paused = false;
      media.emit("play");
      time.advance(300);
      media.currentTime = 300; // media kept up with the wall clock
      media.emit("timeupdate");
    });
    assert.equal(Math.round(seconds), 300);
  });

  test("a stall credits nothing, however long the wall clock ran", async () => {
    // Buffering, or a machine that slept mid-lesson: time passed, but no learning
    // happened. Crediting wall time alone is exactly what this guards against.
    const seconds = await credited(async (media, time) => {
      media.paused = false;
      media.emit("play");
      time.advance(4 * 60 * 60); // four hours asleep
      media.emit("timeupdate"); // currentTime never moved
    });
    assert.equal(seconds, 0, `a stall was credited ${seconds}s`);
  });

  test("seeking across an hour credits only the time actually watched", async () => {
    const seconds = await credited(async (media, time) => {
      media.paused = false;
      media.emit("play");
      time.advance(60);
      media.currentTime = 60;
      media.emit("timeupdate");

      media.emit("seeking");
      media.currentTime = 3600; // dragged the scrub bar to the end
      media.emit("seeked");
      time.advance(5);
      media.currentTime = 3605;
      media.emit("timeupdate");
    });
    assert.equal(Math.round(seconds), 65, `a seek leaked into the credit: ${seconds}s`);
  });

  test("playing at double speed credits the time in the chair, not the media time", async () => {
    // Someone listening at 2× really did spend those minutes; they just heard
    // more of the shiur. Media time alone would credit them double.
    const seconds = await credited(async (media, time) => {
      media.paused = false;
      media.playbackRate = 2;
      media.emit("play");
      time.advance(300);
      media.currentTime = 600; // twice the wall time, at 2×
      media.emit("timeupdate");
    });
    assert.equal(Math.round(seconds), 300, `2× playback was mis-credited: ${seconds}s`);
  });

  test("a single chunk is capped, so a stuck clock cannot invent hours", async () => {
    const seconds = await credited(async (media, time) => {
      media.paused = false;
      media.emit("play");
      time.advance(10 * 60 * 60);
      media.currentTime = 10 * 60 * 60; // media agrees, but this is not plausible
      media.emit("timeupdate");
    });
    assert.ok(seconds <= 15 * 60, `an implausible chunk was sent whole: ${seconds}s`);
  });

  test("pausing banks the time and the clock stops running", async () => {
    const media = fakeMedia();
    const time = fakeTime();
    const clock = plan.createStudyClock({
      media, getUid: () => "loc:test", doc: noTarget, win: noTarget, now: time.now,
    });
    media.paused = false;
    media.emit("play");
    time.advance(120);
    media.currentTime = 120;
    media.emit("timeupdate");
    media.paused = true;
    media.emit("pause");
    await new Promise((r) => setImmediate(r));

    const banked = sent.reduce((n, c) => n + c.seconds, 0);
    assert.equal(Math.round(banked), 120, "pausing did not bank the time");

    time.advance(600); // paused: the clock must not keep running
    media.emit("timeupdate");
    await clock.flush();
    assert.equal(Math.round(sent.reduce((n, c) => n + c.seconds, 0)), 120, "time accrued while paused");
    clock.dispose();
  });

  test("every chunk carries a distinct id, so a retry cannot double-count", async () => {
    await credited(async (media, time) => {
      media.paused = false;
      media.emit("play");
      time.advance(120);
      media.currentTime = 120;
      media.emit("timeupdate");
      media.emit("pause");
      await new Promise((r) => setImmediate(r));
      media.emit("play");
      time.advance(120);
      media.currentTime = 240;
      media.emit("timeupdate");
    });
    const ids = sent.map((c) => c.chunkId);
    assert.ok(ids.length >= 2, "expected more than one chunk");
    assert.equal(new Set(ids).size, ids.length, "a chunk id was reused");
    assert.ok(ids.every(Boolean), "a chunk went out with no id");
  });

  test("switching lessons banks the old one's time before the uid changes", async () => {
    const media = fakeMedia();
    const time = fakeTime();
    const clock = plan.createStudyClock({
      media, getUid: () => "loc:first", doc: noTarget, win: noTarget, now: time.now,
    });
    media.paused = false;
    media.emit("play");
    time.advance(90);
    media.currentTime = 90;
    media.emit("timeupdate");

    await clock.switchTo("loc:second");
    assert.ok(sent.length > 0, "switching lessons lost the time");
    assert.equal(sent[0].uid, "loc:first", `time was credited to ${sent[0].uid}`);
    assert.equal(Math.round(sent[0].seconds), 90);
    clock.dispose();
  });
});
