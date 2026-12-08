import { run, get, all } from "./db.js";

// Timestamped personal notes on a lesson — the chiddush you jot down mid-shiur.
// Keyed by uid, so a note survives rename, merge-into-pack and trash/restore
// exactly like progress does.

const shape = (r) => ({
  noteId: r.note_id,
  uid: r.uid,
  atSec: r.at_sec,
  text: r.text,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  reviewDueAt: r.review_due_at ?? r.created_at + 86400000,
  reviewCount: r.review_count,
});

export function listNotes(uid) {
  return all(
    // Play order first; undated notes sink to the end in the order they were written.
    `SELECT * FROM lesson_note WHERE uid = ?
     ORDER BY at_sec IS NULL, at_sec, created_at`,
    uid
  ).map(shape);
}

// The notebook view: every note across the library, newest activity first, each
// carrying enough lesson identity for the client to reopen the exact moment —
// filename for local files, url for catalog lessons.
export function listAllNotes() {
  return all(
    `SELECT n.*, l.title AS lesson_title, l.kind AS lesson_kind, l.filename, l.url,
            s.title AS series_title
     FROM lesson_note n
     JOIN lesson l ON l.uid = n.uid
     LEFT JOIN series s ON s.series_id = l.series_id
     ORDER BY n.updated_at DESC`
  ).map((r) => ({
    ...shape(r),
    lesson: {
      title: r.lesson_title,
      kind: r.lesson_kind,
      filename: r.filename,
      url: r.url,
      series: r.series_title || null,
    },
  }));
}

export function addNote({ uid, atSec, text }) {
  if (!get("SELECT uid FROM lesson WHERE uid = ?", uid)) throw new Error("השיעור לא נמצא");
  const clean = String(text || "").trim();
  if (!clean) throw new Error("הערה ריקה");
  const at = atSec != null && Number.isFinite(Number(atSec)) ? Math.max(0, Number(atSec)) : null;
  const id = run(
    "INSERT INTO lesson_note (uid, at_sec, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    uid, at, clean, Date.now(), Date.now()
  ).lastInsertRowid;
  return shape(get("SELECT * FROM lesson_note WHERE note_id = ?", id));
}

export function updateNote(noteId, { text }) {
  const existing = get("SELECT * FROM lesson_note WHERE note_id = ?", noteId);
  if (!existing) throw new Error("ההערה לא נמצאה");
  const clean = String(text || "").trim();
  if (!clean) throw new Error("הערה ריקה");
  run("UPDATE lesson_note SET text = ?, updated_at = ? WHERE note_id = ?", clean, Date.now(), noteId);
  return shape(get("SELECT * FROM lesson_note WHERE note_id = ?", noteId));
}

export function deleteNote(noteId) {
  return { deleted: run("DELETE FROM lesson_note WHERE note_id = ?", noteId).changes };
}

export function listReviews(now = Date.now()) {
  const available = new Set(all("SELECT uid FROM lesson WHERE missing_since IS NULL").map((r) => r.uid));
  const notes = listAllNotes().filter((n) => available.has(n.uid));
  const due = notes.filter((n) => n.reviewDueAt <= now).sort((a, b) => a.reviewDueAt - b.reviewDueAt || a.noteId - b.noteId);
  return {
    notes: due.slice(0, 5), total: due.length,
    nextDueAt: notes.filter((n) => n.reviewDueAt > now).sort((a, b) => a.reviewDueAt - b.reviewDueAt)[0]?.reviewDueAt ?? null,
  };
}

export function reviewNote(noteId, { remembered }, now = Date.now()) {
  if (typeof remembered !== "boolean") throw new Error("צריך לבחור אם זכרת את הרעיון");
  const note = get("SELECT * FROM lesson_note WHERE note_id = ?", noteId);
  if (!note) throw new Error("ההערה לא נמצאה");
  // A repeated submission cannot push the same review further into the future.
  if ((note.review_due_at ?? note.created_at + 86400000) > now) throw new Error("החזרה הזו כבר מתוזמנת להמשך");
  const count = remembered ? note.review_count + 1 : 0;
  const days = remembered ? [3, 7, 14, 30][Math.min(count - 1, 3)] : 1;
  run("UPDATE lesson_note SET review_due_at = ?, review_count = ? WHERE note_id = ?", now + days * 86400000, count, noteId);
  return shape(get("SELECT * FROM lesson_note WHERE note_id = ?", noteId));
}
