import { run, get, all, tx } from "./db.js";
import { shapeLesson } from "./tracks.js";

// A playlist is the user's own watch list: lessons picked by hand from anywhere
// in the library, in an order the user controls. Items reference lessons by uid,
// so a rename or a trash/restore round trip never loses a playlist entry — a
// lesson whose file is currently gone just shows up as missing.

const now = () => Date.now();

function requirePlaylist(playlistId) {
  const row = get("SELECT * FROM playlist WHERE playlist_id = ?", playlistId);
  if (!row) throw new Error("הפלייליסט לא נמצא");
  return row;
}

function itemsOf(playlistId) {
  return all(
    `SELECT l.uid, l.title, l.kind, l.filename, l.url, l.duration_sec, l.missing_since,
            s.title AS series_title,
            COALESCE(p.position_sec, 0) AS position_sec, COALESCE(p.done, 0) AS done
     FROM playlist_item i
     JOIN lesson l ON l.uid = i.uid
     LEFT JOIN series s ON s.series_id = l.series_id
     LEFT JOIN lesson_progress p ON p.uid = l.uid
     WHERE i.playlist_id = ?
     ORDER BY i.position, i.added_at`,
    playlistId
  ).map((r) => ({
    ...shapeLesson(r),
    seriesTitle: r.series_title,
    missing: r.missing_since !== null,
  }));
}

function shapePlaylist(row) {
  const items = itemsOf(row.playlist_id);
  const done = items.filter((it) => it.done).length;
  return {
    playlistId: row.playlist_id,
    title: row.title,
    total: items.length,
    done,
    items,
  };
}

export function listPlaylists() {
  return all("SELECT * FROM playlist ORDER BY sort, playlist_id").map(shapePlaylist);
}

export function createPlaylist({ title, uids }) {
  const clean = String(title || "").trim();
  if (!clean) throw new Error("צריך שם לפלייליסט");
  return tx(() => {
    const sort = (get("SELECT COALESCE(MAX(sort), -1) m FROM playlist").m ?? -1) + 1;
    const id = Number(
      run("INSERT INTO playlist (title, sort, created_at) VALUES (?, ?, ?)", clean, sort, now()).lastInsertRowid
    );
    if (Array.isArray(uids) && uids.length) addItems(id, uids);
    return shapePlaylist(requirePlaylist(id));
  });
}

export function updatePlaylist(playlistId, patch) {
  const existing = requirePlaylist(playlistId);
  if (patch.title !== undefined) {
    const clean = String(patch.title).trim();
    if (!clean) throw new Error("צריך שם לפלייליסט");
    run("UPDATE playlist SET title = ? WHERE playlist_id = ?", clean, playlistId);
  }
  if (Array.isArray(patch.order)) reorder(playlistId, patch.order);
  return shapePlaylist(requirePlaylist(existing.playlist_id));
}

export function deletePlaylist(playlistId) {
  requirePlaylist(playlistId);
  // A study track built on this playlist would lose its source mid-schedule —
  // and the FK would refuse anyway, so refuse first with a reason.
  const track = get("SELECT title FROM track WHERE playlist_id = ?", playlistId);
  if (track) {
    throw new Error(`המסלול ״${track.title}״ מבוסס על הפלייליסט הזה — מחקו את המסלול קודם (גם אם הוא בארכיון)`);
  }
  // The cascade drops the items; the lessons themselves are untouched.
  return { deleted: run("DELETE FROM playlist WHERE playlist_id = ?", playlistId).changes };
}

// Appends in the order given. A uid already in the playlist, or one that does not
// exist in the lesson registry, is skipped rather than failing the whole batch —
// re-adding a selection that overlaps an earlier one should just fill the gaps.
export function addItems(playlistId, uids) {
  requirePlaylist(playlistId);
  const list = Array.isArray(uids) ? uids.map((u) => String(u || "").trim()).filter(Boolean) : [];
  if (!list.length) throw new Error("לא נבחרו שיעורים");

  return tx(() => {
    const existing = new Set(
      all("SELECT uid FROM playlist_item WHERE playlist_id = ?", playlistId).map((r) => r.uid)
    );
    let position = (get("SELECT COALESCE(MAX(position), -1) m FROM playlist_item WHERE playlist_id = ?", playlistId).m ?? -1) + 1;
    let added = 0;
    let skipped = 0;

    for (const uid of new Set(list)) {
      if (existing.has(uid) || !get("SELECT uid FROM lesson WHERE uid = ?", uid)) {
        skipped++;
        continue;
      }
      run(
        "INSERT INTO playlist_item (playlist_id, uid, position, added_at) VALUES (?, ?, ?, ?)",
        playlistId, uid, position++, now()
      );
      added++;
    }
    return { added, skipped, playlist: shapePlaylist(requirePlaylist(playlistId)) };
  });
}

export function removeItem(playlistId, uid) {
  requirePlaylist(playlistId);
  return {
    removed: run("DELETE FROM playlist_item WHERE playlist_id = ? AND uid = ?", playlistId, uid).changes,
  };
}

// Rewrites positions to match the given uid order. Items the caller did not
// mention keep their relative order after the mentioned ones, so a partial list
// (e.g. from a stale client) reorders what it knows without dropping anything.
export function reorder(playlistId, orderedUids) {
  requirePlaylist(playlistId);
  return tx(() => {
    const current = all(
      "SELECT uid FROM playlist_item WHERE playlist_id = ? ORDER BY position, added_at",
      playlistId
    ).map((r) => r.uid);
    const wanted = orderedUids.map(String).filter((uid) => current.includes(uid));
    const rest = current.filter((uid) => !wanted.includes(uid));
    [...wanted, ...rest].forEach((uid, index) => {
      run("UPDATE playlist_item SET position = ? WHERE playlist_id = ? AND uid = ?", index, playlistId, uid);
    });
    return { reordered: wanted.length };
  });
}
