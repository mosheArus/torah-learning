// Every route answers, against a throwaway library. Downloads and transcriptions
// are checked only up to the point where they would spawn yt-dlp or python — the
// wiring is ours, the tools are not.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, rmSync } from "node:fs";
import path from "node:path";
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

describe("listing", () => {
  test("GET /api/videos returns the library, every lesson carrying a uid", async () => {
    const { status, body } = await srv.get("/api/videos");
    assert.equal(status, 200);
    assert.equal(body.length, lib.lessons.length);
    for (const v of body) {
      assert.ok(v.uid?.startsWith("loc:"), `${v.id} has no uid`);
      assert.ok(v.id && v.title && v.series, `${v.id} is missing basic fields`);
      assert.ok(["video", "audio"].includes(v.kind));
    }
  });

  test("GET /api/catalog parses sections, series and lessons", async () => {
    const { status, body } = await srv.get("/api/catalog");
    assert.equal(status, 200);
    assert.equal(body.length, 2);
    assert.deepEqual(body.map((s) => s.title), ["שיעורי אודיו", "פרשיות השבוע"]);
    assert.equal(body[0].series.length, 2);
    const first = body[0].series[0].lessons[0];
    // The "| media:" suffix must not leak into the page url, and vice versa.
    assert.equal(first.url, "https://manitou.org.il/arcive/mp3/bereshit-1");
    assert.equal(first.media, "https://manitou.org.il/files/bereshit-1.mp3");
    assert.ok(first.uid?.startsWith("cat:"), "catalog lesson should carry its uid");
    // A line without media stays a plain external lesson.
    const second = body[0].series[0].lessons[1];
    assert.equal(second.media, null);
  });

  test("GET /api/trash is empty on a fresh library", async () => {
    const { status, body } = await srv.get("/api/trash");
    assert.equal(status, 200);
    assert.deepEqual(body, []);
  });

  test("GET /api/transcribe reports an empty queue", async () => {
    const { status, body } = await srv.get("/api/transcribe");
    assert.equal(status, 200);
    assert.deepEqual(body, { jobs: [] });
  });
});

describe("media serving", () => {
  test("a lesson streams, and honours a Range request so seeking works", async () => {
    const url = `${srv.base}/videos/${encodeURIComponent(lib.lessons[0])}`;
    assert.equal((await fetch(url)).status, 200);
    const ranged = await fetch(url, { headers: { Range: "bytes=0-9" } });
    assert.equal(ranged.status, 206);
    assert.equal((await ranged.text()).length, 10);
  });

  test("a lesson with a Hebrew filename serves correctly", async () => {
    const hebrew = lib.lessons.find((n) => /[֐-׿]/.test(n));
    const res = await fetch(`${srv.base}/videos/${encodeURIComponent(hebrew)}`);
    assert.equal(res.status, 200);
  });
});

describe("progress", () => {
  test("a fresh database reports nothing migrated and nothing stored", async () => {
    const { status, body } = await srv.get("/api/progress");
    assert.equal(status, 200);
    assert.equal(body.migrated, false);
    assert.deepEqual(body.lessons, {});
    assert.deepEqual(body.catalog, {});
  });

  test("an update addressed by filename round-trips", async () => {
    const file = lib.lessons[0];
    const posted = await srv.send("POST", "/api/progress", {
      updates: [{ filename: file, positionSec: 120, durationSec: 3600, updatedAt: 1000 }],
    });
    assert.equal(posted.body.applied, 1);

    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[file].positionSec, 120);
    assert.equal(body.lessons[file].done, false);
  });

  test("an update addressed by catalog URL round-trips", async () => {
    const url = "https://manitou.org.il/arcive/mp3/bereshit-1";
    await srv.send("POST", "/api/progress", {
      updates: [{ url, positionSec: 900, source: "manual", updatedAt: 1000 }],
    });
    const { body } = await srv.get("/api/progress");
    assert.equal(body.catalog[url].positionSec, 900);
    assert.equal(body.catalog[url].source, "manual");
  });

  test("a partial patch leaves the fields it did not mention alone", async () => {
    const file = lib.lessons[0];
    await srv.send("POST", "/api/progress", { updates: [{ filename: file, done: true, updatedAt: 2000 }] });
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[file].done, true);
    assert.equal(body.lessons[file].positionSec, 120, "position was clobbered by a patch that did not set it");
    assert.ok(body.lessons[file].doneAt, "doneAt was not stamped");
  });

  test("an out-of-order write from a stale queue is ignored", async () => {
    const file = lib.lessons[0];
    await srv.send("POST", "/api/progress", { updates: [{ filename: file, positionSec: 5, updatedAt: 1 }] });
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[file].positionSec, 120);
  });

  test("a write under an unknown filename creates nothing", async () => {
    const before = (await srv.get("/api/progress")).body;
    const res = await srv.send("POST", "/api/progress", {
      updates: [{ filename: "no_such_lesson.mp4", positionSec: 10, updatedAt: 9999 }],
    });
    assert.equal(res.body.applied, 0);
    const after = (await srv.get("/api/progress")).body;
    assert.equal(Object.keys(after.lessons).length, Object.keys(before.lessons).length);
  });

  test("clearing removes the row rather than zeroing it", async () => {
    const file = lib.lessons[1];
    await srv.send("POST", "/api/progress", { updates: [{ filename: file, positionSec: 50, updatedAt: 3000 }] });
    await srv.send("POST", "/api/progress", { clear: [{ filename: file }] });
    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[file], undefined);
  });

  test("an empty body is accepted, not a 400", async () => {
    const res = await srv.send("POST", "/api/progress", {});
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { applied: 0, cleared: 0 });
  });
});

describe("identity survives the operations that rename a file", () => {
  test("progress follows a lesson through a rename", async () => {
    const original = lib.lessons[2];
    await srv.send("POST", "/api/progress", {
      updates: [{ filename: original, positionSec: 777, durationSec: 1000, updatedAt: 4000 }],
    });

    const renamed = await srv.send("POST", `/api/videos/${encodeURIComponent(original)}/rename`, {
      title: "שם אחר לגמרי",
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.id, "שם אחר לגמרי.mp4");

    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[original], undefined, "progress stayed on the old name");
    assert.equal(body.lessons["שם אחר לגמרי.mp4"].positionSec, 777);

    // put it back so later tests see the library they expect
    await srv.send("POST", `/api/videos/${encodeURIComponent("שם אחר לגמרי.mp4")}/rename`, {
      title: original.replace(/\.mp4$/, ""),
    });
    const restored = (await srv.get("/api/progress")).body;
    assert.equal(restored.lessons[original].positionSec, 777);
  });

  test("progress survives a trip through the recycle bin", async () => {
    const file = lib.lessons[2];
    const deleted = await srv.send("DELETE", `/api/videos/${encodeURIComponent(file)}`);
    assert.equal(deleted.status, 200);
    assert.ok(deleted.body.uid?.startsWith("loc:"), "the uid was not written into the trash manifest");

    assert.equal((await srv.get("/api/videos")).body.length, lib.lessons.length - 1);

    const entry = (await srv.get("/api/trash")).body[0];
    assert.ok(entry?.entryId);

    const restored = await srv.send("POST", `/api/trash/${entry.entryId}/restore`);
    assert.equal(restored.status, 200);
    assert.equal(restored.body.uid, deleted.body.uid, "the lesson came back as a different lesson");

    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[file].positionSec, 777, "progress was lost in the bin");
    assert.equal((await srv.get("/api/videos")).body.length, lib.lessons.length);
  });

  test("a rename is recorded exactly, not inferred from file size", async () => {
    // The scan can also recover a renamed lesson by matching its byte size, which
    // masks a broken rename path — until two lessons happen to be the same size,
    // where the match is ambiguous and adoption correctly refuses to guess. So the
    // rename route has to tell the registry itself, and this is what proves it.
    const twins = ["תאומים א.mp4", "תאומים ב.mp4"];
    for (const name of twins) writeFileSync(path.join(lib.videos, name), "z".repeat(7777));

    const listed = (await srv.get("/api/videos")).body;
    const before = listed.find((v) => v.id === twins[0]);
    assert.ok(before?.uid, "the new lesson was not registered");

    await srv.send("POST", "/api/progress", {
      updates: [{ filename: twins[0], positionSec: 321, updatedAt: 5000 }],
    });

    const renamed = await srv.send("POST", `/api/videos/${encodeURIComponent(twins[0])}/rename`, {
      title: "תאומים א אחרי שינוי",
    });
    assert.equal(renamed.body.uid, before.uid, "the lesson was given a new identity by the rename");

    const { body } = await srv.get("/api/progress");
    assert.equal(body.lessons[renamed.body.id]?.positionSec, 321, "progress did not follow the rename");

    for (const name of [renamed.body.id, twins[1]]) rmSync(path.join(lib.videos, name), { force: true });
  });

  test("renaming to an empty title is refused", async () => {
    const res = await srv.send("POST", `/api/videos/${encodeURIComponent(lib.lessons[0])}/rename`, { title: "  " });
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  });

  test("a path-traversal id is refused rather than reaching the filesystem", async () => {
    for (const bad of ["..%2F..%2Fetc%2Fpasswd", "%2Fetc%2Fpasswd", "....%2F%2Fsecret.mp4"]) {
      const res = await srv.send("DELETE", `/api/videos/${bad}`);
      assert.equal(res.status, 404, `${bad} was not rejected`);
    }
  });
});

describe("the one-time import from localStorage", () => {
  test("imports all three old stores and is safe to repeat", async () => {
    const file = lib.lessons[3];
    const url = "https://manitou.org.il/arcive/mp3/shemot-1";
    const gone = "https://manitou.org.il/arcive/mp3/no-longer-listed";

    const first = await srv.send("POST", "/api/progress/import", {
      progress: { [file]: { time: 300, duration: 1800, updatedAt: 10 } },
      marks: { [url]: { seconds: 600, updatedAt: 20 } },
      visited: { [gone]: true },
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.imported.lessons, 1);
    assert.equal(first.body.imported.marks, 1);

    const after = (await srv.get("/api/progress")).body;
    assert.equal(after.migrated, true);
    assert.equal(after.lessons[file].positionSec, 300);
    assert.equal(after.catalog[url].positionSec, 600);
    assert.equal(after.catalog[gone].done, true, "a mark whose link left the catalog was dropped");

    // Re-importing must merge, never clobber: a second browser adds its history.
    await srv.send("POST", "/api/progress/import", {
      progress: { [file]: { time: 10, duration: 1800, updatedAt: 99999 } },
    });
    const merged = (await srv.get("/api/progress")).body;
    assert.equal(merged.lessons[file].positionSec, 300, "a re-import moved progress backwards");
  });
});

describe("downloads and transcription — the wiring, not the tools", () => {
  test("POST /api/download with no url is a 400 and spawns nothing", async () => {
    const res = await srv.send("POST", "/api/download", {});
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "missing url");
  });

  test("POST /api/download/resolve with no url is a 400", async () => {
    assert.equal((await srv.send("POST", "/api/download/resolve", {})).status, 400);
  });

  test("an unknown download job is reported, not crashed on", async () => {
    const res = await srv.get("/api/download/definitely-not-a-job");
    assert.equal(res.status, 200);
  });

  test("transcribing a lesson that does not exist is a 404", async () => {
    const res = await srv.send("POST", "/api/transcribe/no_such_file.mp4");
    assert.equal(res.status, 404);
  });

  test("asking for a transcript that was never made is a 404", async () => {
    const res = await srv.get(`/api/transcript/${encodeURIComponent(lib.lessons[0])}`);
    assert.equal(res.status, 404);
  });
});

describe("bulk clearing", () => {
  test("clearing the library moves everything to the bin and keeps progress", async () => {
    const before = (await srv.get("/api/progress")).body;
    const kept = Object.keys(before.lessons).length;
    assert.ok(kept > 0, "nothing to lose — the test would prove nothing");

    const res = await srv.send("POST", "/api/videos/clear");
    assert.equal(res.status, 200);
    assert.equal(res.body.trashed, lib.lessons.length);
    assert.deepEqual(res.body.failed, []);
    assert.equal((await srv.get("/api/videos")).body.length, 0);

    // Restoring brings both the files and their progress back.
    for (const entry of (await srv.get("/api/trash")).body) {
      assert.equal((await srv.send("POST", `/api/trash/${entry.entryId}/restore`)).status, 200);
    }
    assert.equal((await srv.get("/api/videos")).body.length, lib.lessons.length);
    const after = (await srv.get("/api/progress")).body;
    assert.equal(Object.keys(after.lessons).length, kept, "progress did not come back with the lessons");
  });
});
