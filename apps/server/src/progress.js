import { rebuildDays } from './study.js';
import { run, get, all, tx, getSetting, setSetting } from "./db.js";
import { registerMissingLocal, registerCatalogUrl, uidForFilename, catalogUid } from "./library.js";


const MIGRATION_KEY = "migration.localstorage.v1";

export const isMigrated = () => getSetting(MIGRATION_KEY) !== null;

// The uid is an internal concern: it exists so a lesson survives a rename, not so
// the client has to think about it. Both directions of the API speak the natural
// keys the client already holds — a filename for a downloaded lesson, a URL for a
// lesson on the Manitou site — and the translation happens here.
// `create` is only ever true for the one-time import, where a filename or URL
// that no longer exists still represents real history worth keeping. A live
// update must never invent a lesson: a write that arrives under a stale filename
// — a patch queued in the browser just before a rename — would otherwise leave a
// ghost row holding progress that belongs to the renamed lesson.
function resolveUid({ uid, filename, url }, { create = false } = {}) {
  if (uid) return get("SELECT uid FROM lesson WHERE uid = ?", uid)?.uid || null;
  if (filename) return uidForFilename(filename) || (create ? registerMissingLocal(filename) : null);
  // A URL carries no such hazard — it never changes, so a lesson linked from
  // outside the catalog can be registered on the spot.
  if (url) {
    const known = get("SELECT uid FROM lesson WHERE uid = ?", catalogUid(url));
    return known ? known.uid : registerCatalogUrl(url);
  }
  return null;
}

const shape = (r) => ({
  positionSec: r.position_sec,
  durationSec: r.duration_sec,
  done: !!r.done,
  doneAt: r.done_at,
  dismissed: !!r.dismissed,
  visited: !!r.visited,
  source: r.source,
  updatedAt: r.updated_at,
});

export function getAllProgress() {
  const rows = all(
    `SELECT p.*, l.kind, l.filename, l.url
     FROM lesson_progress p JOIN lesson l ON l.uid = p.uid`
  );
  const lessons = {};
  const catalog = {};
  for (const r of rows) {
    if (r.kind === "local" && r.filename) lessons[r.filename] = shape(r);
    else if (r.kind === "catalog" && r.url) catalog[r.url] = shape(r);
    // A lesson whose file is in the trash keeps its row but has no natural key to
    // report under; it reappears the moment the file is restored.
  }
  return { lessons, catalog };
}

const FIELDS = {
  positionSec: "position_sec",
  durationSec: "duration_sec",
  done: "done",
  dismissed: "dismissed",
  visited: "visited",
  source: "source",
};

// A patch carries only the fields that changed, so an update must never reset the
// ones it left out. The row is read, merged in memory, and written back whole.
function applyOne(uid, patch) {
  const current = get("SELECT * FROM lesson_progress WHERE uid = ?", uid);
  const stamp = Number(patch.updatedAt) || Date.now();

  // A write that left the client before one already stored is out of order — the
  // offline queue can replay it long after a newer value landed from another tab.
  if (current && stamp < current.updated_at) return false;

  const next = {
    position_sec: current?.position_sec ?? 0,
    duration_sec: current?.duration_sec ?? null,
    done: current?.done ?? 0,
    done_at: current?.done_at ?? null,
    dismissed: current?.dismissed ?? 0,
    visited: current?.visited ?? 0,
    source: current?.source ?? "player",
  };

  for (const [key, column] of Object.entries(FIELDS)) {
    if (patch[key] === undefined) continue;
    next[column] = typeof patch[key] === "boolean" ? (patch[key] ? 1 : 0) : patch[key];
  }
  if (next.done && !next.done_at) next.done_at = stamp;
  if (!next.done) next.done_at = null;

  run(
    `INSERT INTO lesson_progress (uid, position_sec, duration_sec, done, done_at, dismissed, visited, source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       position_sec = excluded.position_sec, duration_sec = excluded.duration_sec,
       done = excluded.done, done_at = excluded.done_at, dismissed = excluded.dismissed,
       visited = excluded.visited, source = excluded.source, updated_at = excluded.updated_at`,
    uid, next.position_sec, next.duration_sec, next.done, next.done_at,
    next.dismissed, next.visited, next.source, stamp
  );
  return true;
}

export function applyUpdates(updates) {
  let applied = 0;
  tx(() => {
    for (const update of updates) {
      if (!update || typeof update !== "object") continue;
      const uid = resolveUid(update);
      if (uid && applyOne(uid, update)) applied++;
    }
    if (applied && updates.some(update => update?.done !== undefined)) rebuildDays();
  });
  return applied;
}

// Clearing progress is a deliberate act ("start this lesson over"), so the row
// goes rather than being zeroed — a zeroed row would still read as "in progress".
export function clearProgress(keys) {
  let cleared = 0;
  tx(() => {
    for (const key of keys) {
      const uid = resolveUid(key);
      if (uid) cleared += run("DELETE FROM lesson_progress WHERE uid = ?", uid).changes;
    }
    if (cleared) rebuildDays();
  });
  return cleared;
}

export function clearAllProgress({ local = false, catalog = false, catalogMarks = false, catalogDone = false }) {
  const kinds = [local && "local", catalog && "catalog"].filter(Boolean);
  return tx(() => {
    let cleared = 0;
    if (kinds.length) cleared += run(
      `DELETE FROM lesson_progress WHERE uid IN (SELECT uid FROM lesson WHERE kind IN (${kinds.map(() => '?').join(', ')}))`,
      ...kinds
    ).changes;
    // Resume points and completion flags are independent maintenance actions.
    // Keep the other fields, including duration and completion dates, intact.
    if (!catalog && (catalogMarks || catalogDone)) {
      const fields = [catalogMarks && 'position_sec = 0', catalogDone && 'done = 0, done_at = NULL, visited = 0'].filter(Boolean);
      cleared += run(
        `UPDATE lesson_progress SET ${fields.join(', ')}, updated_at = MAX(updated_at, ?)
         WHERE uid IN (SELECT uid FROM lesson WHERE kind = 'catalog')`, Date.now()
      ).changes;
    }
    if (cleared && (local || catalog || catalogDone)) rebuildDays();
    return cleared;
  });
}

// ---------- One-time import of the browser's localStorage ----------
// Only the browser can read localStorage, so the client posts the three blobs
// verbatim and the server does the mapping. Re-posting is safe: the merge takes
// the further position and never un-completes a lesson, so a second browser adds
// its history instead of overwriting the first one's.

function mergeLegacy(uid, incoming) {
  const current = get("SELECT * FROM lesson_progress WHERE uid = ?", uid);
  const merged = {
    position_sec: Math.max(current?.position_sec ?? 0, incoming.positionSec ?? 0),
    duration_sec: incoming.durationSec ?? current?.duration_sec ?? null,
    done: (current?.done ?? 0) || (incoming.done ? 1 : 0),
    dismissed: (current?.dismissed ?? 0) || (incoming.dismissed ? 1 : 0),
    visited: (current?.visited ?? 0) || (incoming.visited ? 1 : 0),
    source: incoming.source || current?.source || "player",
    updated_at: Math.max(current?.updated_at ?? 0, incoming.updatedAt || Date.now()),
  };
  const doneAt = merged.done ? (current?.done_at ?? merged.updated_at) : null;

  run(
    `INSERT INTO lesson_progress (uid, position_sec, duration_sec, done, done_at, dismissed, visited, source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       position_sec = excluded.position_sec, duration_sec = excluded.duration_sec,
       done = excluded.done, done_at = excluded.done_at, dismissed = excluded.dismissed,
       visited = excluded.visited, source = excluded.source, updated_at = excluded.updated_at`,
    uid, merged.position_sec, merged.duration_sec, merged.done, doneAt,
    merged.dismissed, merged.visited, merged.source, merged.updated_at
  );
}

export function importLegacy({ progress = {}, visited = {}, marks = {} }) {
  const counts = { lessons: 0, marks: 0, visited: 0, missing: 0 };

  tx(() => {
    for (const [filename, entry] of Object.entries(progress || {})) {
      if (!entry || typeof entry !== "object") continue;
      if (!uidForFilename(filename)) counts.missing++;
      mergeLegacy(resolveUid({ filename }, { create: true }), {
        positionSec: Number(entry.time) || 0,
        durationSec: Number(entry.duration) || null,
        done: !!entry.done,
        dismissed: !!entry.dismissed,
        updatedAt: Number(entry.updatedAt) || Date.now(),
        source: "player",
      });
      counts.lessons++;
    }

    // A mark is a minute typed by hand for a lesson watched on the Manitou site.
    for (const [url, mark] of Object.entries(marks || {})) {
      if (!mark || typeof mark !== "object") continue;
      const uid = resolveUid({ url });
      mergeLegacy(uid, {
        positionSec: Number(mark.seconds) || 0,
        updatedAt: Number(mark.updatedAt) || Date.now(),
        visited: true,
        source: "manual",
      });
      counts.marks++;
    }

    for (const url of Object.keys(visited || {})) {
      if (!visited[url]) continue;
      mergeLegacy(resolveUid({ url }), { done: true, visited: true, updatedAt: Date.now(), source: "manual" });
      counts.visited++;
    }

    // Written inside the same transaction: a failure leaves nothing marked, and
    // the next boot simply tries again.
    setSetting(MIGRATION_KEY, String(Date.now()));
    rebuildDays();
  });

  return counts;
}
