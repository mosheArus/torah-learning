import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

// Every SQL string in the app lives in a module that imports from here, and the
// connection is never handed out raw. That keeps one swap point if a future
// Electron build ships a Node too old for node:sqlite and forces better-sqlite3.

let db = null;

// node:sqlite binds only null, number, string, bigint, Buffer — a JS boolean or
// an undefined throws "Provided value cannot be bound". Every caller would
// otherwise have to remember to write `done ? 1 : 0`, so it happens here once.
function bindable(value) {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  return value;
}

const bindAll = (params) => params.map(bindable);

export function run(sql, ...params) {
  return db.prepare(sql).run(...bindAll(params));
}

export function get(sql, ...params) {
  return db.prepare(sql).get(...bindAll(params));
}

export function all(sql, ...params) {
  return db.prepare(sql).all(...bindAll(params));
}

// Nested calls share the outermost transaction — SQLite has no nested BEGIN, and
// an inner COMMIT would publish half of an outer unit of work.
let txDepth = 0;
export function tx(fn) {
  if (txDepth > 0) return fn();
  db.exec("BEGIN");
  txDepth = 1;
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw err;
  } finally {
    txDepth = 0;
  }
}

export function getSetting(key, fallback = null) {
  const row = get("SELECT value FROM setting WHERE key = ?", key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  run(
    "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    String(value)
  );
}

export function getSettingNumber(key, fallback) {
  const raw = getSetting(key);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

// ---------- Migrations ----------
// Ordered and append-only: each entry moves user_version up by one, and an
// existing database only runs the entries it has not seen.

const MIGRATIONS = [
  // 001 — the whole schema for the study schedule (לוז)
  `
  -- A series is the unit a study track points at: either a folder-derived group
  -- of downloaded lessons or a series in the Manitou catalog.
  CREATE TABLE series (
    series_id   INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL,             -- 'local' | 'catalog'
    title       TEXT NOT NULL,
    source_key  TEXT NOT NULL,             -- local: the derived series string; catalog: 'section||series'
    section     TEXT,
    -- Set once the user has hand-edited this series. The library scan overwrites
    -- derived metadata on every pass, but never touches a row the user owns —
    -- which is the seam the later series-editing feature needs.
    pinned_meta INTEGER NOT NULL DEFAULT 0,
    UNIQUE (kind, source_key)
  );

  -- The stable identity the rest of the app hangs off. A lesson's filename is
  -- where its bytes are and it changes on rename and on restore-from-trash; uid
  -- is which lesson it is, and never changes.
  CREATE TABLE lesson (
    uid           TEXT PRIMARY KEY,        -- 'loc:<uuid>' | 'cat:<sha1(url)>'
    kind          TEXT NOT NULL,           -- 'local' | 'catalog'
    filename      TEXT,                    -- local only
    url           TEXT,                    -- catalog only
    title         TEXT NOT NULL,
    series_id     INTEGER REFERENCES series(series_id),
    position      INTEGER,
    episode       INTEGER,
    size_bytes    INTEGER,
    duration_sec  REAL,                    -- learned from the player on first play
    pinned_meta   INTEGER NOT NULL DEFAULT 0,
    first_seen_at INTEGER NOT NULL,
    last_seen_at  INTEGER NOT NULL,
    -- A lesson whose file is gone keeps its row, so progress survives a delete
    -- and reattaches if the file comes back from the trash.
    missing_since INTEGER
  );
  CREATE UNIQUE INDEX lesson_file ON lesson(filename) WHERE filename IS NOT NULL AND missing_since IS NULL;
  CREATE UNIQUE INDEX lesson_url  ON lesson(url) WHERE url IS NOT NULL;
  CREATE INDEX lesson_series ON lesson(series_id, position);

  -- Replaces all three localStorage blobs: torah-progress-v1 (player position),
  -- torah-marks-v1 (the minute typed in by hand for a lesson watched on the
  -- Manitou site) and torah-visited-v1 (which becomes done=1).
  CREATE TABLE lesson_progress (
    uid          TEXT PRIMARY KEY REFERENCES lesson(uid) ON DELETE CASCADE,
    position_sec REAL NOT NULL DEFAULT 0,
    duration_sec REAL,
    done         INTEGER NOT NULL DEFAULT 0,
    done_at      INTEGER,
    dismissed    INTEGER NOT NULL DEFAULT 0,
    visited      INTEGER NOT NULL DEFAULT 0,
    source       TEXT NOT NULL DEFAULT 'player',   -- 'player' | 'manual'
    updated_at   INTEGER NOT NULL
  );
  CREATE INDEX progress_active ON lesson_progress(done, dismissed, updated_at DESC);

  -- Append-only record of time actually spent. study_day is a rollup of this and
  -- can always be rebuilt from it, so a bad rollup is never permanent.
  CREATE TABLE study_session (
    session_id INTEGER PRIMARY KEY,
    chunk_id   TEXT NOT NULL UNIQUE,       -- client-generated, makes the POST idempotent
    uid        TEXT REFERENCES lesson(uid) ON DELETE SET NULL,
    date       TEXT NOT NULL,              -- 'YYYY-MM-DD', local, after the rollover hour
    started_at INTEGER NOT NULL,
    seconds    REAL NOT NULL,
    from_sec   REAL,
    to_sec     REAL,
    rate       REAL NOT NULL DEFAULT 1,
    source     TEXT NOT NULL DEFAULT 'player'   -- 'player' | 'manual'
  );
  CREATE INDEX session_date ON study_session(date);
  CREATE INDEX session_uid ON study_session(uid);

  CREATE TABLE study_day (
    date         TEXT PRIMARY KEY,
    seconds      REAL NOT NULL DEFAULT 0,
    lessons_done INTEGER NOT NULL DEFAULT 0,
    updated_at   INTEGER NOT NULL
  );

  -- A study track (מסלול): a source to work through, at a pace, optionally by a date.
  CREATE TABLE track (
    track_id     INTEGER PRIMARY KEY,
    title        TEXT NOT NULL,
    series_id    INTEGER NOT NULL REFERENCES series(series_id),
    per_week     INTEGER,                  -- how many lessons a week
    weekdays     TEXT,                     -- '0,2,4' (Sun..Sat) for a fixed weekly slot; NULL = spread
    deadline     TEXT,                     -- 'YYYY-MM-DD'
    active       INTEGER NOT NULL DEFAULT 1,
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   INTEGER NOT NULL,
    archived_at  INTEGER
  );
  CREATE INDEX track_live ON track(active, archived_at, sort);

  -- Only what the user decided is stored: a lesson pinned to a date, or a
  -- decision made about a day. Future auto-assignments are computed on read, so
  -- changing a track's pace reflows the whole plan instead of leaving a stale calendar.
  CREATE TABLE schedule_entry (
    entry_id   INTEGER PRIMARY KEY,
    date       TEXT NOT NULL,
    uid        TEXT NOT NULL REFERENCES lesson(uid) ON DELETE CASCADE,
    track_id   INTEGER REFERENCES track(track_id) ON DELETE SET NULL,
    origin     TEXT NOT NULL,              -- 'pinned' | 'auto'
    status     TEXT NOT NULL DEFAULT 'planned',   -- 'planned' | 'done' | 'skipped'
    sort       INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    UNIQUE (date, uid)
  );
  CREATE INDEX schedule_date ON schedule_entry(date, sort);

  CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,

  // 002 — playlists: a hand-picked, hand-ordered list of lessons for watching.
  // Unlike a series (derived from filenames) or a track (one series at a pace),
  // a playlist is owned entirely by the user and can mix lessons from anywhere.
  `
  CREATE TABLE playlist (
    playlist_id INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    sort        INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
  );

  CREATE TABLE playlist_item (
    playlist_id INTEGER NOT NULL REFERENCES playlist(playlist_id) ON DELETE CASCADE,
    uid         TEXT NOT NULL REFERENCES lesson(uid) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    added_at    INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, uid)
  );
  CREATE INDEX playlist_item_order ON playlist_item(playlist_id, position);
  `,

  // 003 — a track can be built on a playlist, not only on a series. SQLite cannot
  // drop the NOT NULL on series_id, so the table is rebuilt with exactly-one-of
  // (series_id, playlist_id). Dropping the old table fires schedule_entry's
  // ON DELETE SET NULL, so track links are parked aside and restored after.
  `
  CREATE TEMP TABLE _entry_tracks AS
    SELECT entry_id, track_id FROM schedule_entry WHERE track_id IS NOT NULL;

  CREATE TABLE track_v2 (
    track_id     INTEGER PRIMARY KEY,
    title        TEXT NOT NULL,
    series_id    INTEGER REFERENCES series(series_id),
    playlist_id  INTEGER REFERENCES playlist(playlist_id),
    per_week     INTEGER,
    weekdays     TEXT,
    deadline     TEXT,
    active       INTEGER NOT NULL DEFAULT 1,
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   INTEGER NOT NULL,
    archived_at  INTEGER,
    CHECK ((series_id IS NULL) <> (playlist_id IS NULL))
  );
  INSERT INTO track_v2 (track_id, title, series_id, playlist_id, per_week, weekdays, deadline, active, sort, created_at, archived_at)
    SELECT track_id, title, series_id, NULL, per_week, weekdays, deadline, active, sort, created_at, archived_at FROM track;
  DROP TABLE track;
  ALTER TABLE track_v2 RENAME TO track;
  CREATE INDEX track_live ON track(active, archived_at, sort);

  UPDATE schedule_entry
    SET track_id = (SELECT t.track_id FROM _entry_tracks t WHERE t.entry_id = schedule_entry.entry_id)
    WHERE entry_id IN (SELECT entry_id FROM _entry_tracks);
  DROP TABLE _entry_tracks;
  `,

  // 004 — timestamped personal notes, and a full-text index over the whisper
  // transcripts so "where did the Rav talk about X" is answerable across the
  // whole library. The index is a cache of subtitles/*.json, refreshed by mtime.
  `
  CREATE TABLE lesson_note (
    note_id    INTEGER PRIMARY KEY,
    uid        TEXT NOT NULL REFERENCES lesson(uid) ON DELETE CASCADE,
    at_sec     REAL,
    text       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX note_uid ON lesson_note(uid, at_sec);

  CREATE VIRTUAL TABLE transcript_fts USING fts5(text, stem UNINDEXED, start_sec UNINDEXED);
  CREATE TABLE transcript_file (
    stem          TEXT PRIMARY KEY,
    mtime_ms      INTEGER NOT NULL,
    segment_count INTEGER NOT NULL
  );
  `,
];

// 005 — review scheduling stays beside notes in the backed-up local database.
MIGRATIONS.push(`
  ALTER TABLE lesson_note ADD COLUMN review_due_at INTEGER;
  ALTER TABLE lesson_note ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE series_details (
    source_key TEXT PRIMARY KEY,
    teacher TEXT NOT NULL DEFAULT '',
    topic TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT ''
  );
`);

// 006 — keep lesson titles and user order independent of pack filenames.
MIGRATIONS.push(`
  ALTER TABLE lesson ADD COLUMN display_title TEXT;
  ALTER TABLE lesson ADD COLUMN position_override INTEGER;
`);

// 007 — daily text learning. A text plan is intentionally independent of the
// media library: it can describe a printed Mishnah, a sefer in Sefaria, or any
// other work that has countable pages/chapters/sections. Completion rows keep
// the daily checkmarks reversible while completed_units remains the fast source
// of truth for the next assignment.
MIGRATIONS.push(`
  CREATE TABLE text_plan (
    plan_id          INTEGER PRIMARY KEY,
    title            TEXT NOT NULL,
    unit_singular    TEXT NOT NULL,
    unit_plural      TEXT NOT NULL,
    first_unit       INTEGER NOT NULL DEFAULT 1,
    total_units      INTEGER NOT NULL,
    completed_units  INTEGER NOT NULL DEFAULT 0,
    units_per_day    INTEGER NOT NULL DEFAULT 1,
    cadence          TEXT NOT NULL DEFAULT 'daily', -- 'daily' | 'study_days'
    deadline         TEXT,
    active           INTEGER NOT NULL DEFAULT 1,
    sort             INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL,
    CHECK (total_units > 0),
    CHECK (completed_units >= 0 AND completed_units <= total_units),
    CHECK (units_per_day > 0),
    CHECK (cadence IN ('daily', 'study_days'))
  );
  CREATE INDEX text_plan_live ON text_plan(active, sort, plan_id);

  CREATE TABLE text_plan_completion (
    completion_id INTEGER PRIMARY KEY,
    plan_id       INTEGER NOT NULL REFERENCES text_plan(plan_id) ON DELETE CASCADE,
    date          TEXT NOT NULL,
    from_unit     INTEGER NOT NULL,
    to_unit       INTEGER NOT NULL,
    completed_at  INTEGER NOT NULL,
    UNIQUE (plan_id, date)
  );
  CREATE INDEX text_completion_date ON text_plan_completion(date);

  CREATE TABLE daily_learning_completion (
    learning_key TEXT NOT NULL,
    date         TEXT NOT NULL,
    completed_at INTEGER NOT NULL,
    PRIMARY KEY (learning_key, date)
  );
`);

// 008 — retain the extractor's original title alongside the user's display
// title. Source URLs are separate from the catalog's unique lesson.url: the
// same source may be downloaded more than once or already exist in the catalog.
MIGRATIONS.push(`
  ALTER TABLE lesson ADD COLUMN source_title TEXT;
  ALTER TABLE lesson ADD COLUMN source_url TEXT;
`);

// 009 — early v8 installations applied source_title before source_url was
// added to v8. A new migration must repair those databases without rerunning
// v8, and must also accept databases that already have both columns.
MIGRATIONS.push((connection) => {
  const columns = connection.prepare("PRAGMA table_info(lesson)").all();
  if (!columns.some((column) => column.name === "source_url")) {
    connection.exec("ALTER TABLE lesson ADD COLUMN source_url TEXT");
  }
});

// 010 — Favorites are shortcuts, not a new kind of progress. Series are stored
// by their source key and lessons by uid, keeping the choice available wherever
// that item appears in the app.
MIGRATIONS.push(`
  CREATE TABLE IF NOT EXISTS favorite (
    target_type TEXT NOT NULL CHECK (target_type IN ('series', 'lesson')),
    target_key  TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (target_type, target_key)
  );
  CREATE INDEX IF NOT EXISTS favorite_recent ON favorite(created_at DESC);
`);

// 011 — personal knowledge, independent of media completion. Links to existing
// plans are references, so their progress stays the single source of truth.
MIGRATIONS.push(`
  CREATE TABLE knowledge_node (
    node_id INTEGER PRIMARY KEY,
    seed_key TEXT UNIQUE,
    title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('book','concept','question')),
    domain TEXT NOT NULL,
    stage TEXT NOT NULL CHECK(stage IN ('active','reference','later','completed')),
    understanding TEXT NOT NULL DEFAULT 'unknown' CHECK(understanding IN ('unknown','encountered','explain','recalled')),
    summary TEXT NOT NULL DEFAULT '',
    source_ref TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    position TEXT NOT NULL DEFAULT '',
    question_status TEXT NOT NULL DEFAULT 'open' CHECK(question_status IN ('open','resolved')),
    text_plan_id INTEGER REFERENCES text_plan(plan_id) ON DELETE SET NULL,
    track_id INTEGER REFERENCES track(track_id) ON DELETE SET NULL,
    lesson_uid TEXT REFERENCES lesson(uid) ON DELETE SET NULL,
    note_id INTEGER UNIQUE REFERENCES lesson_note(note_id) ON DELETE SET NULL,
    review_due_at INTEGER,
    review_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK(text_plan_id IS NULL OR track_id IS NULL)
  );
  CREATE TABLE knowledge_edge (
    edge_id INTEGER PRIMARY KEY,
    from_id INTEGER NOT NULL REFERENCES knowledge_node(node_id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES knowledge_node(node_id) ON DELETE CASCADE,
    relation TEXT NOT NULL CHECK(relation IN ('contains','parallel','supports','disagrees','question','personal')),
    provenance TEXT NOT NULL CHECK(provenance IN ('source','personal','suggestion')),
    explanation TEXT NOT NULL DEFAULT '',
    source_ref TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    CHECK(from_id <> to_id),
    UNIQUE(from_id, to_id, relation)
  );
  CREATE TABLE knowledge_card (
    card_id INTEGER PRIMARY KEY,
    node_id INTEGER NOT NULL REFERENCES knowledge_node(node_id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    source_ref TEXT NOT NULL,
    approved INTEGER NOT NULL DEFAULT 0 CHECK(approved IN (0,1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE knowledge_event (
    event_id INTEGER PRIMARY KEY,
    node_id INTEGER REFERENCES knowledge_node(node_id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    action TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX knowledge_review ON knowledge_node(review_due_at);
  CREATE INDEX knowledge_edges_to ON knowledge_edge(to_id);
  CREATE INDEX knowledge_cards_node ON knowledge_card(node_id);
`);

// 012 — flexible daily learning records. Planned minutes are a target, not
// measured study time. Request IDs remain after undo so retries stay harmless.
MIGRATIONS.push(`
  CREATE TABLE daily_routine (
    routine_id INTEGER PRIMARY KEY,
    node_id INTEGER REFERENCES knowledge_node(node_id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    instruction TEXT NOT NULL,
    minutes INTEGER NOT NULL CHECK(minutes > 0),
    position TEXT NOT NULL DEFAULT '',
    cadence TEXT NOT NULL DEFAULT 'daily' CHECK(cadence IN ('daily','study_days')),
    active INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE routine_completion (
    completion_id INTEGER PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    routine_id INTEGER NOT NULL REFERENCES daily_routine(routine_id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    previous_position TEXT NOT NULL,
    next_position TEXT NOT NULL,
    completed_at INTEGER NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX routine_completion_day ON routine_completion(routine_id,date,undone);
`);

// 013 — uploaded reference material and quick notes. Archiving is reversible;
// files use generated names and live beside the database for easy backup.
MIGRATIONS.push(`
  CREATE TABLE study_aid (
    aid_id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    filename TEXT,
    original_name TEXT,
    mime TEXT,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

// 014 — routines use the knowledge item's binding when connected to the map.
// Standalone routines can bind directly. Completion stays in the existing plan
// or lesson record; receipts only make retries idempotent, never count learning.
MIGRATIONS.push(`
  ALTER TABLE daily_routine ADD COLUMN track_id INTEGER REFERENCES track(track_id) ON DELETE SET NULL;
  ALTER TABLE daily_routine ADD COLUMN text_plan_id INTEGER REFERENCES text_plan(plan_id) ON DELETE SET NULL
    CHECK(track_id IS NULL OR text_plan_id IS NULL);
  CREATE TABLE routine_action (
    request_id TEXT PRIMARY KEY,
    routine_id INTEGER NOT NULL REFERENCES daily_routine(routine_id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TRIGGER preserve_routine_link BEFORE DELETE ON knowledge_node BEGIN
    UPDATE daily_routine SET node_id=NULL, track_id=OLD.track_id,
      text_plan_id=OLD.text_plan_id, position=OLD.position WHERE node_id=OLD.node_id;
  END;
`);

// 015 — Sefaria metadata is cached separately from personal progress. A plan
// owns a stable ordered snapshot of references, so a remote structure change
// cannot silently move the learner's cursor.
MIGRATIONS.push(`
  CREATE TABLE sefaria_book (
    title TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  CREATE TABLE knowledge_book (
    node_id INTEGER PRIMARY KEY REFERENCES knowledge_node(node_id) ON DELETE CASCADE,
    title TEXT NOT NULL UNIQUE REFERENCES sefaria_book(title),
    option_key TEXT NOT NULL
  );
  CREATE TABLE text_plan_source (
    plan_id INTEGER PRIMARY KEY REFERENCES text_plan(plan_id) ON DELETE CASCADE,
    title TEXT NOT NULL REFERENCES sefaria_book(title),
    option_key TEXT NOT NULL,
    units_json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  CREATE TABLE book_import (
    request_id TEXT PRIMARY KEY,
    node_id INTEGER REFERENCES knowledge_node(node_id) ON DELETE SET NULL
  );
`);

// 016 — reusable prompt/skill cards for recurring Torah work with AI.
// Kept separate from uploaded study aids so files and copy-ready instructions
// can evolve independently without overloading either data model.
MIGRATIONS.push(`
  CREATE TABLE ai_skill (
    skill_id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX ai_skill_updated ON ai_skill(updated_at DESC, skill_id DESC);
`);

// 017 — "My Voice": a private, non-scored trail from learning and lived
// questions to small experiments and drafts.  The desktop app is currently a
// single-user local service, but every row still carries an owner boundary so a
// later authenticated shell cannot accidentally turn this sensitive material
// into shared data.  Source lessons stay canonical references rather than
// copied lesson records.
MIGRATIONS.push(`
  CREATE TABLE voice_direction (
    owner_key TEXT PRIMARY KEY,
    become_text TEXT NOT NULL DEFAULT '',
    clarify_text TEXT NOT NULL DEFAULT '',
    give_text TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE voice_direction_version (
    version_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    become_text TEXT NOT NULL DEFAULT '',
    clarify_text TEXT NOT NULL DEFAULT '',
    give_text TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX voice_direction_history ON voice_direction_version(owner_key, created_at DESC);

  CREATE TABLE voice_question (
    question_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    initial_wording TEXT NOT NULL,
    wording TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','active','sharpened','paused')),
    initial_thought TEXT NOT NULL DEFAULT '',
    encountered TEXT NOT NULL DEFAULT '',
    current_understanding TEXT NOT NULL DEFAULT '',
    still_unclear TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX voice_question_owner ON voice_question(owner_key, updated_at DESC);
  CREATE TABLE voice_question_version (
    version_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    question_id INTEGER NOT NULL REFERENCES voice_question(question_id) ON DELETE CASCADE,
    wording TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX voice_question_history ON voice_question_version(owner_key, question_id, created_at);

  CREATE TABLE voice_entry (
    entry_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    content TEXT NOT NULL,
    entry_type TEXT CHECK(entry_type IS NULL OR entry_type IN ('question','insight','difficulty','changed_view','practice_intention','creation_seed')),
    domains_json TEXT NOT NULL DEFAULT '[]',
    source_kind TEXT CHECK(source_kind IS NULL OR source_kind IN ('lesson','work','conversation','prayer','relationship','life_event','other')),
    lesson_uid TEXT REFERENCES lesson(uid) ON DELETE SET NULL,
    source_label TEXT NOT NULL DEFAULT '',
    source_ref TEXT NOT NULL DEFAULT '',
    source_excerpt TEXT NOT NULL DEFAULT '',
    source_understanding TEXT NOT NULL DEFAULT '',
    personal_idea TEXT NOT NULL DEFAULT '',
    question_id INTEGER REFERENCES voice_question(question_id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX voice_entry_owner ON voice_entry(owner_key, updated_at DESC);
  CREATE INDEX voice_entry_question ON voice_entry(owner_key, question_id, created_at);
  CREATE TABLE voice_entry_version (
    version_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    entry_id INTEGER NOT NULL REFERENCES voice_entry(entry_id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX voice_entry_history ON voice_entry_version(owner_key, entry_id, created_at);

  CREATE TABLE voice_practice (
    practice_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    entry_id INTEGER REFERENCES voice_entry(entry_id) ON DELETE SET NULL,
    question_id INTEGER REFERENCES voice_question(question_id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    review_on TEXT,
    reflection TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'trying' CHECK(status IN ('trying','reflected','paused')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX voice_practice_owner ON voice_practice(owner_key, updated_at DESC);

  CREATE TABLE voice_creation (
    creation_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    entry_id INTEGER REFERENCES voice_entry(entry_id) ON DELETE SET NULL,
    question_id INTEGER REFERENCES voice_question(question_id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'paragraph' CHECK(kind IN ('paragraph','article','lesson','conversation','initiative','other')),
    body TEXT NOT NULL DEFAULT '',
    stage TEXT NOT NULL DEFAULT 'seed' CHECK(stage IN ('seed','draft','ready')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX voice_creation_owner ON voice_creation(owner_key, updated_at DESC);

  CREATE TABLE voice_weekly_reflection (
    reflection_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    week_of TEXT NOT NULL,
    occupied_me TEXT NOT NULL DEFAULT '',
    changed_text TEXT NOT NULL DEFAULT '',
    met_life TEXT NOT NULL DEFAULT '',
    continue_text TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(owner_key, week_of)
  );
  CREATE INDEX voice_weekly_owner ON voice_weekly_reflection(owner_key, week_of DESC);

  CREATE TABLE voice_timeline (
    event_id INTEGER PRIMARY KEY,
    owner_key TEXT NOT NULL,
    entity_type TEXT NOT NULL CHECK(entity_type IN ('direction','entry','question','practice','creation','weekly')),
    entity_id INTEGER,
    event_kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX voice_timeline_owner ON voice_timeline(owner_key, created_at DESC, event_id DESC);
`);

// 018 — entries can be collected into an existing creative project. This was
// intentionally given its own migration: some installations had already run
// migration 17 before the relationship was added, so changing 17 in place
// would leave their schema incomplete.
MIGRATIONS.push(`
  CREATE TABLE voice_entry_creation (
    owner_key TEXT NOT NULL,
    entry_id INTEGER NOT NULL REFERENCES voice_entry(entry_id) ON DELETE CASCADE,
    creation_id INTEGER NOT NULL REFERENCES voice_creation(creation_id) ON DELETE CASCADE,
    PRIMARY KEY(owner_key, entry_id, creation_id)
  );
  CREATE INDEX voice_entry_creation_project ON voice_entry_creation(owner_key, creation_id);
`);

function migrate() {
  const current = db.prepare("PRAGMA user_version").get().user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      const migration = MIGRATIONS[v];
      if (typeof migration === "function") migration(db);
      else db.exec(migration);
      // PRAGMA does not accept a bound parameter; v is a loop index, not input.
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`Database migration ${v + 1} failed: ${err.message}`);
    }
  }
}

export function openDatabase(dataDir) {
  if (db) return db;
  mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(path.join(dataDir, "torah.db"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 3000");
  migrate();
  return db;
}

export function closeDatabase() {
  if (!db) return;
  db.close();
  db = null;
}
