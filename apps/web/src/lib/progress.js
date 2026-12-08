import { notifyLearningChange } from './learningEvents.js';
// Progress used to live in three localStorage blobs. It now lives in SQLite on
// the server, because a study schedule needs history a browser cannot keep and
// because a lesson's progress has to survive a rename and a trip through the bin.
//
// What has NOT changed is the shape the rest of the app reads. `progress`,
// `visited` and `marks` are still plain objects, still keyed by filename and URL,
// and still read synchronously — every render path in main.js depends on that.
// Reads come from memory; writes update memory first and reach the server on a
// coalescing queue, so nothing in the player ever waits on the network.

const LEGACY_PROGRESS_KEY = "torah-progress-v1";
const LEGACY_VISITED_KEY = "torah-visited-v1";
const LEGACY_MARKS_KEY = "torah-marks-v1";
const PENDING_KEY = "torah-pending-v1";
const IMPORTED_KEY = "torah-imported-v1";

const FLUSH_MS = 1500;

export const progress = {}; // { [filename]: {time, duration, done, dismissed, updatedAt} }
export const visited = {};  // { [url]: true }
export const marks = {};    // { [url]: {seconds, updatedAt} }

let online = true;
let onOfflineChange = () => {};

function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const replaceAll = (target, source) => {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, source);
};

// ---------- The write queue ----------
// One pending patch per lesson: half a minute of scrubbing collapses into a
// single row write, and a patch that never reached the server is retried rather
// than dropped.

const pending = new Map(); // key -> { filename|url, ...fields }
const pendingClears = new Map();
let flushTimer = null;
// Order writes and maintenance so an older in-flight save cannot resurrect a
// cleared record. New player ticks remain queued and overlay the response.
let writeChain = Promise.resolve();
function serializeWrite(work) {
  const result = writeChain.then(work);
  writeChain = result.catch(() => {});
  return result;
}

function persistPending() {
  writeLocal(PENDING_KEY, { updates: [...pending.values()], clear: [...pendingClears.values()] });
}

function enqueue(address, patch) {
  const key = address.filename || address.url;
  pendingClears.delete(key);
  pending.set(key, { ...(pending.get(key) || address), ...patch, updatedAt: patch.updatedAt || Date.now() });
  persistPending();
  schedule();
}

function enqueueClear(address) {
  const key = address.filename || address.url;
  pending.delete(key);
  pendingClears.set(key, address);
  persistPending();
  schedule();
}

function schedule() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_MS);
}

function flush() {
  return serializeWrite(flushPending);
}

async function flushPending() {
  if (!pending.size && !pendingClears.size) return true;
  const updates = [...pending.values()];
  const clear = [...pendingClears.values()];

  try {
    const res = await fetch("/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates, clear }),
      keepalive: true,
    });
    if (!res.ok) throw new Error(String(res.status));

    // Only what was actually sent is cleared: anything queued while the request
    // was in the air stays pending for the next flush.
    for (const u of updates) if (pending.get(u.filename || u.url) === u) pending.delete(u.filename || u.url);
    for (const c of clear) if (pendingClears.get(c.filename || c.url) === c) pendingClears.delete(c.filename || c.url);
    persistPending();
    setOnline(true);
    if (clear.length || updates.some(u => u.done !== undefined)) notifyLearningChange();
    return true;
  } catch {
    setOnline(false);
    schedule();
    return false;
  }
}

function setOnline(next) {
  if (online === next) return;
  online = next;
  onOfflineChange(online);
}

export const isOnline = () => online;
export const onConnectionChange = (fn) => {
  onOfflineChange = fn;
};

// Renaming a lesson retires the filename every queued patch is addressed by, and
// the server deliberately refuses to resolve a filename it no longer knows. So
// the queue is drained under the old name first, and the in-memory record moves
// with it so the view is correct before the reload arrives.
export async function flushNow() {
  clearTimeout(flushTimer);
  flushTimer = null;
  await flush();
}

export function renameKey(oldId, newId) {
  if (oldId === newId) return;
  if (progress[oldId]) {
    progress[newId] = progress[oldId];
    delete progress[oldId];
  }
  const queued = pending.get(oldId);
  if (queued) {
    pending.delete(oldId);
    pending.set(newId, { ...queued, filename: newId });
    persistPending();
  }
}

// A tab closing mid-lesson would otherwise lose the last stretch of progress.
// Guarded so an HMR re-evaluation of this module can't stack duplicate listeners.
if (typeof window !== "undefined" && !window.__torahProgressListeners) {
  window.__torahProgressListeners = true;
  window.addEventListener("pagehide", () => flush());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

// ---------- Mutators ----------
// Same names and same signatures the app already calls, so no render path changed.

export function setProgress(id, data) {
  progress[id] = { ...(progress[id] || {}), ...data };
  // Send only changed fields: a player's position tick must not overwrite a
  // completion that just arrived from a daily card or a different tab.
  const patch = { updatedAt: data.updatedAt || Date.now() };
  if (data.time !== undefined) patch.positionSec = data.time;
  if (data.duration !== undefined) patch.durationSec = data.duration;
  if (data.done !== undefined) patch.done = !!data.done;
  if (data.dismissed !== undefined) patch.dismissed = !!data.dismissed;
  enqueue({ filename: id }, patch);
}

export function clearProgress(id) {
  delete progress[id];
  enqueueClear({ filename: id });
}

async function resetProgress(scope) {
  return serializeWrite(async () => {
    if (!await flushPending()) throw new Error('לא ניתן לאפס כרגע: השינויים עדיין ממתינים לשמירה בשרת.');
    try {
      const response = await fetch('/api/progress/clear-all', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(scope),
      });
      if (!response.ok) throw new Error('איפוס ההתקדמות נכשל. נסה שוב.');
      hydrate(await response.json());
      setOnline(true);
      notifyLearningChange();
    } catch (error) { setOnline(false); throw error; }
  });
}

export const clearAllProgress = () => resetProgress({ local: true });
export const clearAllMediaProgress = () => resetProgress({ local: true, catalog: true });

export function markVisited(url) {
  visited[url] = true;
  enqueue({ url }, { done: true, visited: true, source: "manual", updatedAt: Date.now() });
}

export function unmarkVisited(url) {
  delete visited[url];
  enqueue({ url }, { done: false, visited: false, source: "manual", updatedAt: Date.now() });
}

export const clearAllVisited = () => resetProgress({ catalogDone: true });

export function setMark(url, seconds) {
  marks[url] = { seconds, updatedAt: Date.now() };
  enqueue({ url }, { positionSec: seconds, source: "manual", updatedAt: marks[url].updatedAt });
}

export function clearMark(url) {
  delete marks[url];
  enqueue({ url }, { positionSec: 0, source: "manual", updatedAt: Date.now() });
}

export const clearAllMarks = () => resetProgress({ catalogMarks: true });

// ---------- Boot ----------

function hydrate(payload) {
  const nextProgress = {};
  for (const [filename, row] of Object.entries(payload.lessons || {})) {
    nextProgress[filename] = {
      time: row.positionSec || 0,
      duration: row.durationSec || undefined,
      done: !!row.done,
      dismissed: !!row.dismissed,
      updatedAt: row.updatedAt,
    };
  }
  const nextVisited = {};
  const nextMarks = {};
  for (const [url, row] of Object.entries(payload.catalog || {})) {
    if (row.done) nextVisited[url] = true;
    if (row.positionSec > 0) nextMarks[url] = { seconds: row.positionSec, updatedAt: row.updatedAt };
  }
  for (const u of pending.values()) {
    if (u.filename) {
      const entry = nextProgress[u.filename] ||= {};
      if (u.positionSec !== undefined) entry.time = u.positionSec;
      if (u.durationSec !== undefined) entry.duration = u.durationSec;
      if (u.done !== undefined) entry.done = !!u.done;
      if (u.dismissed !== undefined) entry.dismissed = !!u.dismissed;
      entry.updatedAt = u.updatedAt;
    } else if (u.url) {
      if (u.done === true) nextVisited[u.url] = true;
      if (u.done === false) delete nextVisited[u.url];
      if (u.positionSec > 0) nextMarks[u.url] = { seconds: u.positionSec, updatedAt: u.updatedAt };
      if (u.positionSec === 0) delete nextMarks[u.url];
    }
  }
  for (const c of pendingClears.values()) { if (c.filename) delete nextProgress[c.filename]; if (c.url) { delete nextVisited[c.url]; delete nextMarks[c.url]; } }
  replaceAll(progress, nextProgress);
  replaceAll(visited, nextVisited);
  replaceAll(marks, nextMarks);
}

function loadLegacyIntoMemory() {
  replaceAll(progress, readLocal(LEGACY_PROGRESS_KEY, {}));
  replaceAll(visited, readLocal(LEGACY_VISITED_KEY, {}));
  replaceAll(marks, readLocal(LEGACY_MARKS_KEY, {}));
}

// The originals are deliberately left in place after a successful import. They
// cost nothing, and they are the only copy of this history if the database file
// is ever lost; the ניהול view offers to clear them once the user is satisfied.
export function hasLegacyBackup() {
  return [LEGACY_PROGRESS_KEY, LEGACY_VISITED_KEY, LEGACY_MARKS_KEY].some((k) => {
    const value = readLocal(k, null);
    return value && Object.keys(value).length > 0;
  });
}

export function dropLegacyBackup() {
  for (const key of [LEGACY_PROGRESS_KEY, LEGACY_VISITED_KEY, LEGACY_MARKS_KEY]) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
}

// Pulls the server's copy back over the in-memory one. Used after an operation
// that changed identity behind our back — a restore from the trash can hand a
// lesson back under a different filename.
export async function refreshProgress() {
  await flushNow();
  try {
    hydrate(await fetch("/api/progress").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }));
    setOnline(true);
  } catch {
    setOnline(false);
  }
}

export async function initProgress() {
  // Anything that never made it to the server last session goes first, so a
  // crash mid-lesson costs at most the seconds since the last flush.
  const stashed = readLocal(PENDING_KEY, null);
  if (stashed) {
    for (const u of stashed.updates || []) pending.set(u.filename || u.url, u);
    for (const c of stashed.clear || []) pendingClears.set(c.filename || c.url, c);
  }

  let payload;
  try {
    payload = await fetch("/api/progress").then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  } catch {
    // The server is the source of truth, but it is not always there — the Vite
    // dev server serves this page on its own port. Fall back to the last known
    // local copy rather than showing a library with no progress at all.
    setOnline(false);
    loadLegacyIntoMemory();
    return { offline: true, imported: null };
  }

  let imported = null;
  if (!payload.migrated) {
    const legacy = {
      progress: readLocal(LEGACY_PROGRESS_KEY, {}),
      visited: readLocal(LEGACY_VISITED_KEY, {}),
      marks: readLocal(LEGACY_MARKS_KEY, {}),
    };
    const total = Object.keys(legacy.progress).length + Object.keys(legacy.visited).length + Object.keys(legacy.marks).length;
    if (total > 0) {
      try {
        const res = await fetch("/api/progress/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(legacy),
        }).then((r) => r.json());
        imported = res.imported || null;
        writeLocal(IMPORTED_KEY, Date.now());
        payload = await fetch("/api/progress").then((r) => r.json());
      } catch {
        // Nothing was marked migrated server-side, so the next boot retries.
      }
    }
  }

  hydrate(payload);
  if (pending.size || pendingClears.size) flush();
  return { offline: false, imported };
}

// ---------- Shared helpers that travelled with this data ----------

// The one percent formula for every surface (lesson rows, cards, the לוז).
// Floor + a 1–99 clamp for in-progress lessons: a bar never claims 100% before
// the lesson is actually done, and a started lesson never rounds down to an
// invisible 0%. Only done says 100.
export function pctFromRaw(time, duration, done) {
  if (done) return 100;
  if (!duration) return 0;
  const raw = ((time || 0) / duration) * 100;
  if (raw <= 0) return 0;
  return Math.min(99, Math.max(1, Math.floor(raw)));
}

export function pct(id) {
  const p = progress[id];
  if (!p) return 0;
  return pctFromRaw(p.time, p.duration, p.done);
}

// How long is actually left, for the row status text. Clamped up to a minute so
// it never reads "נותרו 0 דק׳" on a lesson that is not done.
export function remainingMinutes(id) {
  const p = progress[id];
  if (!p || !p.duration || p.done || !p.time) return null;
  return Math.max(1, Math.ceil((p.duration - p.time) / 60));
}

// What a row should say once a lesson is under way, in place of its static
// length — nobody needs to be reminded a shiur is 45 minutes long once they
// are 15 minutes into it; they want to know where they stopped and what is
// left. Same raw inputs as pctFromRaw so every surface agrees on what counts
// as "in progress" (started, not done, not effectively finished).
export function statusFromRaw(time, duration, done) {
  if (done || !duration || !time || time <= 5 || time >= duration - 3) return null;
  const left = Math.max(1, Math.ceil((duration - time) / 60));
  return `עצרת ב־${formatMark(time)} · נותרו ${left} דק׳`;
}

// Accepts the shapes people actually type: "45" (minute 45), "12:34" (m:s),
// "1:02:03" (h:m:s). Returns seconds, or null when it cannot be read.
export function parseMarkInput(raw) {
  const text = String(raw || "").trim().replace(/[.,]/g, ":");
  if (!text) return null;
  const parts = text.split(":").map((x) => x.trim());
  if (parts.some((x) => !/^\d+$/.test(x))) return null;
  const nums = parts.map(Number);
  if (nums.length === 1) return nums[0] * 60;
  if (nums.length === 2) return nums[0] * 60 + nums[1];
  if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
  return null;
}

export function formatMark(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const sec = Math.floor(seconds % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`;
}
