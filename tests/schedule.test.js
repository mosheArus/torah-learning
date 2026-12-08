// The לוז: the Hebrew calendar it runs on, the pace maths, the projection, the
// streak, and the .ics. These are the rules the user will trust without checking,
// so they are worth more scrutiny than a route shape.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { makeLibrary, startServer } from "./helpers.js";
import { deadlineHealth } from "../apps/server/src/tracks.js";
import { openDatabase, closeDatabase } from "../apps/server/src/db.js";
import { todayKey, addDays } from "../apps/server/src/hebcal.js";

let lib;
let srv;
let localSeriesId;

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
  // The server itself runs in a child process. Calendar helpers called directly
  // in the two pure deadline tests still need a local read-only connection for
  // the Israel/diaspora setting.
  openDatabase(lib.root);
  const { body } = await srv.get("/api/tracks");
  localSeriesId = body.sources.find((s) => s.kind === "local").seriesId;
});

after(async () => {
  closeDatabase();
  await srv.stop();
  lib.cleanup();
});

const day = async (date) => (await srv.get(`/api/schedule?from=${date}&to=${date}`)).body.days[0];

describe("the Hebrew calendar", () => {
  test("Shabbat is a rest day and an ordinary weekday is not", async () => {
    assert.equal((await day("2026-09-05")).isRestDay, true, "Saturday was not a rest day");
    assert.equal((await day("2026-09-03")).isRestDay, false, "Thursday was treated as a rest day");
  });

  test("Rosh Hashana and Yom Kippur are rest days, even midweek", async () => {
    const rh = await day("2026-09-12");
    assert.equal(rh.isRestDay, true);
    assert.match(rh.holiday, /ראש השנה/);

    const yk = await day("2026-09-21"); // a Monday
    assert.equal(yk.isRestDay, true, "Yom Kippur on a Monday was not a rest day");
    assert.match(yk.holiday, /יום כפור/);
  });

  test("Chol HaMoed and Chanukah are NOT rest days — learning then is normal", async () => {
    const cholHamoed = await day("2026-09-27");
    assert.equal(cholHamoed.isRestDay, false);
    // hebcal spells it defectively (סכות), so match the stem rather than a spelling.
    assert.match(cholHamoed.holiday, /ס[ו]?כות/);

    const chanukah = await day("2026-12-06");
    assert.equal(chanukah.isRestDay, false);
    assert.match(chanukah.holiday, /חנוכה/);
  });

  test("Hebrew dates and parsha names render as plain Hebrew", async () => {
    const d = await day("2026-08-31");
    assert.equal(d.hebrew, "י״ח אלול תשפ״ו");
    // A double parsha keeps its maqaf: stripping nikud must not eat U+05BE.
    assert.equal(d.parsha, "פרשת נצבים־וילך");
    assert.ok(!/[֑-ֽ]/.test(d.parsha), "nikud survived into the parsha name");
  });

  test("a holiday name carries no Hebrew year suffix", async () => {
    assert.equal((await day("2026-09-12")).holiday, "ראש השנה");
  });
});

describe("tracks", () => {
  test("deadline health uses the scheduler's real weekly distribution", () => {
    // Six ordinary study days fit before Friday, but a pace of five still only
    // schedules five lessons in that week. The old five-day approximation
    // incorrectly called this on pace even though its own projection was late.
    const health = deadlineHealth(
      { deadline: "2026-11-06", per_week: 5, weekdays: null },
      6,
      "2026-11-01"
    );
    assert.equal(health.studyDaysLeft, 6);
    assert.equal(health.neededPerWeek, 6);
    assert.equal(health.finishBy, "2026-11-08");
    assert.equal(health.onPace, false);
  });

  test("finishing on the deadline is on pace and keeps the exact boundary date", () => {
    const health = deadlineHealth(
      { deadline: "2026-09-20", per_week: 53, weekdays: null },
      21,
      "2026-09-18"
    );
    assert.equal(health.studyDaysLeft, 2);
    assert.equal(health.neededPerStudyDay, 11);
    assert.equal(health.neededPerWeek, 51);
    assert.equal(health.finishBy, "2026-09-20");
    assert.equal(health.onPace, true);
  });

  test("a track can be created and reports its remaining lessons", async () => {
    // A daily pace, so "today" is a study day whatever weekday the suite runs on.
    const res = await srv.send("POST", "/api/tracks", {
      title: "דף יומי",
      seriesId: localSeriesId,
      perWeek: 7,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.title, "דף יומי");
    assert.equal(res.body.perWeek, 7);
    assert.equal(res.body.remaining, res.body.total);
    assert.ok(res.body.nextUp.length > 0);
  });

  test("the deadline maths counts study days, not calendar days", async () => {
    // A full fortnight always includes Shabbat; a fixed September deadline
    // eventually leaves only weekdays (and then expires) as real time passes.
    const deadline = addDays(todayKey(), 14);
    const res = await srv.send("POST", "/api/tracks", {
      title: "עם יעד",
      seriesId: localSeriesId,
      perWeek: 1,
      deadline,
    });
    const health = res.body.health;
    assert.ok(health, "no deadline health was reported");
    // The exact count depends on the day the suite runs, so the assertion is the
    // invariant itself: study days must be strictly fewer than calendar days
    // (Shabbatot, and in Tishrei chagim, come out), yet still a plausible count.
    const calendarDays = 15;
    assert.ok(
      health.studyDaysLeft < calendarDays,
      `study days (${health.studyDaysLeft}) were not reduced below calendar days (${calendarDays})`
    );
    assert.ok(health.studyDaysLeft >= calendarDays * 0.5, "too many days were removed to be Shabbat/chag alone");
    // Ten lessons at one a week cannot land by the deadline.
    assert.ok(health.neededPerWeek >= 2);
    assert.equal(health.onPace, false);
    await srv.send("DELETE", `/api/tracks/${res.body.trackId}?purge=1`);
  });

  test("a pace that comfortably meets the deadline reports on-pace with a finish date", async () => {
    const res = await srv.send("POST", "/api/tracks", {
      title: "בקצב טוב",
      seriesId: localSeriesId,
      perWeek: 5,
      deadline: "2026-12-31",
    });
    assert.equal(res.body.health.onPace, true);
    assert.match(res.body.health.finishBy, /^\d{4}-\d{2}-\d{2}$/);
    await srv.send("DELETE", `/api/tracks/${res.body.trackId}?purge=1`);
  });

  test("a catch-up pace is not artificially capped", async () => {
    const res = await srv.send("POST", "/api/tracks", { seriesId: localSeriesId, perWeek: 999 });
    assert.equal(res.body.perWeek, 999, `per_week should not be clamped: ${res.body.perWeek}`);
    await srv.send("DELETE", `/api/tracks/${res.body.trackId}?purge=1`);
  });

  test("a catch-up pace lands more than one lesson from a track on the same day", async () => {
    // A second, independent local series (not the one "דף יומי" already runs
    // through above), so this track's allocation cannot collide with it.
    const sourcesRes = await srv.get("/api/tracks");
    const otherLocal = sourcesRes.body.sources.find((s) => s.kind === "local" && s.seriesId !== localSeriesId);
    const res = await srv.send("POST", "/api/tracks", {
      title: "קצב אינטנסיבי",
      seriesId: otherLocal.seriesId,
      perWeek: 14, // far beyond a week's study days — must double up somewhere
    });
    const { body } = await srv.get("/api/schedule");
    const perDay = body.days.map((d) => d.items.filter((i) => i.trackId === res.body.trackId).length);
    assert.ok(perDay.some((n) => n > 1), `expected a day with more than one lesson, got ${JSON.stringify(perDay)}`);
    await srv.send("DELETE", `/api/tracks/${res.body.trackId}?purge=1`);
  });

  test("deleting without purge archives, so the record of what was learned survives", async () => {
    const created = await srv.send("POST", "/api/tracks", { seriesId: localSeriesId, perWeek: 2 });
    await srv.send("DELETE", `/api/tracks/${created.body.trackId}`);
    const listed = (await srv.get("/api/tracks")).body.tracks;
    assert.ok(!listed.some((t) => t.trackId === created.body.trackId), "an archived track is still listed");
    await srv.send("DELETE", `/api/tracks/${created.body.trackId}?purge=1`);
  });
});

describe("the daily queue", () => {
  // The suite can land on a Shabbat or chag; the projection's first study day is
  // the date-robust stand-in for "today".
  const firstStudyDay = async () => {
    const { body } = await srv.get("/api/schedule");
    return body.days.find((d) => d.items.length > 0);
  };

  test("the next study day offers the first unlearned lesson of the series", async () => {
    const today = (await srv.get("/api/schedule/today")).body;
    if (today.isRestDay) {
      assert.equal(today.items.length, 0, "a rest day was given a lesson");
    }
    const day = await firstStudyDay();
    assert.ok(day, "no study day in the whole window offered a lesson");
    assert.match(day.items[0].title, /page 53/);
    assert.equal(day.items[0].origin, "auto");
  });

  test("the projection advances across days instead of repeating one lesson", async () => {
    // The default window starts at today's real date — a fixed past `from` would
    // count the missed day AND today toward the same next lesson.
    const { body } = await srv.get("/api/schedule");
    const scheduled = body.days.flatMap((d) => d.items.map((i) => i.title));
    assert.ok(scheduled.length >= 8, `expected a run of lessons, got ${scheduled.length}`);
    assert.equal(new Set(scheduled).size, scheduled.length, "the same lesson was scheduled on several days");
  });

  test("no lesson is ever placed on a Shabbat or a chag", async () => {
    const { body } = await srv.get("/api/schedule?from=2026-08-31&to=2026-10-31");
    for (const d of body.days) {
      if (d.isRestDay) assert.equal(d.items.length, 0, `${d.date} (${d.holiday || "שבת"}) was given a lesson`);
    }
  });

  test("a lesson can be pinned to a date and unpinned again", async () => {
    const uid = (await firstStudyDay()).items[0].uid;
    const pinned = await srv.send("POST", "/api/schedule/pin", { date: "2026-10-14", uid });
    assert.equal(pinned.status, 200);
    const entry = pinned.body.items.find((i) => i.uid === uid);
    assert.ok(entry?.pinned, "the lesson was not marked as pinned");

    const removed = await srv.send("DELETE", `/api/schedule/${entry.entryId}`);
    assert.equal(removed.status, 200);
    assert.ok(!removed.body.items.some((i) => i.uid === uid && i.pinned));
  });

  test("skipping pushes the lesson to the next study day, never onto a Shabbat", async () => {
    const uid = (await firstStudyDay()).items[0].uid;
    const res = await srv.send("POST", "/api/schedule/skip", { date: "2026-09-04", uid }); // a Friday
    assert.equal(res.status, 200);
    const moved = await day(res.body.movedTo);
    assert.equal(moved.isRestDay, false, `pushed onto a rest day: ${res.body.movedTo}`);
    assert.ok(res.body.movedTo > "2026-09-04");
  });

  test("pinning to a nonexistent lesson is refused", async () => {
    const res = await srv.send("POST", "/api/schedule/pin", { date: "2026-10-14", uid: "loc:nope" });
    assert.equal(res.status, 400);
  });
});

describe("study time and the streak", () => {
  test("a session is recorded and a repeat of the same chunk is ignored", async () => {
    const payload = { chunkId: "test-chunk-1", startedAt: Date.now(), seconds: 950 };
    const first = await srv.send("POST", "/api/study/session", payload);
    assert.equal(first.body.recorded, true);
    const seconds = first.body.stats.today.seconds;

    const again = await srv.send("POST", "/api/study/session", payload);
    assert.equal(again.body.recorded, false, "a duplicate chunk was counted twice");
    assert.equal(again.body.stats.today.seconds, seconds);
  });

  test("crossing the threshold starts the streak", async () => {
    const { body } = await srv.get("/api/study/stats");
    assert.ok(body.today.seconds >= body.thresholdSeconds);
    assert.equal(body.streak, 1);
  });

  test("an implausibly long chunk is capped rather than trusted", async () => {
    const before = (await srv.get("/api/study/stats")).body.today.seconds;
    await srv.send("POST", "/api/study/session", {
      chunkId: "test-chunk-huge",
      startedAt: Date.now(),
      seconds: 60 * 60 * 9, // a laptop that slept
    });
    const after = (await srv.get("/api/study/stats")).body.today.seconds;
    assert.ok(after - before <= 3600, `a 9-hour chunk was accepted whole: +${after - before}s`);
  });

  test("a zero or negative session is rejected", async () => {
    for (const seconds of [0, -50]) {
      const res = await srv.send("POST", "/api/study/session", { chunkId: `bad-${seconds}`, seconds });
      assert.equal(res.body.recorded, false);
    }
  });

  test("the day rollup can always be rebuilt from the raw sessions", async () => {
    const before = (await srv.get("/api/study/stats")).body.today.seconds;
    await srv.send("POST", "/api/study/rebuild");
    const after = (await srv.get("/api/study/stats")).body.today.seconds;
    assert.equal(after, before, "rebuilding produced a different total");
  });

  test("the 30-day history is complete and marks rest days", async () => {
    const { body } = await srv.get("/api/study/stats");
    assert.equal(body.history.length, 30);
    assert.ok(body.history.some((d) => d.isRestDay), "no rest day in a 30-day window");
    assert.ok(body.history.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date)));
  });
});

describe("settings", () => {
  test("onboarding is unset on a fresh install and sticks once done", async () => {
    assert.equal((await srv.get("/api/settings")).body.onboarded, false);
    await srv.send("POST", "/api/settings", { onboarded: true, streakThresholdSeconds: 1200 });
    const after = (await srv.get("/api/settings")).body;
    assert.equal(after.onboarded, true);
    assert.equal(after.streakThresholdSeconds, 1200);
  });

  test("an absurd threshold is clamped", async () => {
    await srv.send("POST", "/api/settings", { streakThresholdSeconds: 999999 });
    assert.ok((await srv.get("/api/settings")).body.streakThresholdSeconds <= 6 * 3600);
    await srv.send("POST", "/api/settings", { streakThresholdSeconds: 900 });
  });
});

describe("the .ics export", () => {
  // Export a future window: historical days no longer receive invented plans.
  const exportUrl = () => `${srv.base}/api/schedule/export.ics?from=${todayKey()}&to=${addDays(todayKey(), 40)}`;
  test("is served as a calendar download", async () => {
    const res = await fetch(exportUrl());
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/calendar/);
    assert.match(res.headers.get("content-disposition"), /luz\.ics/);
  });

  test("no line exceeds 75 octets — the rule Hebrew titles actually break", async () => {
    // A Hebrew character is two bytes in UTF-8, so a 40-character SUMMARY is
    // already over the limit. Folding by characters instead of bytes produces a
    // file Google Calendar rejects outright.
    const body = await fetch(exportUrl()).then((r) =>
      r.arrayBuffer()
    );
    const bytes = Buffer.from(body);
    for (const line of bytes.toString("utf-8").split("\r\n")) {
      assert.ok(
        Buffer.byteLength(line, "utf8") <= 75,
        `line is ${Buffer.byteLength(line, "utf8")} octets: ${line.slice(0, 40)}…`
      );
    }
  });

  test("uses CRLF throughout, and folds without splitting a Hebrew character", async () => {
    const text = await fetch(exportUrl()).then((r) =>
      r.text()
    );
    assert.ok(!text.replace(/\r\n/g, "").includes("\n"), "a bare LF is present");
    assert.ok(!text.includes("�"), "folding split a multi-byte character");
    assert.match(text, /^BEGIN:VCALENDAR/);
    assert.match(text, /END:VCALENDAR\r\n$/);
  });

  test("event UIDs are stable, so re-importing updates instead of duplicating", async () => {
    const get = () =>
      fetch(exportUrl()).then((r) => r.text());
    const uids = (text) => text.split("\r\n").filter((l) => l.startsWith("UID:")).sort();
    const first = uids(await get());
    assert.ok(first.length > 0, "the export contained no events");
    assert.deepEqual(uids(await get()), first);
    assert.equal(new Set(first).size, first.length, "duplicate UIDs in one file");
  });

  test("all-day events use an exclusive end date", async () => {
    const text = await fetch(exportUrl()).then((r) =>
      r.text()
    );
    const asDate = (yyyymmdd) =>
      new Date(Number(yyyymmdd.slice(0, 4)), Number(yyyymmdd.slice(4, 6)) - 1, Number(yyyymmdd.slice(6, 8)));
    const start = asDate(text.match(/DTSTART;VALUE=DATE:(\d{8})/)[1]);
    const end = asDate(text.match(/DTEND;VALUE=DATE:(\d{8})/)[1]);
    assert.equal((end - start) / 86400000, 1, "DTEND is not the day after DTSTART");
  });
});
