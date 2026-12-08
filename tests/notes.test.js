// Timestamped notes: CRUD, play-order listing, and — the part that actually
// matters — a note keyed by uid survives the file being renamed.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;
let uid;
let noteId;

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
  const videos = (await srv.get("/api/videos")).body;
  uid = videos.find((v) => v.id === "שיחות מניטו שיעור 1.mp3").uid;
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

describe("notes", () => {
  test("add + list in play order, undated notes last", async () => {
    const later = await srv.send("POST", "/api/notes", { uid, atSec: 125.5, text: "חידוש על הדף" });
    assert.equal(later.status, 200);
    noteId = later.body.noteId;
    assert.equal(later.body.atSec, 125.5);

    await srv.send("POST", "/api/notes", { uid, atSec: 30, text: "הקדמה חשובה" });
    await srv.send("POST", "/api/notes", { uid, text: "מחשבה כללית בלי דקה" });

    const { body } = await srv.get(`/api/notes?uid=${encodeURIComponent(uid)}`);
    assert.deepEqual(
      body.notes.map((n) => n.text),
      ["הקדמה חשובה", "חידוש על הדף", "מחשבה כללית בלי דקה"]
    );
  });

  test("edit changes the text and nothing else", async () => {
    const { status, body } = await srv.send("PATCH", `/api/notes/${noteId}`, { text: "חידוש מנוסח מחדש" });
    assert.equal(status, 200);
    assert.equal(body.text, "חידוש מנוסח מחדש");
    assert.equal(body.atSec, 125.5);
  });

  test("a note follows the lesson through a rename", async () => {
    await srv.send("POST", `/api/videos/${encodeURIComponent("שיחות מניטו שיעור 1.mp3")}/rename`, {
      title: "שיחות מניטו — פתיחה",
    });
    const { body } = await srv.get(`/api/notes?uid=${encodeURIComponent(uid)}`);
    assert.equal(body.notes.length, 3, "notes were lost in the rename");
  });

  test("bad input answers 400", async () => {
    assert.equal((await srv.send("POST", "/api/notes", { uid, text: "   " })).status, 400);
    assert.equal((await srv.send("POST", "/api/notes", { uid: "loc:אין-כזה", text: "x" })).status, 400);
    assert.equal((await srv.send("PATCH", "/api/notes/99999", { text: "x" })).status, 400);
  });

  test("delete removes exactly one note", async () => {
    const { body } = await srv.send("DELETE", `/api/notes/${noteId}`);
    assert.equal(body.deleted, 1);
    const { body: after } = await srv.get(`/api/notes?uid=${encodeURIComponent(uid)}`);
    assert.equal(after.notes.length, 2);
  });
});

// The notebook view: GET /api/notes with no uid returns every note with enough
// lesson identity to reopen the moment — and newest activity first.
describe("notebook (all notes)", () => {
  test("joins lesson identity for local and catalog notes, newest first", async () => {
    const catalog = (await srv.get("/api/catalog")).body;
    const catLesson = catalog[0].series[0].lessons[0];
    assert.ok(catLesson.uid, "catalog lessons must carry a uid");
    await new Promise((r) => setTimeout(r, 5)); // distinct updated_at ms
    await srv.send("POST", "/api/notes", { uid: catLesson.uid, atSec: 42, text: "הערה על שיעור מהארכיון" });

    const { body } = await srv.get("/api/notes");
    assert.equal(body.notes.length, 3, "2 local notes + 1 catalog note");

    const first = body.notes[0];
    assert.equal(first.text, "הערה על שיעור מהארכיון", "newest note comes first");
    assert.equal(first.lesson.kind, "catalog");
    assert.equal(first.lesson.url, catLesson.url);
    assert.equal(first.lesson.title, catLesson.title);

    const local = body.notes.find((n) => n.lesson.kind === "local");
    // The rename test above changed the title — the join must reflect it.
    assert.equal(local.lesson.title, "שיחות מניטו — פתיחה");
    assert.equal(local.lesson.filename, "שיחות מניטו — פתיחה.mp3");
    // The rename re-derived the series from the new filename.
    assert.equal(local.lesson.series, "שיחות מניטו — פתיחה");
  });

  test("editing a note floats its lesson to the top", async () => {
    const before = (await srv.get("/api/notes")).body.notes;
    const oldest = before[before.length - 1];
    await new Promise((r) => setTimeout(r, 5));
    await srv.send("PATCH", `/api/notes/${oldest.noteId}`, { text: oldest.text + " — עודכן" });
    const after = (await srv.get("/api/notes")).body.notes;
    assert.equal(after[0].noteId, oldest.noteId);
  });
});
