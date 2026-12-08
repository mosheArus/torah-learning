import { createStudyAidsRouter } from './studyAids.js';
import { dailyRoutinesRouter, initializeDailyRoutines } from './dailyRoutines.js';
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync } from "node:fs";
import { parseCatalog } from "./catalog.js";
import { openDatabase } from "./db.js";
import { syncLibrary, registerDownloadedLesson, noteRenamed, noteTrashed, noteRestored, uidForFilename, catalogUidMap, lessonByUid } from "./library.js";
import {
  getAllProgress,
  applyUpdates,
  clearProgress,
  clearAllProgress,
  importLegacy,
  isMigrated,
} from "./progress.js";
import { recordSession, stats, rebuildDays, rollupDay } from "./study.js";
import { sources, listTracks, createTrack, updateTrack, archiveTrack, deleteTrack } from "./tracks.js";
import { dayPlan, rangePlan, pin, unpin, skip, suggestions } from "./schedule.js";
import { listPlaylists, createPlaylist, updatePlaylist, deletePlaylist, addItems, removeItem } from "./playlists.js";
import { mergePack, undoMerge, reorderPack } from "./packs.js";
import { syncTranscriptIndex, searchTranscripts } from "./transcripts.js";
import { listNotes, listAllNotes, addNote, updateNote, deleteNote, listReviews, reviewNote } from "./notes.js";
import { listSeriesDetails, saveSeriesDetails } from "./seriesDetails.js";
import { listFavorites, setFavorite } from "./favorites.js";
import { knowledgeRouter, initializeKnowledge } from "./knowledge.js";
import { myVoiceRouter } from "./myVoice.js";
import { sefariaRouter } from './sefaria.js';
import { CALENDAR_SOURCE, todayKey, addDays, dafYomi, locatedJewishDay } from "./hebcal.js";
import {
  listTextPlans,
  createTextPlan,
  updateTextPlan,
  completeTextPlan,
  deleteTextPlan,
  dailyLearningDone,
  setDailyLearningDone,
} from "./textPlans.js";
import { buildIcs } from "./ics.js";
import { getSetting, setSetting, run, all } from "./db.js";
import { enqueueJob, getJob, getAllJobs, cancelJob } from "./transcribeJobs.js";
import {
  buildReport,
  effectiveChoice,
  findModel,
  hfCacheDir,
  removeCachedModel,
  startModelDownload,
} from "./hardware.js";
import { enqueueDownload, getDownloadJob, cancelDownload, resolveTitle } from "./download.js";
import {
  safeMediaName,
  deleteTranscript,
  renameVideo,
  listTrash,
  trashVideo,
  restoreTrash,
  purgeTrash,
  emptyTrash,
} from "./manage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// TORAH_ROOT lets the test suite point the whole server at a throwaway library,
// so a regression run never reads or writes the real one.
const ROOT = process.env.TORAH_ROOT ? path.resolve(process.env.TORAH_ROOT) : path.resolve(__dirname, "../../..");
const VIDEOS_DIR = path.join(ROOT, "downloaded_videos");
const SUBTITLES_DIR = path.join(ROOT, "subtitles");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const CATALOG_MD = path.join(ROOT, "manitou_all_links.md");
const TRASH_DIR = path.join(ROOT, ".trash");
// The built client is code, not library data, so it is found relative to the
// source tree rather than to TORAH_ROOT. Since the React migration this is
// apps/web; CLIENT_DIST overrides it for a rollback.
const CLIENT_DIST = process.env.CLIENT_DIST || path.resolve(__dirname, "../../web/dist");
const DATA_DIR = path.join(ROOT, "data");
const PORT = process.env.PORT || 8765;

mkdirSync(SUBTITLES_DIR, { recursive: true });
mkdirSync(TRASH_DIR, { recursive: true });
openDatabase(DATA_DIR);
initializeKnowledge();
initializeDailyRoutines();

const app = express();
// Progress and study-time payloads carry every lesson at once on the first sync.
app.use(express.json({ limit: "4mb" }));
app.use("/api/knowledge", knowledgeRouter);
app.use("/api/my-voice", myVoiceRouter);
app.use('/api/sefaria', sefariaRouter);
app.use("/api/daily-routines", dailyRoutinesRouter);
app.use("/api/study-aids", createStudyAidsRouter(DATA_DIR));

const libraryOptions = { videosDir: VIDEOS_DIR, subtitlesDir: SUBTITLES_DIR, catalogPath: CATALOG_MD };
const library = () => syncLibrary(libraryOptions);

app.get("/api/videos", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(library().videos);
});

app.get("/api/catalog", (req, res) => {
  res.set("Cache-Control", "no-store");
  library(); // registers every catalog lesson, so each one has a uid to hand out
  const uids = catalogUidMap();
  const sections = parseCatalog(CATALOG_MD);
  for (const section of sections) {
    for (const series of section.series) {
      for (const lesson of series.lessons) lesson.uid = uids.get(lesson.url) || null;
    }
  }
  res.json(sections);
});

function findVideo(id) {
  return library().videos.find((v) => v.id === id);
}

// ---------- Progress ----------
// Moved out of the browser's localStorage: the schedule needs history the browser
// cannot keep, and a lesson's progress has to survive a rename, a delete and a
// restore — which is what the uid registry in library.js is for.

app.get("/api/progress", (req, res) => {
  library(); // every lesson needs a registry row before progress can hang off it
  res.set("Cache-Control", "no-store");
  res.json({ migrated: isMigrated(), ...getAllProgress() });
});

// Updates arrive coalesced — one entry per lesson, however much scrubbing
// happened in between — addressed by filename or by catalog URL.
app.post("/api/progress", (req, res) => {
  const body = req.body || {};
  handle(res, () => {
    const result = {
      applied: Array.isArray(body.updates) ? applyUpdates(body.updates) : 0,
      cleared: Array.isArray(body.clear) ? clearProgress(body.clear) : 0,
    };
    // Finishing a lesson is what the weekly quota counts, and that number lives in
    // the day rollup — so it has to be refreshed here, not only when time is logged.
    if (result.applied || result.cleared) rollupDay(todayKey());
    return result;
  });
});

app.post("/api/progress/clear-all", (req, res) => {
  const body = req.body || {};
  handle(res, () => ({
    cleared: clearAllProgress({ local: !!body.local, catalog: !!body.catalog, catalogMarks: !!body.catalogMarks, catalogDone: !!body.catalogDone }),
    ...getAllProgress(),
  }));
});

// The browser is the only place that can read localStorage, so it posts the three
// old blobs verbatim and the server maps filenames and URLs onto uids. Safe to
// repeat: the merge takes the further position and never un-completes a lesson.
app.post("/api/progress/import", (req, res) => {
  library();
  const body = req.body || {};
  handle(res, () => ({
    imported: importLegacy({ progress: body.progress, visited: body.visited, marks: body.marks }),
  }));
});

app.get("/api/transcript/:id", (req, res) => {
  const video = findVideo(req.params.id);
  if (!video) return res.status(404).json({ error: "not found" });
  const stem = video.id.slice(0, -4);
  const jsonPath = path.join(SUBTITLES_DIR, `${stem}.json`);
  if (!existsSync(jsonPath)) return res.status(404).json({ error: "no transcript" });
  res.set("Cache-Control", "no-store");
  res.sendFile(jsonPath);
});

app.post("/api/transcribe/:id", (req, res) => {
  const video = findVideo(req.params.id);
  if (!video) return res.status(404).json({ error: "not found" });
  const stem = video.id.slice(0, -4);
  const job = enqueueJob({
    root: ROOT,
    scriptsDir: SCRIPTS_DIR,
    videoId: video.id,
    videoPath: path.join(VIDEOS_DIR, video.id),
    subtitlesDir: SUBTITLES_DIR,
    stem,
    // Resolved when the job starts, so a model chosen while lessons are queued
    // still applies to them.
    resolveChoice: () => effectiveChoice(ROOT),
  });
  res.json(job);
});

app.get("/api/transcribe/:id", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(getJob(req.params.id));
});

// Every transcription job at once, so the client can show progress from any view
// and pick running jobs back up after a page refresh.
app.get("/api/transcribe", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ jobs: getAllJobs() });
});

// Stops a queued or running transcription, or forgets a settled one.
app.delete("/api/transcribe/:id", (req, res) => {
  res.json(cancelJob(req.params.id));
});

// Accepts { url } (one link, answers with the job), { urls: [...] } (a pasted
// list, answers with { jobs } in the same order), or { items: [{ url, title }] }
// — the same list once the staging tray has given each link a name. The
// downloader already serialises them, so a 40-link paste is just a 40-deep queue.
app.post("/api/download", (req, res) => {
  const body = req.body || {};
  const batch = Array.isArray(body.items) || Array.isArray(body.urls);
  const raw = Array.isArray(body.items) ? body.items : Array.isArray(body.urls) ? body.urls : [body];
  const items = raw
    .map((it) => (typeof it === "string" ? { url: it } : it || {}))
    .map((it) => ({
      url: String(it.url || "").trim(),
      title: String(it.title || "").trim().slice(0, 1000),
      // displayTitle is retained for clients using the previous API contract.
      displayTitle: String(it.displayTitle || "").trim().slice(0, 1000),
      filenameTitle: String(it.filenameTitle || "").trim(),
    }))
    .filter((it) => it.url);
  if (!items.length) return res.status(400).json({ error: "missing url" });

  const enqueued = items.map((it) => enqueueDownload({ videosDir: VIDEOS_DIR, subtitlesDir: SUBTITLES_DIR, ...it,
    onDownloaded: (metadata) => registerDownloadedLesson(metadata, libraryOptions),
  }));
  res.json(batch ? { jobs: enqueued } : enqueued[0]);
});

// What sits behind a pasted link, asked before anything is downloaded so the
// staging tray can show the name it would be filed under. A link that cannot be
// identified is not an error the caller should surface as a failed request — the
// name is only a suggestion — so the reason comes back with a 200.
app.post("/api/download/resolve", async (req, res) => {
  const url = String((req.body || {}).url || "").trim();
  if (!url) return res.status(400).json({ error: "missing url" });
  try {
    res.json(await resolveTitle(url));
  } catch (err) {
    res.json({ error: err.message || "לא הצלחתי לזהות את הקישור" });
  }
});

app.get("/api/download/:jobId", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(getDownloadJob(req.params.jobId));
});

// Removing a card from the download list: stops a queued or running transfer, or
// just forgets a job that already finished.
app.delete("/api/download/:jobId", (req, res) => {
  res.json(cancelDownload(req.params.jobId));
});

// ---------- Study time, tracks and the schedule ----------

// Time actually spent, sent from the player in chunks. chunkId makes a retry
// harmless, which matters because the last chunk is flushed as the page unloads.
app.post("/api/study/session", (req, res) => {
  const body = req.body || {};
  handle(res, () => {
    const result = recordSession(body);
    if (!result) return { recorded: false };
    return { recorded: !result.duplicate, date: result.date, stats: stats() };
  });
});

app.get("/api/study/stats", (req, res) => {
  library();
  res.set("Cache-Control", "no-store");
  handle(res, () => stats());
});

// study_day is only ever a cache of study_session, so it can always be thrown away
// and rebuilt. Worth having from the start rather than after a bad rollup sticks.
app.post("/api/study/rebuild", (req, res) => {
  handle(res, () => ({ days: rebuildDays() }));
});

app.get("/api/tracks", (req, res) => {
  library();
  res.set("Cache-Control", "no-store");
  handle(res, () => ({ tracks: listTracks(), sources: sources() }));
});

app.post("/api/tracks", (req, res) => {
  library();
  handle(res, () => createTrack(req.body || {}));
});

app.patch("/api/tracks/:id", (req, res) => {
  handle(res, () => updateTrack(Number(req.params.id), req.body || {}));
});

// Archive by default: a finished track is a record of what was learned. Only an
// explicit ?purge=1 actually forgets it.
app.delete("/api/tracks/:id", (req, res) => {
  handle(res, () =>
    req.query.purge === "1" ? deleteTrack(Number(req.params.id)) : archiveTrack(Number(req.params.id))
  );
});

// Daily text learning is separate from media tracks: a printed book has no
// lesson URL or duration, but it still needs today's portion, pace and progress.
// Daf Yomi uses the canonical Hebcal cycle and shares the same lightweight daily
// checkmark as the user's own book plans.
app.get("/api/daily-learning", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || "") ? req.query.date : todayKey();
    const daf = dafYomi(date);
    return {
      date,
      source: CALENDAR_SOURCE,
      dafYomi: daf ? { ...daf, done: dailyLearningDone("daf-yomi", date) } : null,
      plans: listTextPlans({ date }),
    };
  });
});

app.get("/api/calendar/today", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => locatedJewishDay({
    latitude: req.query.lat,
    longitude: req.query.lon,
    tzid: req.query.tzid,
    // `at` exists for reproducible tests and diagnostics; the Home screen omits
    // it and always receives the real current instant.
    at: req.query.at || new Date(),
  }));
});

app.patch("/api/daily-learning/daf-yomi", (req, res) => {
  handle(res, () => {
    const state = setDailyLearningDone("daf-yomi", req.body || {});
    rollupDay(state.date);
    const daf = dafYomi(state.date);
    return daf ? { ...daf, done: state.done } : null;
  });
});

app.post("/api/text-plans", (req, res) => {
  handle(res, () => createTextPlan(req.body || {}));
});

app.patch("/api/text-plans/:id", (req, res) => {
  handle(res, () => {
    const planId = Number(req.params.id);
    const affectedDates = all("SELECT DISTINCT date FROM text_plan_completion WHERE plan_id = ?", planId);
    const result = updateTextPlan(planId, req.body || {});
    for (const { date } of affectedDates) rollupDay(date);
    return result;
  });
});

app.patch("/api/text-plans/:id/today", (req, res) => {
  handle(res, () => {
    const body = req.body || {};
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : todayKey();
    const result = completeTextPlan(Number(req.params.id), { ...body, date });
    rollupDay(date);
    return result;
  });
});

app.delete("/api/text-plans/:id", (req, res) => {
  handle(res, () => {
    const planId = Number(req.params.id);
    const affectedDates = all("SELECT DISTINCT date FROM text_plan_completion WHERE plan_id = ?", planId);
    const result = deleteTextPlan(planId);
    for (const { date } of affectedDates) rollupDay(date);
    return result;
  });
});

app.get("/api/schedule/today", (req, res) => {
  library();
  res.set("Cache-Control", "no-store");
  handle(res, () => {
    const today = todayKey();
    return { ...dayPlan(today), stats: stats(), suggestions: suggestions(today) };
  });
});

app.get("/api/schedule", (req, res) => {
  library();
  res.set("Cache-Control", "no-store");
  handle(res, () => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || "") ? req.query.from : todayKey();
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || "") ? req.query.to : addDays(from, 27);
    return { from, to, days: rangePlan(from, to) };
  });
});

app.post("/api/schedule/pin", (req, res) => {
  handle(res, () => pin(req.body || {}));
});

app.delete("/api/schedule/:entryId", (req, res) => {
  handle(res, () => unpin(Number(req.params.entryId)));
});

app.post("/api/schedule/skip", (req, res) => {
  handle(res, () => skip(req.body || {}));
});

app.get("/api/schedule/export.ics", (req, res) => {
  library();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || "") ? req.query.from : todayKey();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || "") ? req.query.to : addDays(from, 30);
  const { body } = buildIcs({ from, to, origin: `${req.protocol}://${req.get("host")}` });
  res.set("Content-Type", "text/calendar; charset=utf-8");
  res.set("Content-Disposition", 'attachment; filename="luz.ics"');
  res.send(body);
});

// ---------- Transcript search ----------
// The FTS index is refreshed lazily per search (mtime check per file — cheap),
// so a fresh transcription or a hand-edited .json is searchable immediately.

app.get("/api/search/transcripts", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => {
    const query = String(req.query.q || "").trim();
    if (!query) return { query, lessons: [] };

    syncTranscriptIndex(SUBTITLES_DIR);
    const byStem = new Map(library().videos.map((v) => [v.id.slice(0, -4), v]));
    const lessons = searchTranscripts(query)
      .filter((hit) => byStem.has(hit.stem)) // a trashed lesson stays out of results
      .map((hit) => {
        const v = byStem.get(hit.stem);
        return { id: v.id, uid: v.uid, title: v.title, series: v.series, total: hit.total, matches: hit.matches };
      });
    return { query, lessons };
  });
});

// ---------- Notes ----------

app.get("/api/reviews", (req, res) => {
  res.set("Cache-Control", "no-store");
  library();
  handle(res, () => listReviews());
});

app.post("/api/notes/:id/review", (req, res) => {
  handle(res, () => reviewNote(Number(req.params.id), req.body || {}));
});

app.get("/api/series-details", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => listSeriesDetails());
});

app.post("/api/series-details", (req, res) => {
  handle(res, () => saveSeriesDetails(req.body || {}));
});

// ---------- Favorites ----------
// Kept as a separate, tiny resource rather than folded into progress: a user
// can favorite something before starting it, and can finish it without losing
// the quick way back to it.

app.get("/api/favorites", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => listFavorites());
});

app.post("/api/favorites", (req, res) => {
  handle(res, () => setFavorite(req.body || {}));
});

app.get("/api/notes", (req, res) => {
  res.set("Cache-Control", "no-store");
  const uid = String(req.query.uid || "");
  // With a uid: that lesson's notes in play order (the player panel). Without:
  // the whole notebook, newest first (the המחברת view).
  handle(res, () => ({ notes: uid ? listNotes(uid) : listAllNotes() }));
});

app.post("/api/notes", (req, res) => {
  library(); // the uid check needs a current registry
  handle(res, () => addNote(req.body || {}));
});

app.patch("/api/notes/:id", (req, res) => {
  handle(res, () => updateNote(Number(req.params.id), req.body || {}));
});

app.delete("/api/notes/:id", (req, res) => {
  handle(res, () => deleteNote(Number(req.params.id)));
});

// ---------- Lesson packs (איחוד סדרות) ----------
// A pack is just a deliberately-created filename-derived series: the merge
// renames the chosen files to "<pack> שיעור N" in the user's order. The undo
// route replays the returned mapping backwards.

const packDeps = {
  videosDir: VIDEOS_DIR,
  subtitlesDir: SUBTITLES_DIR,
  library,
  resync: () =>
    syncLibrary({ videosDir: VIDEOS_DIR, subtitlesDir: SUBTITLES_DIR, catalogPath: CATALOG_MD, force: true }),
};

app.post("/api/videos/merge", (req, res) => {
  const body = req.body || {};
  handle(res, () => mergePack({ ...packDeps, title: body.title, ids: body.ids }));
});

app.post("/api/videos/merge/undo", (req, res) => {
  const body = req.body || {};
  handle(res, () => undoMerge({ ...packDeps, renamed: body.renamed, repointed: body.repointed }));
});

app.post("/api/videos/order", (req, res) => {
  handle(res, () => reorderPack({ ...packDeps, series: req.body?.series, ids: req.body?.ids }));
});

// ---------- Playlists ----------
// A user-built watch list of lessons, addressed by uid so entries survive
// renames and trash/restore. Items and order live in SQLite (playlists.js).

app.get("/api/playlists", (req, res) => {
  library(); // items join on the lesson registry, so it has to be current
  res.set("Cache-Control", "no-store");
  handle(res, () => ({ playlists: listPlaylists() }));
});

app.post("/api/playlists", (req, res) => {
  library();
  handle(res, () => createPlaylist(req.body || {}));
});

// Accepts { title } to rename and/or { order: [uids] } to rewrite the ordering.
app.patch("/api/playlists/:id", (req, res) => {
  handle(res, () => updatePlaylist(Number(req.params.id), req.body || {}));
});

app.delete("/api/playlists/:id", (req, res) => {
  handle(res, () => deletePlaylist(Number(req.params.id)));
});

app.post("/api/playlists/:id/items", (req, res) => {
  library();
  handle(res, () => addItems(Number(req.params.id), (req.body || {}).uids));
});

app.delete("/api/playlists/:id/items/:uid", (req, res) => {
  handle(res, () => removeItem(Number(req.params.id), req.params.uid));
});

// Small key/value surface for the handful of preferences the schedule needs: the
// streak threshold, Israel vs diaspora, and whether onboarding has been done —
// plus which whisper model transcription should use.
function settingsPayload() {
  // device and computeType are never stored: they are derived from the hardware
  // every time, so moving the library to another PC cannot leave a stale "cuda".
  const choice = effectiveChoice(ROOT);
  return {
    onboarded: getSetting("onboarding.done") !== null,
    israel: getSetting("calendar.israel", "1") !== "0",
    streakThresholdSeconds: Number(getSetting("streak.threshold_seconds", "900")),
    transcribe: {
      auto: choice.auto,
      model: choice.model,
      device: choice.device,
      computeType: choice.computeType,
    },
  };
}

app.get("/api/settings", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => settingsPayload());
});

app.post("/api/settings", (req, res) => {
  const body = req.body || {};
  handle(res, () => {
    if (body.onboarded !== undefined) setSetting("onboarding.done", String(Date.now()));
    if (body.israel !== undefined) setSetting("calendar.israel", body.israel ? "1" : "0");
    if (body.streakThresholdSeconds !== undefined) {
      const n = Math.min(Math.max(parseInt(body.streakThresholdSeconds, 10) || 900, 60), 6 * 3600);
      setSetting("streak.threshold_seconds", String(n));
    }
    const transcribe = body.transcribe || {};
    if (transcribe.model !== undefined) {
      if (!findModel(transcribe.model)) throw new Error("מודל לא מוכר");
      setSetting("transcribe.model", transcribe.model);
    }
    if (transcribe.auto !== undefined) setSetting("transcribe.auto", transcribe.auto ? "1" : "0");
    return settingsPayload();
  });
});

// ---------- Transcription hardware ----------
// What this PC can run, which model auto picks for it, and what is on disk. The
// probes are cached per process (hardware does not change under a running
// server), so only ?refresh=1 pays for them again.

app.get("/api/hardware", (req, res) => {
  res.set("Cache-Control", "no-store");
  handle(res, () => buildReport({ root: ROOT, refresh: req.query.refresh === "1" }));
});

// Catalog ids carry a slash ("ivrit-ai/…"), so the client percent-encodes them
// into one segment; the two-segment form is accepted just as well for a raw id.
const MODEL_ROUTES = (suffix) => [`/api/hardware/models/:id${suffix}`, `/api/hardware/models/:org/:name${suffix}`];
const modelParam = (req) => (req.params.name ? `${req.params.org}/${req.params.name}` : req.params.id);

app.post(MODEL_ROUTES("/download"), (req, res) => {
  const model = findModel(modelParam(req));
  if (!model) return res.status(404).json({ error: "מודל לא מוכר" });
  handle(res, () => startModelDownload({ root: ROOT, scriptsDir: SCRIPTS_DIR, id: model.id }));
});

app.delete(MODEL_ROUTES(""), (req, res) => {
  const model = findModel(modelParam(req));
  if (!model) return res.status(404).json({ error: "מודל לא מוכר" });
  handle(res, () => {
    // Deleting the weights out from under a running job, or out from under the
    // next one, would only produce a confusing failure minutes later.
    if (getAllJobs().some((job) => job.status === "running" || job.status === "queued")) {
      throw new Error("יש תמלול פעיל כרגע — אי אפשר למחוק מודל באמצע");
    }
    if (effectiveChoice(ROOT).model === model.id) {
      throw new Error("זה המודל שהתמלול הבא ישתמש בו — בחר מודל אחר לפני המחיקה");
    }
    const bytes = removeCachedModel(model.id, hfCacheDir());
    console.log(`[hardware] removed cached model ${model.id} (${bytes} bytes freed)`);
    return { removed: true, bytes };
  });
});

// ---------- Managing lessons ----------

// Resolves :id to a real file in downloaded_videos, or answers 404 itself.
function requireMedia(req, res) {
  const name = safeMediaName(req.params.id);
  if (!name || !findVideo(name)) {
    res.status(404).json({ error: "not found" });
    return null;
  }
  return name;
}

function handle(res, fn) {
  try {
    res.json(fn());
  } catch (err) {
    // The client shows the Hebrew message; the terminal gets the English trail.
    console.warn(`[api] ${res.req?.method} ${res.req?.originalUrl} failed: ${err.message || err}`);
    res.status(400).json({ error: err.message || String(err) });
  }
}

app.delete("/api/transcript/:id", (req, res) => {
  const name = requireMedia(req, res);
  if (!name) return;
  handle(res, () => deleteTranscript({ subtitlesDir: SUBTITLES_DIR, name }));
});

app.post("/api/videos/:id/rename", (req, res) => {
  const name = requireMedia(req, res);
  if (!name) return;
  handle(res, () => {
    const result = renameVideo({
      videosDir: VIDEOS_DIR,
      subtitlesDir: SUBTITLES_DIR,
      name,
      title: (req.body && req.body.title) || "",
    });
    // Told directly rather than inferred on the next scan, so the lesson keeps its
    // uid — and its progress — across the rename.
    const uid = noteRenamed(name, result.id, req.body.title);
    return { ...result, uid };
  });
});

app.delete("/api/videos/:id", (req, res) => {
  const name = requireMedia(req, res);
  if (!name) return;
  handle(res, () => {
    const uid = uidForFilename(name);
    const result = trashVideo({
      root: ROOT, videosDir: VIDEOS_DIR, subtitlesDir: SUBTITLES_DIR, trashDir: TRASH_DIR, name, uid,
      title: lessonByUid(uid)?.title,
    });
    noteTrashed(name);
    return result;
  });
});

app.get("/api/trash", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(listTrash({ trashDir: TRASH_DIR }).map(entry => ({
    ...entry,
    title: lessonByUid(entry.uid)?.title || entry.title,
  })));
});

app.post("/api/trash/:entryId/restore", (req, res) => {
  handle(res, () => {
    const result = restoreTrash({ root: ROOT, trashDir: TRASH_DIR, entryId: req.params.entryId });
    // The lesson can come back as "X (2).mp4" when its old name was taken, so the
    // uid from the trash manifest is the only thing that reconnects its progress.
    noteRestored(result.uid, result.id);
    return result;
  });
});

app.delete("/api/trash/:entryId", (req, res) => {
  handle(res, () => purgeTrash({ trashDir: TRASH_DIR, entryId: req.params.entryId }));
});

app.delete("/api/trash", (req, res) => {
  handle(res, () => emptyTrash({ trashDir: TRASH_DIR }));
});

// Bulk version of DELETE /api/videos/:id — clears the whole local library in one
// go. Files move to .trash/ like any single delete, so the recycle bin can restore
// them; emptying the trash is what actually reclaims the disk space. Progress is
// deliberately left untouched, and now survives the round trip through the bin.
app.post("/api/videos/clear", (req, res) => {
  const trashed = [];
  const failed = [];
  let bytes = 0;

  for (const video of library().videos) {
    try {
      bytes += video.size;
      trashVideo({
        root: ROOT,
        videosDir: VIDEOS_DIR,
        subtitlesDir: SUBTITLES_DIR,
        trashDir: TRASH_DIR,
        name: video.id,
        uid: video.uid,
        title: video.title,
      });
      noteTrashed(video.id);
      trashed.push(video.id);
    } catch (err) {
      bytes -= video.size;
      failed.push({ id: video.id, error: err.message || String(err) });
    }
  }

  res.json({ trashed: trashed.length, failed, bytes });
});

// express.static streams Range requests natively, so seeking large mp4s works out of the box.
app.use("/videos", express.static(VIDEOS_DIR));
app.use("/subtitles", express.static(SUBTITLES_DIR));

if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
} else {
  console.warn(`No client build found at ${CLIENT_DIST} — run "pnpm build" first.`);
}

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Torah learning environment running at http://127.0.0.1:${PORT}`);
});
