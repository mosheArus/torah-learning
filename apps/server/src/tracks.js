import { run, get, all, tx } from "./db.js";
import { todayKey, addDays, countStudyDays, dayInfo } from "./hebcal.js";

// A track (מסלול) is a goal made concrete: work through this series, at this pace,
// optionally by this date. It is the only thing that decides what lands in the
// daily queue, so everything the schedule needs to know is answerable from here.

const now = () => Date.now();

// What a new track can be built on. Playlists come first — they are the lists
// the user curates by hand — then multi-lesson series. A local "series" of one
// lesson is download noise, not something to pace a study track over, so it is
// left out of the picker.
export function sources() {
  const playlists = all(
    `SELECT p.playlist_id, p.title,
            COUNT(l.uid) AS total,
            SUM(CASE WHEN COALESCE(pr.done, 0) = 1 THEN 1 ELSE 0 END) AS done
     FROM playlist p
     JOIN playlist_item i ON i.playlist_id = p.playlist_id
     JOIN lesson l ON l.uid = i.uid AND l.missing_since IS NULL
     LEFT JOIN lesson_progress pr ON pr.uid = l.uid
     GROUP BY p.playlist_id
     HAVING total > 0
     ORDER BY p.sort, p.playlist_id`
  ).map((r) => ({
    kind: "playlist",
    playlistId: r.playlist_id,
    title: r.title,
    total: r.total,
    done: r.done || 0,
    remaining: r.total - (r.done || 0),
  }));

  const series = all(
    `SELECT s.series_id, s.kind, s.title, s.section, s.source_key,
            COUNT(l.uid) AS total,
            SUM(CASE WHEN COALESCE(p.done, 0) = 1 THEN 1 ELSE 0 END) AS done
     FROM series s
     JOIN lesson l ON l.series_id = s.series_id AND l.missing_since IS NULL
     LEFT JOIN lesson_progress p ON p.uid = l.uid
     GROUP BY s.series_id
     HAVING total > 0
     ORDER BY s.kind, s.title`
  )
    .filter((r) => r.kind !== "local" || r.total > 1)
    .map((r) => ({
      seriesId: r.series_id,
      kind: r.kind,
      title: r.title,
      section: r.section,
      total: r.total,
      done: r.done,
      remaining: r.total - r.done,
    }));

  return [...playlists, ...series];
}

// In the source's own order, skipping what is finished — series by position,
// playlist by the order the user arranged. This is what "the next shiur" means.
// Takes a track row (or anything carrying series_id / playlist_id).
export function remainingLessons(track, limit = 50) {
  if (track.playlist_id) {
    return all(
      `SELECT l.uid, l.title, l.kind, l.filename, l.url, l.position, l.duration_sec,
              s.title AS series_title,
              COALESCE(p.position_sec, 0) AS position_sec, COALESCE(p.done, 0) AS done
       FROM playlist_item i
       JOIN lesson l ON l.uid = i.uid
       LEFT JOIN series s ON s.series_id = l.series_id
       LEFT JOIN lesson_progress p ON p.uid = l.uid
       WHERE i.playlist_id = ? AND l.missing_since IS NULL AND COALESCE(p.done, 0) = 0
       ORDER BY i.position, i.added_at
       LIMIT ?`,
      track.playlist_id, limit
    ).map(shapeLesson);
  }
  return all(
    `SELECT l.uid, l.title, l.kind, l.filename, l.url, l.position, l.duration_sec,
            s.title AS series_title,
            COALESCE(p.position_sec, 0) AS position_sec, COALESCE(p.done, 0) AS done
     FROM lesson l
     LEFT JOIN series s ON s.series_id = l.series_id
     LEFT JOIN lesson_progress p ON p.uid = l.uid
     WHERE l.series_id = ? AND l.missing_since IS NULL AND COALESCE(p.done, 0) = 0
     ORDER BY l.position, l.title
     LIMIT ?`,
    track.series_id, limit
  ).map(shapeLesson);
}

// total/done for whatever the track is built on.
function sourceCounts(track) {
  if (track.playlist_id) {
    return get(
      `SELECT COUNT(l.uid) total, SUM(CASE WHEN COALESCE(p.done,0)=1 THEN 1 ELSE 0 END) done
       FROM playlist_item i
       JOIN lesson l ON l.uid = i.uid AND l.missing_since IS NULL
       LEFT JOIN lesson_progress p ON p.uid = l.uid
       WHERE i.playlist_id = ?`,
      track.playlist_id
    );
  }
  return get(
    `SELECT COUNT(l.uid) total, SUM(CASE WHEN COALESCE(p.done,0)=1 THEN 1 ELSE 0 END) done
     FROM lesson l LEFT JOIN lesson_progress p ON p.uid = l.uid
     WHERE l.series_id = ? AND l.missing_since IS NULL`,
    track.series_id
  );
}

export const shapeLesson = (r) => ({
  uid: r.uid,
  title: r.title,
  kind: r.kind,
  filename: r.filename,
  url: r.url,
  seriesTitle: r.series_title || null,
  // Both kinds are openable, but not the same way: a local lesson plays in our
  // player, a catalog lesson opens on the Manitou site.
  playUrl: r.kind === "local" && r.filename ? `/videos/${encodeURIComponent(r.filename)}` : r.url,
  positionSec: r.position_sec || 0,
  durationSec: r.duration_sec || null,
  done: !!r.done,
});

const parseWeekdays = (raw) =>
  String(raw || "")
    .split(",")
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);

// How large a bite of perWeek lands on one particular study day. A pace that
// fits within the week (perWeek <= studyDays.length) puts one lesson on each
// of the first `perWeek` study days, same as always; a catch-up pace beyond
// that spreads the extra evenly instead of being capped away, so "I have time
// this week" actually gets more lessons scheduled per day. The remainder lands
// on the first study days, so the same date always gives the same answer and
// the week's total is exactly perWeek.
function perDayCount(perWeek, studyDays, date) {
  const idx = studyDays.indexOf(date);
  if (idx === -1 || perWeek <= 0 || !studyDays.length) return 0;
  const base = Math.floor(perWeek / studyDays.length);
  const remainder = perWeek % studyDays.length;
  return base + (idx < remainder ? 1 : 0);
}

// How many lessons this track wants scheduled on this date.
//
// With explicit weekdays the answer is just the calendar, one lesson per chosen
// day. Without them the pace is spread over the week's study days via perDayCount.
export function lessonsScheduledOn(track, date) {
  const info = dayInfo(date);
  if (info.isRestDay) return 0;

  const weekdays = parseWeekdays(track.weekdays);
  if (weekdays.length) return weekdays.includes(info.weekday) ? 1 : 0;

  const perWeek = track.per_week || 0;
  if (perWeek <= 0) return 0;

  const weekStart = addDays(date, -info.weekday);
  const studyDays = [];
  for (let i = 0; i < 7; i++) {
    const key = addDays(weekStart, i);
    if (!dayInfo(key).isRestDay) studyDays.push(key);
  }
  return perDayCount(perWeek, studyDays, date);
}

// Is this track supposed to be studied on this date at all?
export const isScheduledOn = (track, date) => lessonsScheduledOn(track, date) > 0;

// How many lessons this track wants in the week containing `date`.
export function weeklyTarget(track, date = todayKey()) {
  const weekdays = parseWeekdays(track.weekdays);
  if (!weekdays.length) return track.per_week || 0;
  const weekStart = addDays(date, -dayInfo(date).weekday);
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const key = addDays(weekStart, i);
    if (!dayInfo(key).isRestDay && weekdays.includes(dayInfo(key).weekday)) n++;
  }
  return n;
}

// Whether the pace actually reaches the deadline, and what it would take if not.
// The honest answer needs study days, not calendar days — a month with two chagim
// in it is shorter than it looks.
export function deadlineHealth(track, remaining, date = todayKey()) {
  if (!track.deadline) return null;

  if (track.deadline < date) {
    return { passed: true, remaining, onPace: remaining === 0, neededPerWeek: null, finishBy: null };
  }

  const studyDays = countStudyDays(date, track.deadline);
  const finishBy = projectFinish(remaining, track, date);
  const hasFixedWeekdays = parseWeekdays(track.weekdays).length > 0;
  // A track with selected weekdays is governed by those days, not by per_week,
  // so offering a larger weekly pace would not change its schedule.
  const neededPerWeek = hasFixedWeekdays
    ? null
    : minimumWeeklyPace(remaining, track, date, track.deadline);

  return {
    passed: false,
    remaining,
    studyDaysLeft: studyDays,
    neededPerStudyDay: studyDays > 0 ? Math.ceil(remaining / studyDays) : remaining > 0 ? null : 0,
    neededPerWeek,
    // Use the projection itself as the verdict. This prevents the health badge
    // from disagreeing with the actual queue around partial weeks and chagim.
    onPace: remaining === 0 || (finishBy !== null && finishBy <= track.deadline),
    finishBy,
  };
}

// Walking the calendar rather than dividing, so chagim push the finish date out
// the way they actually do. Uses the same day-by-day distribution as
// lessonsScheduledOn, so a catch-up pace that packs several lessons into one
// day projects a correspondingly earlier finish instead of assuming 1/day.
function projectFinish(remaining, track, from) {
  if (remaining <= 0) return from;
  if (!parseWeekdays(track.weekdays).length && (track.per_week || 0) <= 0) return null;
  let left = remaining;
  let key = from;
  for (let guard = 0; guard < 2000 && left > 0; guard++) {
    left -= lessonsScheduledOn(track, key);
    if (left <= 0) return key;
    key = addDays(key, 1);
  }
  return null;
}

// Find the smallest pace that the real scheduler can fit between `from` and
// `deadline`. Binary search is safe because adding to per_week can never remove
// a lesson from a day. The generous upper bound guarantees that one available
// study day can carry all remaining lessons, even late in a partial week.
function minimumWeeklyPace(remaining, track, from, deadline) {
  if (remaining <= 0) return 0;
  if (countStudyDays(from, deadline) === 0) return null;

  let low = 1;
  let high = Math.max(1, remaining * 7);
  const projected = (pace) => projectFinish(remaining, { ...track, per_week: pace, weekdays: null }, from);
  const highFinish = projected(high);
  if (!highFinish || highFinish > deadline) return null;

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const finish = projected(mid);
    if (finish && finish <= deadline) high = mid;
    else low = mid + 1;
  }
  return low;
}

export function listTracks({ includeArchived = false } = {}) {
  const rows = all(
    `SELECT t.*, s.title AS series_title, s.kind AS series_kind, s.section AS series_section,
            p.title AS playlist_title
     FROM track t
     LEFT JOIN series s ON s.series_id = t.series_id
     LEFT JOIN playlist p ON p.playlist_id = t.playlist_id
     ${includeArchived ? "" : "WHERE t.archived_at IS NULL"}
     ORDER BY t.sort, t.track_id`
  );
  const today = todayKey();

  return rows.map((t) => {
    const counts = sourceCounts(t);
    const total = counts.total || 0;
    const done = counts.done || 0;
    const remaining = total - done;

    return {
      trackId: t.track_id,
      title: t.title,
      seriesId: t.series_id,
      playlistId: t.playlist_id,
      // The client renders one "source" line whatever the kind is.
      seriesTitle: t.playlist_id ? t.playlist_title : t.series_title,
      seriesKind: t.playlist_id ? "playlist" : t.series_kind,
      section: t.series_section,
      perWeek: t.per_week,
      weekdays: parseWeekdays(t.weekdays),
      deadline: t.deadline,
      active: !!t.active,
      archived: !!t.archived_at,
      total,
      done,
      remaining,
      // A track whose source vanished is shown as needing attention rather than
      // disappearing, which would look like the app lost the user's goal.
      missingSource: total === 0,
      percent: total ? Math.round((done / total) * 100) : 0,
      weeklyTarget: weeklyTarget(t, today),
      health: deadlineHealth(t, remaining, today),
      nextUp: remainingLessons(t, 3),
    };
  });
}

export const activeTracks = () =>
  all("SELECT * FROM track WHERE active = 1 AND archived_at IS NULL ORDER BY sort, track_id");

// A track is built on exactly one source: a series or a playlist.
export function createTrack({ title, seriesId, playlistId, perWeek, weekdays, deadline }) {
  let source;
  if (playlistId) {
    source = get("SELECT playlist_id, title FROM playlist WHERE playlist_id = ?", playlistId);
    if (!source) throw new Error("הפלייליסט לא נמצא");
  } else {
    source = get("SELECT series_id, title FROM series WHERE series_id = ?", seriesId);
    if (!source) throw new Error("הסדרה לא נמצאה");
  }

  const clean = String(title || "").trim() || source.title;
  const sort = (get("SELECT COALESCE(MAX(sort), -1) m FROM track").m ?? -1) + 1;
  const id = run(
    `INSERT INTO track (title, series_id, playlist_id, per_week, weekdays, deadline, active, sort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    clean, playlistId ? null : seriesId, playlistId || null,
    normalisePerWeek(perWeek), normaliseWeekdays(weekdays), normaliseDeadline(deadline), sort, now()
  ).lastInsertRowid;
  return listTracks().find((t) => t.trackId === Number(id));
}

// No upper bound — a catch-up week is a real thing, and lessonsScheduledOn
// spreads any pace across the week's study days rather than assuming 1/day.
const normalisePerWeek = (value) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? Math.max(n, 1) : 3;
};
const normaliseWeekdays = (value) => {
  const days = Array.isArray(value) ? value : parseWeekdays(value);
  const clean = [...new Set(days.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  return clean.length ? clean.join(",") : null;
};
const normaliseDeadline = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value : null);

export function updateTrack(trackId, patch) {
  const existing = get("SELECT * FROM track WHERE track_id = ?", trackId);
  if (!existing) throw new Error("המסלול לא נמצא");

  const next = {
    title: patch.title !== undefined ? String(patch.title).trim() || existing.title : existing.title,
    per_week: patch.perWeek !== undefined ? normalisePerWeek(patch.perWeek) : existing.per_week,
    weekdays: patch.weekdays !== undefined ? normaliseWeekdays(patch.weekdays) : existing.weekdays,
    deadline: patch.deadline !== undefined ? normaliseDeadline(patch.deadline) : existing.deadline,
    active: patch.active !== undefined ? (patch.active ? 1 : 0) : existing.active,
    sort: patch.sort !== undefined ? parseInt(patch.sort, 10) || 0 : existing.sort,
  };
  run(
    "UPDATE track SET title = ?, per_week = ?, weekdays = ?, deadline = ?, active = ?, sort = ? WHERE track_id = ?",
    next.title, next.per_week, next.weekdays, next.deadline, next.active, next.sort, trackId
  );
  return listTracks({ includeArchived: true }).find((t) => t.trackId === Number(trackId));
}

// Archived, not deleted: a finished מסלול is a record of what was learned, and the
// schedule history that points at it stays meaningful.
export function archiveTrack(trackId) {
  if (!get("SELECT track_id FROM track WHERE track_id = ?", trackId)) throw new Error("המסלול לא נמצא");
  run("UPDATE track SET archived_at = ?, active = 0 WHERE track_id = ?", now(), trackId);
  return { archived: true };
}

export function deleteTrack(trackId) {
  return tx(() => {
    run("DELETE FROM schedule_entry WHERE track_id = ?", trackId);
    return { deleted: run("DELETE FROM track WHERE track_id = ?", trackId).changes };
  });
}
