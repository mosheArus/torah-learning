import { randomUUID, createHash } from "node:crypto";
import { statSync, existsSync } from "node:fs";
import path from "node:path";
import { run, get, all, tx } from "./db.js";
import { parseVideos, probeDurationSeconds } from "./videos.js";
import { parseCatalog } from "./catalog.js";

// Two kinds of lesson share one address space, because a study track has to be
// able to point at either: a file on this machine, or a lesson watched on the
// Manitou site. Everything downstream — progress, schedule, study time — keys on uid.
export const localUid = () => `loc:${randomUUID()}`;
export const catalogUid = (url) => `cat:${createHash("sha1").update(url).digest("hex")}`;

const now = () => Date.now();

function upsertSeries({ kind, title, sourceKey, section }) {
  const existing = get("SELECT series_id, pinned_meta FROM series WHERE kind = ? AND source_key = ?", kind, sourceKey);
  if (existing) {
    if (!existing.pinned_meta) {
      run("UPDATE series SET title = ?, section = ? WHERE series_id = ?", title, section, existing.series_id);
    }
    return existing.series_id;
  }
  return run("INSERT INTO series (kind, title, source_key, section, pinned_meta) VALUES (?, ?, ?, ?, 0)",
    kind, title, sourceKey, section).lastInsertRowid;
}

// A file that appeared under a name we have never seen may still be a lesson we
// know: restoreTrash can hand a lesson back as "X (2).mp4", and a rename done in
// Finder bypasses the app entirely. A byte-exact size match against exactly one
// missing lesson is specific enough to reattach; anything ambiguous gets a fresh
// uid rather than a wrong guess.
function adoptMissingLesson(sizeBytes) {
  const candidates = all(
    "SELECT uid FROM lesson WHERE kind = 'local' AND missing_since IS NOT NULL AND size_bytes = ?",
    sizeBytes
  );
  return candidates.length === 1 ? candidates[0].uid : null;
}

// Duration never changes for a given file, so once it's known it's known for
// good — probing again on every scan would mean shelling out to ffprobe for
// the whole library on every /api/videos poll.
function probeAndStoreDuration(uid, videosDir, filename) {
  const seconds = probeDurationSeconds(path.join(videosDir, filename));
  if (seconds != null) run("UPDATE lesson SET duration_sec = ? WHERE uid = ?", seconds, uid);
}

function reconcileLocal(videos, videosDir) {
  const seenUids = new Set();

  // Retiring vanished rows has to happen before the matching loop, not after it:
  // a lesson renamed outside the app looks like one file gone and one file
  // arrived, and adoption can only recognise it once the old row reads as missing.
  const onDisk = new Set(videos.map((v) => v.id));
  for (const { uid, filename } of all(
    "SELECT uid, filename FROM lesson WHERE kind = 'local' AND missing_since IS NULL AND filename IS NOT NULL"
  )) {
    if (!onDisk.has(filename)) run("UPDATE lesson SET missing_since = ?, filename = NULL WHERE uid = ?", now(), uid);
  }

  for (const [index, video] of videos.entries()) {
    const seriesId = upsertSeries({
      kind: "local",
      title: video.series,
      sourceKey: video.series,
      section: null,
    });

    let row = get("SELECT uid, pinned_meta, duration_sec, series_id, position_override FROM lesson WHERE filename = ? AND kind = 'local'", video.id);
    let uid = row?.uid;
    let durationSec = row?.duration_sec ?? null;

    if (!uid) {
      uid = adoptMissingLesson(video.size);
      if (uid) {
        run("UPDATE lesson SET filename = ? WHERE uid = ?", video.id, uid);
        row = get("SELECT * FROM lesson WHERE uid = ?", uid);
        durationSec = row.duration_sec ?? null;
      }
    }

    if (!uid) {
      uid = localUid();
      run(
        `INSERT INTO lesson (uid, kind, filename, title, series_id, position, episode, size_bytes,
                             pinned_meta, first_seen_at, last_seen_at)
         VALUES (?, 'local', ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        uid, video.id, video.title, seriesId, index, video.episode, video.size, now(), now()
      );
      seenUids.add(uid);
      probeAndStoreDuration(uid, videosDir, video.id);
      continue;
    }

    // Derived metadata is refreshed on every scan, but a series the user has
    // hand-edited is theirs — the scan must not undo it.
    const pinned = row?.pinned_meta ?? get("SELECT pinned_meta FROM lesson WHERE uid = ?", uid)?.pinned_meta;
    if (pinned) {
      run("UPDATE lesson SET size_bytes = ?, last_seen_at = ?, missing_since = NULL WHERE uid = ?",
        video.size, now(), uid);
    } else {
      const order = row?.series_id === seriesId ? row.position_override : null;
      run(
        `UPDATE lesson SET title = COALESCE(NULLIF(TRIM(display_title), ''), source_title, ?), series_id = ?, position = ?, position_override = ?, episode = ?, size_bytes = ?,
                           last_seen_at = ?, missing_since = NULL
         WHERE uid = ?`,
        video.title, seriesId, order ?? index, order, video.episode, video.size, now(), uid
      );
    }
    seenUids.add(uid);
    if (durationSec == null) probeAndStoreDuration(uid, videosDir, video.id);
  }
}

function reconcileCatalog(sections) {
  for (const section of sections) {
    for (const series of section.series) {
      const sourceKey = `${section.title}||${series.title}`;
      const seriesId = upsertSeries({
        kind: "catalog",
        title: series.title,
        sourceKey,
        section: section.title,
      });

      for (const [index, lesson] of series.lessons.entries()) {
        const uid = catalogUid(lesson.url);
        const existing = get("SELECT uid, pinned_meta FROM lesson WHERE uid = ?", uid);
        if (!existing) {
          run(
            `INSERT INTO lesson (uid, kind, url, title, series_id, position, pinned_meta, first_seen_at, last_seen_at)
             VALUES (?, 'catalog', ?, ?, ?, ?, 0, ?, ?)`,
            uid, lesson.url, lesson.title, seriesId, index, now(), now()
          );
        } else if (!existing.pinned_meta) {
          run("UPDATE lesson SET title = ?, series_id = ?, position = ?, last_seen_at = ? WHERE uid = ?",
            lesson.title, seriesId, index, now(), uid);
        }
      }
    }
  }
}

// The client polls /api/videos hard while a download or a transcription runs, and
// a full reconcile per request would mean hundreds of writes a minute. The scan
// is cheap enough to repeat, but only when the folder or the catalog has actually
// changed.
let cache = { key: null, videos: [], uidByFilename: new Map() };

function fingerprint(videosDir, subtitlesDir, catalogPath) {
  const dirStamp = existsSync(videosDir) ? statSync(videosDir).mtimeMs : 0;
  // A finished transcription only ADDS a sidecar in subtitles/ — without this
  // stamp the cached hasSubtitles:false would be served until the next video
  // or catalog change (a directory's mtime moves whenever a file is added or
  // removed inside it, which is exactly the event that matters here).
  const subStamp = existsSync(subtitlesDir) ? statSync(subtitlesDir).mtimeMs : 0;
  const catStamp = existsSync(catalogPath) ? statSync(catalogPath).mtimeMs : 0;
  return `${dirStamp}:${subStamp}:${catStamp}`;
}

export function syncLibrary({ videosDir, subtitlesDir, catalogPath, force = false }) {
  const key = fingerprint(videosDir, subtitlesDir, catalogPath);
  if (!force && cache.key === key) return cache;

  const videos = parseVideos(videosDir, subtitlesDir);
  const sections = parseCatalog(catalogPath);

  tx(() => {
    reconcileLocal(videos, videosDir);
    reconcileCatalog(sections);
  });

  const localRows = all(
    "SELECT uid, filename, title, source_title, source_url, position, duration_sec FROM lesson WHERE kind = 'local' AND filename IS NOT NULL"
  );
  const uidByFilename = new Map(localRows.map((r) => [r.filename, r.uid]));
  const durationByFilename = new Map(localRows.map((r) => [r.filename, r.duration_sec]));
  const rowByFilename = new Map(localRows.map((r) => [r.filename, r]));

  cache = {
    key,
    videos: videos.map((v) => ({
      ...v,
      title: rowByFilename.get(v.id)?.title ?? v.title,
      sourceTitle: rowByFilename.get(v.id)?.source_title ?? null,
      sourceUrl: rowByFilename.get(v.id)?.source_url ?? null,
      uid: uidByFilename.get(v.id) || null,
      duration: durationByFilename.get(v.id) ?? null,
    })).sort((a, b) => a.series === b.series
      ? (rowByFilename.get(a.id)?.position ?? 0) - (rowByFilename.get(b.id)?.position ?? 0)
      : a.series < b.series ? -1 : 1),
    uidByFilename,
  };
  return cache;
}

export function invalidateLibraryCache() {
  cache = { key: null, videos: [], uidByFilename: new Map() };
}

// Every completed download enters the registry here, before its job says done.
// File naming/grouping is independent of the displayed title. Capture metadata
// from the download itself even if the browser's preview lookup never finished.
export function registerDownloadedLesson({ filename, title, sourceTitle, sourceUrl }, libraryOptions) {
  syncLibrary({ ...libraryOptions, force: true });
  const row = get("SELECT uid, title FROM lesson WHERE filename = ? AND kind = 'local'", filename);
  if (!row) throw new Error("הקובץ שהורד לא נמצא בספרייה");
  const originalTitle = String(sourceTitle || "").trim() || null;
  const displayTitle = String(title || "").trim() || originalTitle || row.title;
  run(
    "UPDATE lesson SET title = ?, display_title = ?, source_title = COALESCE(?, source_title), source_url = COALESCE(?, source_url) WHERE uid = ?",
    displayTitle, displayTitle, originalTitle, String(sourceUrl || "").trim() || null, row.uid
  );
  invalidateLibraryCache();
  return { uid: row.uid, title: displayTitle };
}

// ---------- Identity moves the app makes deliberately ----------
// Rename, trash and restore are the three places a lesson's filename changes.
// Each tells the registry directly, so no heuristic has to guess afterwards.

export function noteRenamed(oldFilename, newFilename, newTitle) {
  const row = get("SELECT uid, title FROM lesson WHERE filename = ? AND kind = 'local'", oldFilename);
  if (!row) return null;
  // Moving a file into a pack preserves its title. Only an explicit user rename
  // supplies newTitle; source_title continues to record the original download.
  const title = String(newTitle ?? row.title).trim() || row.title;
  run("UPDATE lesson SET filename = ?, title = ?, display_title = ?, last_seen_at = ? WHERE uid = ?", newFilename, title, title, now(), row.uid);
  invalidateLibraryCache();
  return row.uid;
}

export function noteTrashed(filename) {
  const row = get("SELECT uid FROM lesson WHERE filename = ? AND kind = 'local'", filename);
  if (!row) return null;
  run("UPDATE lesson SET missing_since = ?, filename = NULL WHERE uid = ?", now(), row.uid);
  invalidateLibraryCache();
  return row.uid;
}

export function noteRestored(uid, filename) {
  if (!uid || !get("SELECT uid FROM lesson WHERE uid = ?", uid)) return null;
  run("UPDATE lesson SET filename = ?, missing_since = NULL, last_seen_at = ? WHERE uid = ?", filename, now(), uid);
  invalidateLibraryCache();
  return uid;
}

export function uidForFilename(filename) {
  return get("SELECT uid FROM lesson WHERE filename = ? AND kind = 'local'", filename)?.uid || null;
}

// url → uid for every catalog lesson, so /api/catalog can hand the client the
// stable identity the study clock credits time against.
export function catalogUidMap() {
  return new Map(
    all("SELECT url, uid FROM lesson WHERE kind = 'catalog' AND url IS NOT NULL").map((r) => [r.url, r.uid])
  );
}

export function lessonByUid(uid) {
  return get(
    `SELECT l.*, s.title AS series_title, s.kind AS series_kind, s.section AS series_section
     FROM lesson l LEFT JOIN series s ON s.series_id = l.series_id
     WHERE l.uid = ?`,
    uid
  );
}

// Used by the migration: a filename from localStorage that no longer exists on
// disk still deserves its progress, so it gets a row marked missing.
export function registerMissingLocal(filename) {
  const existing = get("SELECT uid FROM lesson WHERE filename = ? AND kind = 'local'", filename);
  if (existing) return existing.uid;
  const orphan = get(
    "SELECT uid FROM lesson WHERE kind = 'local' AND missing_since IS NOT NULL AND title = ?",
    path.basename(filename).replace(/\.(mp4|mp3)$/i, "").replace(/[_-]/g, " ").replace(/\s+/g, " ").trim()
  );
  if (orphan) return orphan.uid;

  const uid = localUid();
  const title = filename.replace(/\.(mp4|mp3)$/i, "").replace(/[_-]/g, " ").replace(/\s+/g, " ").trim();
  run(
    `INSERT INTO lesson (uid, kind, filename, title, pinned_meta, first_seen_at, last_seen_at, missing_since)
     VALUES (?, 'local', NULL, ?, 0, ?, ?, ?)`,
    uid, title, now(), now(), now()
  );
  return uid;
}

export function registerCatalogUrl(url) {
  const uid = catalogUid(url);
  if (!get("SELECT uid FROM lesson WHERE uid = ?", uid)) {
    run(
      `INSERT INTO lesson (uid, kind, url, title, pinned_meta, first_seen_at, last_seen_at, missing_since)
       VALUES (?, 'catalog', ?, ?, 0, ?, ?, ?)`,
      uid, url, url, now(), now(), now()
    );
  }
  return uid;
}
