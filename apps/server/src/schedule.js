import { run, get, all } from "./db.js";
import { dayInfo, todayKey, addDays, nextStudyDay, timelyWords } from "./hebcal.js";
import { activeTracks, lessonsScheduledOn, remainingLessons, shapeLesson } from "./tracks.js";
import { secondsOn, thresholdSeconds } from "./study.js";

// The plan for a day is derived, not stored. Only what the user decided is kept —
// a lesson pinned to a date, a day's lesson pushed off — so changing a track's
// pace reflows the whole future immediately instead of leaving a stale calendar
// behind. Materialising a month would be invalidated by every download, rename or
// completion anyway.

const lessonByUid = (uid) =>
  get(
    `SELECT l.uid, l.title, l.kind, l.filename, l.url, l.position, l.duration_sec,
            s.title AS series_title,
            COALESCE(p.position_sec, 0) AS position_sec, COALESCE(p.done, 0) AS done
     FROM lesson l
     LEFT JOIN series s ON s.series_id = l.series_id
     LEFT JOIN lesson_progress p ON p.uid = l.uid
     WHERE l.uid = ?`,
    uid
  );

function pinsFor(date) {
  return all("SELECT * FROM schedule_entry WHERE date = ? ORDER BY sort, entry_id", date);
}

// Looking at a single day, each track simply offers its next unlearned lesson.
// Looking at a stretch of days, that same answer would repeat — every day would
// show page 53 — because nothing has been completed yet. A range therefore walks
// forward with an allocator that remembers what earlier days already took, so
// Sunday gets page 53 and Monday gets page 54.
// One set for the whole range rather than one per track: a lesson is a thing you
// learn once, so once a day has claimed it no other day — and no other track
// pointed at the same series — should offer it again.
function makeAllocator() {
  const taken = new Set();
  return {
    has: (uid) => taken.has(uid),
    take: (uid) => taken.add(uid),
  };
}

export function dayPlan(date, allocator = null) {
  const info = dayInfo(date);
  const pins = pinsFor(date);
  const skipped = new Set(pins.filter((p) => p.status === "skipped").map((p) => p.uid));
  const reserved = new Set(all("SELECT uid FROM schedule_entry WHERE date > ? AND status = 'planned'", date).map(p => p.uid));
  const items = [];
  const seen = new Set();

  // What the user put here by hand comes first — an explicit choice outranks
  // anything the pace would have picked.
  for (const pin of pins) {
    if (pin.status === "skipped") continue;
    const lesson = lessonByUid(pin.uid);
    if (!lesson) continue;
    items.push({
      ...shapeLesson(lesson),
      entryId: pin.entry_id,
      trackId: pin.track_id,
      trackTitle: pin.track_id ? get("SELECT title FROM track WHERE track_id = ?", pin.track_id)?.title : null,
      origin: pin.origin,
      status: pin.status,
      pinned: pin.origin === "pinned",
    });
    seen.add(pin.uid);
  }

  // Rest days get nothing scheduled, but a lesson deliberately pinned to one is
  // still shown: that was the user's call to make, not ours.
  if (date < todayKey()) {
    const completed = all(`SELECT uid FROM lesson_progress WHERE done = 1
      AND date(done_at / 1000, 'unixepoch', 'localtime') = ? ORDER BY done_at`, date);
    for (const { uid } of completed) {
      if (seen.has(uid)) continue;
      const lesson = lessonByUid(uid);
      if (!lesson) continue;
      items.push({ ...shapeLesson(lesson), entryId: null, trackId: null, trackTitle: null,
        origin: 'completed', status: 'done', pinned: false });
      seen.add(uid);
    }
  } else if (!info.isRestDay) {
    for (const track of activeTracks()) {
      const count = lessonsScheduledOn(track, date);
      if (count <= 0) continue;
      const wanted = remainingLessons(track, 60).filter(
        (l) => !seen.has(l.uid) && !skipped.has(l.uid) && !reserved.has(l.uid) && !allocator?.has(l.uid)
      );
      // A catch-up pace can land more than one lesson from the same track on the
      // same day — the count already accounts for the week adding up to perWeek.
      for (const lesson of wanted.slice(0, count)) {
        items.push({
          ...lesson,
          entryId: null,
          trackId: track.track_id,
          trackTitle: track.title,
          origin: "auto",
          status: "planned",
          pinned: false,
        });
        seen.add(lesson.uid);
        allocator?.take(lesson.uid);
      }
    }
  }

  // A pinned lesson is spoken for too, so no later day offers it again.
  if (allocator) for (const item of items) allocator.take(item.uid);

  const seconds = secondsOn(date);
  return {
    ...info,
    items,
    seconds,
    goalMet: seconds >= thresholdSeconds(),
    isToday: date === todayKey(),
  };
}

export function rangePlan(from, to) {
  const days = [];
  const allocator = makeAllocator();
  const today = todayKey();

  // A lesson the user pinned to a later date is spoken for. Without this, the
  // pace would also hand it out on an earlier day and it would appear twice in
  // the same month — which reads as the schedule not knowing its own mind.
  for (const row of all(
    "SELECT uid FROM schedule_entry WHERE date BETWEEN ? AND ? AND status = 'planned'",
    from, to
  )) {
    allocator.take(row.uid);
  }

  for (let key = from; key <= to && days.length < 120; key = addDays(key, 1)) {
    // A day already past cannot be planned any more — it shows what was actually
    // pinned or done, not what a pace would have put there. Only today onward is
    // a projection, which is also what keeps the allocation honest: the run of
    // lessons starts from where the user really is.
    days.push(key < today ? dayPlan(key) : dayPlan(key, allocator));
  }
  return days;
}

export function pin({ date, uid, trackId = null }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) throw new Error("תאריך לא תקין");
  if (!get("SELECT uid FROM lesson WHERE uid = ?", uid)) throw new Error("השיעור לא נמצא");

  const sort = (get("SELECT COALESCE(MAX(sort), -1) m FROM schedule_entry WHERE date = ?", date).m ?? -1) + 1;
  run(
    `INSERT INTO schedule_entry (date, uid, track_id, origin, status, sort, created_at)
     VALUES (?, ?, ?, 'pinned', 'planned', ?, ?)
     ON CONFLICT(date, uid) DO UPDATE SET origin = 'pinned', status = 'planned'`,
    date, uid, trackId, sort, Date.now()
  );
  return dayPlan(date);
}

export function unpin(entryId) {
  const entry = get("SELECT * FROM schedule_entry WHERE entry_id = ?", entryId);
  if (!entry) throw new Error("הפריט לא נמצא");
  run("DELETE FROM schedule_entry WHERE entry_id = ?", entryId);
  return dayPlan(entry.date);
}

// Pushing a lesson off today. An auto-assigned lesson has no row yet, so one is
// written to record the decision — that is exactly the kind of thing worth storing.
export function skip({ date, uid, trackId = null }) {
  if (!get("SELECT uid FROM lesson WHERE uid = ?", uid)) throw new Error("השיעור לא נמצא");
  run(
    `INSERT INTO schedule_entry (date, uid, track_id, origin, status, sort, created_at)
     VALUES (?, ?, ?, 'auto', 'skipped', 0, ?)
     ON CONFLICT(date, uid) DO UPDATE SET status = 'skipped'`,
    date, uid, trackId, Date.now()
  );

  const moved = nextStudyDay(date);
  run(
    `INSERT INTO schedule_entry (date, uid, track_id, origin, status, sort, created_at)
     VALUES (?, ?, ?, 'pinned', 'planned', 0, ?)
     ON CONFLICT(date, uid) DO UPDATE SET status = 'planned'`,
    moved, uid, trackId, Date.now()
  );
  return { movedTo: moved, plan: dayPlan(date) };
}

// Something in the library that fits the season or this week's parsha. Shallow on
// purpose: a nudge, not a recommender.
export function suggestions(date = todayKey(), limit = 3) {
  const { label, words } = timelyWords(date);
  if (!words.length) return { label: null, items: [] };

  const rows = all(
    `SELECT l.uid, l.title, l.kind, l.filename, l.url, l.position, l.duration_sec,
            COALESCE(p.position_sec, 0) AS position_sec, COALESCE(p.done, 0) AS done,
            s.title AS series_title
     FROM lesson l
     LEFT JOIN lesson_progress p ON p.uid = l.uid
     LEFT JOIN series s ON s.series_id = l.series_id
     WHERE l.missing_since IS NULL AND COALESCE(p.done, 0) = 0`
  );

  const scored = [];
  for (const row of rows) {
    const haystack = `${row.title} ${row.series_title || ""}`;
    // A series named for the season beats a lesson that merely mentions it.
    let score = 0;
    for (const word of words) {
      if (!word) continue;
      if ((row.series_title || "").includes(word)) score += 3;
      else if (haystack.includes(word)) score += 1;
    }
    if (score > 0) scored.push({ ...shapeLesson(row), seriesTitle: row.series_title, score });
  }

  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "he"));
  return { label, items: scored.slice(0, limit) };
}
