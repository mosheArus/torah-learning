// Daily text learning: the canonical Daf Yomi card and user-defined book plans.

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

describe("Daf Yomi", () => {
  test("returns today's canonical daf with a Sefaria link", async () => {
    const { status, body } = await srv.get("/api/daily-learning");
    assert.equal(status, 200);
    assert.match(body.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(body.dafYomi.title, "דף יומי");
    assert.match(body.dafYomi.assignment, /דף/);
    assert.match(body.dafYomi.url, /^https:\/\/www\.sefaria\.org\//);
    assert.equal(body.dafYomi.done, false);
    assert.equal(body.source.id, "hebcal");
    assert.equal(body.dafYomi.source, "hebcal");
  });

  test("a fixed civil date has one reproducible Hebrew date and Daf Yomi answer", async () => {
    const learning = (await srv.get("/api/daily-learning?date=2026-09-15")).body;
    const calendar = (await srv.get("/api/schedule?from=2026-09-15&to=2026-09-15")).body.days[0];

    assert.equal(calendar.hebrew, "ד׳ תשרי תשפ״ז");
    assert.equal(learning.date, calendar.date);
    assert.equal(learning.dafYomi.assignment, "חולין דף קל״ח");
    assert.equal(learning.dafYomi.source, "hebcal");
  });

  test("the daily checkmark is reversible and contributes one weekly completion", async () => {
    const initial = (await srv.get("/api/daily-learning")).body;
    const before = (await srv.get("/api/study/stats")).body.week.lessonsDone;

    const marked = await srv.send("PATCH", "/api/daily-learning/daf-yomi", {
      date: initial.date,
      done: true,
    });
    assert.equal(marked.status, 200);
    assert.equal(marked.body.done, true);
    assert.equal((await srv.get("/api/study/stats")).body.week.lessonsDone, before + 1);

    const unmarked = await srv.send("PATCH", "/api/daily-learning/daf-yomi", {
      date: initial.date,
      done: false,
    });
    assert.equal(unmarked.body.done, false);
    assert.equal((await srv.get("/api/study/stats")).body.week.lessonsDone, before);
  });
});

describe("location-aware Jewish day", () => {
  test("returns the sunset-aware date and zmanim for Jerusalem", async () => {
    const { status, body } = await srv.get(
      "/api/calendar/today?lat=31.778&lon=35.235&tzid=Asia%2FJerusalem&at=2026-09-15T09%3A00%3A00Z"
    );
    assert.equal(status, 200);
    assert.equal(body.source.id, "hebcal");
    assert.equal(body.hebrewDate, "ד׳ תשרי תשפ״ז");
    assert.equal(body.afterSunset, false);

    const times = Object.fromEntries(body.zmanim.map((zman) => [zman.key, zman.time]));
    assert.equal(times.sunrise, "06:22");
    assert.equal(times.shemaGra, "09:28");
    assert.equal(times.sunset, "18:45");
    assert.equal(times.tzeit, "19:21");
  });

  test("the Hebrew date advances after the local sunset", async () => {
    const { body } = await srv.get(
      "/api/calendar/today?lat=31.778&lon=35.235&tzid=Asia%2FJerusalem&at=2026-09-15T17%3A30%3A00Z"
    );
    assert.equal(body.afterSunset, true);
    assert.equal(body.hebrewDate, "ה׳ תשרי תשפ״ז");
  });

  test("changing coordinates and timezone changes the solar times", async () => {
    const jerusalem = (await srv.get(
      "/api/calendar/today?lat=31.778&lon=35.235&tzid=Asia%2FJerusalem&at=2026-09-15T09%3A00%3A00Z"
    )).body;
    const london = (await srv.get(
      "/api/calendar/today?lat=51.507&lon=-0.128&tzid=Europe%2FLondon&at=2026-09-15T09%3A00%3A00Z"
    )).body;

    assert.notEqual(
      london.zmanim.find((zman) => zman.key === "sunset").time,
      jerusalem.zmanim.find((zman) => zman.key === "sunset").time
    );
    assert.equal(london.location.israel, false);
  });
});

describe("custom book plans", () => {
  test("creates an exact daily range and projects a finish date", async () => {
    const created = await srv.send("POST", "/api/text-plans", {
      title: "משנה ברכות",
      unitSingular: "משנה",
      unitPlural: "משניות",
      firstUnit: 1,
      totalUnits: 10,
      completedUnits: 2,
      unitsPerDay: 3,
      cadence: "daily",
    });
    assert.equal(created.status, 200);
    assert.equal(created.body.title, "משנה ברכות");
    assert.deepEqual(created.body.assignment, { from: 3, to: 5, count: 3 });
    assert.equal(created.body.percent, 20);
    assert.match(created.body.finishBy, /^\d{4}-\d{2}-\d{2}$/);

    const listed = (await srv.get("/api/daily-learning")).body.plans;
    assert.ok(listed.some((plan) => plan.planId === created.body.planId));
  });

  test("completing today's portion advances progress once and can be undone", async () => {
    const payload = (await srv.get("/api/daily-learning")).body;
    const plan = payload.plans.find((item) => item.title === "משנה ברכות");

    const marked = await srv.send("PATCH", `/api/text-plans/${plan.planId}/today`, {
      date: payload.date,
      done: true,
    });
    assert.equal(marked.status, 200);
    assert.equal(marked.body.completedUnits, 5);
    assert.equal(marked.body.todayDone, true);
    assert.deepEqual(marked.body.assignment, { from: 3, to: 5, count: 3 });

    const repeated = await srv.send("PATCH", `/api/text-plans/${plan.planId}/today`, {
      date: payload.date,
      done: true,
    });
    assert.equal(repeated.body.completedUnits, 5, "a repeated checkmark advanced twice");

    const undone = await srv.send("PATCH", `/api/text-plans/${plan.planId}/today`, {
      date: payload.date,
      done: false,
    });
    assert.equal(undone.body.completedUnits, 2);
    assert.equal(undone.body.todayDone, false);
    assert.deepEqual(undone.body.assignment, { from: 3, to: 5, count: 3 });
  });

  test("the plan can be edited and deleted", async () => {
    const plan = (await srv.get("/api/daily-learning")).body.plans[0];
    const edited = await srv.send("PATCH", `/api/text-plans/${plan.planId}`, {
      unitsPerDay: 4,
      totalUnits: 12,
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.unitsPerDay, 4);
    assert.equal(edited.body.totalUnits, 12);

    const removed = await srv.send("DELETE", `/api/text-plans/${plan.planId}`);
    assert.equal(removed.status, 200);
    assert.equal(removed.body.deleted, 1);
    assert.equal((await srv.get("/api/daily-learning")).body.plans.length, 0);
  });

  test("rejects a plan without a usable length", async () => {
    const invalid = await srv.send("POST", "/api/text-plans", {
      title: "ספר בלי סוף",
      totalUnits: 0,
    });
    assert.equal(invalid.status, 400);
    assert.match(invalid.body.error, /לפחות 1/);
  });
});
