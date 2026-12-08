import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib, srv, uid, db;
const DAY = 86400000;
before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
  uid = (await srv.get("/api/videos")).body[0].uid;
  db = new DatabaseSync(path.join(lib.root, "data/torah.db"));
});
after(async () => { db?.close(); await srv?.stop(); lib?.cleanup(); });

test("reflection stays undated; review progresses, repeats tomorrow after a miss, and survives restart", async () => {
  const created = await srv.send("POST", "/api/notes", { uid, atSec: null, text: "סיכום הלימוד\nרעיון שחשוב לזכור" });
  assert.equal(created.status, 200);
  const note = created.body;
  assert.equal(note.atSec, null, "a whole-lesson reflection must not become a timestamp at zero");
  assert.equal((await srv.get("/api/reviews")).body.total, 0);
  assert.equal(note.reviewDueAt, note.createdAt + DAY);
  // Age this fixture, so GET actually exercises first-review eligibility.
  db.prepare("UPDATE lesson_note SET created_at = ? WHERE note_id = ?").run(Date.now() - 2 * DAY, note.noteId);
  const due = (await srv.get("/api/reviews")).body;
  assert.equal(due.total, 1);
  assert.equal(due.notes[0].lesson.kind, "local");
  assert.equal(due.notes[0].text, note.text);
  const beforeReview = Date.now();
  const reviewed = await srv.send("POST", `/api/notes/${note.noteId}/review`, { remembered: true });
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.body.reviewCount, 1);
  assert.ok(reviewed.body.reviewDueAt >= beforeReview + 3 * DAY);
  assert.equal(reviewed.body.updatedAt, note.updatedAt, "review must not reorder or rewrite notebook entries");
  assert.equal((await srv.get("/api/reviews")).body.total, 0);
  assert.equal((await srv.send("POST", `/api/notes/${note.noteId}/review`, { remembered: true })).status, 400, "duplicate review should not skip an interval");
  await srv.stop();
  srv = await startServer(lib.root);
  assert.equal((await srv.get(`/api/notes?uid=${uid}`)).body.notes[0].reviewDueAt, reviewed.body.reviewDueAt);
  db.prepare("UPDATE lesson_note SET review_due_at = ? WHERE note_id = ?").run(Date.now() - 1, note.noteId);
  const second = await srv.send("POST", `/api/notes/${note.noteId}/review`, { remembered: true });
  assert.equal(second.body.reviewCount, 2);
  assert.ok(second.body.reviewDueAt >= Date.now() + 7 * DAY - 2000);
  db.prepare("UPDATE lesson_note SET review_due_at = ? WHERE note_id = ?").run(Date.now() - 1, note.noteId);
  const retry = await srv.send("POST", `/api/notes/${note.noteId}/review`, { remembered: false });
  assert.equal(retry.body.reviewCount, 0);
  assert.ok(retry.body.reviewDueAt >= Date.now() + DAY - 2000);
  assert.ok(retry.body.reviewDueAt < Date.now() + DAY + 2000);
  assert.equal(retry.body.text, note.text);
  await srv.send("DELETE", `/api/notes/${note.noteId}`);
  assert.deepEqual((await srv.get("/api/reviews")).body, { notes: [], total: 0, nextDueAt: null });
});

test("review queue is ordered, limited, and excludes unavailable lessons; invalid reviews fail", async () => {
  for (let i = 0; i < 7; i++) await srv.send("POST", "/api/notes", { uid, atSec: i, text: `רעיון ${i}` });
  db.prepare("UPDATE lesson_note SET created_at = ?, review_due_at = NULL").run(Date.now() - 2 * DAY);
  const due = (await srv.get("/api/reviews")).body;
  assert.equal(due.total, 7);
  assert.equal(due.notes.length, 5);
  assert.ok(due.notes[0].noteId < due.notes[1].noteId);
  assert.equal((await srv.send("POST", `/api/notes/${due.notes[0].noteId}/review`, { remembered: "yes" })).status, 400);
  assert.equal((await srv.send("POST", "/api/notes/999999/review", { remembered: true })).status, 400);
  const filename = (await srv.get("/api/videos")).body.find((v) => v.uid === uid).id;
  await srv.send("DELETE", `/api/videos/${encodeURIComponent(filename)}`);
  assert.equal((await srv.get("/api/reviews")).body.total, 0);
});

test("series details persist and distinguish local, catalog and playlist sources", async () => {
  const sourceKey = JSON.stringify(["local", "חולין"]);
  const payload = { sourceKey, teacher: " הרב לדוגמה ", topic: "גמרא", level: "מתחילים" };
  assert.equal((await srv.send("POST", "/api/series-details", payload)).status, 200);
  assert.deepEqual((await srv.get("/api/series-details")).body[sourceKey], { teacher: "הרב לדוגמה", topic: "גמרא", level: "מתחילים" });
  const otherKey = JSON.stringify(["catalog", "אודיו", "חולין"]);
  await srv.send("POST", "/api/series-details", { sourceKey: otherKey, topic: "אמונה" });
  await srv.stop(); srv = await startServer(lib.root);
  const saved = (await srv.get("/api/series-details")).body;
  assert.equal(saved[sourceKey].topic, "גמרא");
  assert.equal(saved[otherKey].topic, "אמונה");
  assert.equal((await srv.send("POST", "/api/series-details", { ...payload, level: "made-up" })).status, 400);
});
