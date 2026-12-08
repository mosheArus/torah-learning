import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib, srv, captionServer, logPath, serverEnv;
const sourceTitle = 'חולין — שיעור 14: "הקדמה" / יסודות_השחיטה 100%';
const requested = [];
before(async () => {
  lib = makeLibrary();
  captionServer = createServer((req, res) => {
    requested.push(req.url);
    if (req.url === "/blocked") { res.writeHead(429); res.end("rate limited"); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ events: [{ tStartMs: 42000, dDurationMs: 3000, segs: [{ utf8: "רעיון מרכזי בלימוד התורה" }] }] }));
  });
  await new Promise((resolve) => captionServer.listen(0, "127.0.0.1", resolve));
  const binDir = path.join(lib.root, "bin");
  mkdirSync(binDir);
  logPath = path.join(lib.root, "yt-dlp-calls.jsonl");
  // A deterministic stand-in at the subprocess boundary. The real download
  // queue, HTTP caption fetch, sidecar publishing, registry and FTS all run.
  writeFileSync(path.join(binDir, "yt-dlp"), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = args.at(-1);
const scenario = new URL(url).searchParams.get('v');
const metadata = args.includes('--dump-single-json');
fs.appendFileSync(process.env.CAPTION_TEST_LOG, JSON.stringify({ args, scenario, metadata }) + '\\n');
if (metadata) {
  if (scenario === 'cancel') { setInterval(() => {}, 1000); }
  else if (scenario === 'error') { console.error('YouTube unavailable'); process.exitCode = 1; }
  else {
    const make = route => [{ ext: 'json3', url: process.env.CAPTION_TEST_BASE + route }];
    const info = { duration: 60, subtitles: {}, automatic_captions: {} };
    if (!['auto','missing'].includes(scenario)) info.subtitles.he = make(scenario === 'fallback' ? '/blocked' : '/manual');
    if (['auto','fallback'].includes(scenario)) info.automatic_captions['he-orig'] = make('/auto');
    console.log(JSON.stringify(info));
  }
} else if (scenario === 'media-error') { console.error('Media unavailable'); process.exitCode = 1; }
else {
  (async () => {
  if (scenario === 'progress' && args.includes('--progress')) {
    const pause = () => new Promise(resolve => setTimeout(resolve, 180));
    await pause();
    for (const [pct, vcodec, acodec, stream] of [[20,'h264','none',process.stdout],[80,'h264','none',process.stderr],[10,'none','aac',process.stderr],[65,'none','aac',process.stdout],[null,'none','aac',process.stdout]]) {
      const line = '[torah-progress] ' + JSON.stringify({ transfer: { status: 'downloading', downloaded_bytes: pct ?? 90, total_bytes: pct === null ? undefined : 100 }, vcodec, acodec }) + '\\n';
      stream.write(line.slice(0, 30));
      await new Promise(resolve => setTimeout(resolve, 5));
      stream.write(line.slice(30));
      await pause();
    }
    process.stdout.write('[torah-progress] malformed\\n');
    process.stderr.write('[torah-processing] Merger\\n');
    await pause();
  }
  const template = args[args.indexOf('-o') + 1];
  const file = template.replace(/%%/g, '%').replace('%(ext)s', 'mp4').replace('%(title)s', 'fixture');
  fs.writeFileSync(file, 'test media');
  if (args.some(arg => arg.startsWith('after_move:[torah-metadata]'))) {
    console.log('[torah-metadata] ' + JSON.stringify({ title: ${JSON.stringify(sourceTitle)}, url }));
  }
  // Split UTF-8 and the pathname across chunks, like a real subprocess can.
  const bytes = Buffer.from(file + '\\n');
  process.stdout.write(bytes.subarray(0, bytes.length - 9));
  setTimeout(() => process.stdout.write(bytes.subarray(bytes.length - 9)), 5);
  })();
}
`, { mode: 0o755 });
  serverEnv = {
    PATH: binDir + path.delimiter + process.env.PATH,
    CAPTION_TEST_LOG: logPath,
    CAPTION_TEST_BASE: `http://127.0.0.1:${captionServer.address().port}`,
  };
  srv = await startServer(lib.root, serverEnv);
});
after(async () => {
  await srv?.stop();
  await new Promise((resolve) => captionServer.close(resolve));
  lib?.cleanup();
});

async function settled(jobId) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const job = (await srv.get(`/api/download/${jobId}`)).body;
    if (["done", "error", "cancelled"].includes(job.status)) return job;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("download did not settle");
}
async function download(scenario, title = `שיעור ${scenario}`) {
  const res = await srv.send("POST", "/api/download", { items: [{ url: `https://www.youtube.com/watch?v=${scenario}`, title }] });
  assert.equal(res.status, 200);
  return settled(res.body.jobs[0].jobId);
}

test("YouTube download imports creator captions under the final unique filename, playable and searchable immediately", async () => {
  const first = await download("manual", "שיעור 100%");
  assert.equal(first.status, "done");
  assert.equal(first.captionStatus, "manual");
  const second = await download("manual", "שיעור 100%");
  assert.equal(second.status, "done", second.error);
  assert.equal(second.filename, "שיעור 100% (2).mp4");
  const video = (await srv.get("/api/videos")).body.find((v) => v.id === second.filename);
  assert.equal(video.hasSubtitles, true);
  const transcript = (await srv.get(`/api/transcript/${encodeURIComponent(video.id)}`)).body;
  assert.equal(transcript.source.provider, "youtube");
  assert.equal(transcript.source.kind, "manual");
  assert.equal(transcript.segments[0].start, 42);
  const hits = (await srv.get(`/api/search/transcripts?q=${encodeURIComponent("רעיון מרכזי")}`)).body.lessons;
  assert.ok(hits.some((hit) => hit.id === video.id && hit.matches[0].start === 42));
  assert.deepEqual((await srv.get("/api/transcribe")).body.jobs, [], "import must not start Whisper");
  assert.ok(requested.every((url) => url === "/manual"));
});

test("automatic Hebrew is imported when creator captions are absent or fetching them fails", async () => {
  for (const scenario of ["auto", "fallback"]) {
    const job = await download(scenario);
    assert.equal(job.status, "done");
    assert.equal(job.captionStatus, "automatic");
    const transcript = (await srv.get(`/api/transcript/${encodeURIComponent(job.filename)}`)).body;
    assert.equal(transcript.source.kind, "automatic");
  }
});

test("missing or blocked captions do not fail the video or launch local transcription", async () => {
  for (const [scenario, expected] of [["missing", "unavailable"], ["error", "failed"]]) {
    const job = await download(scenario);
    assert.equal(job.status, "done");
    assert.equal(job.captionStatus, expected);
    assert.equal(existsSync(path.join(lib.root, "subtitles", path.parse(job.filename).name + ".vtt")), false);
  }
  assert.deepEqual((await srv.get("/api/transcribe")).body.jobs, []);
});

test("media failure does not publish orphan transcripts", async () => {
  const before = readdirSync(path.join(lib.root, "subtitles"));
  const job = await download("media-error");
  assert.equal(job.status, "error");
  assert.deepEqual(readdirSync(path.join(lib.root, "subtitles")), before);
});

test("cancel during caption lookup stops the child and frees the download queue", async () => {
  const res = await srv.send("POST", "/api/download", { url: "https://youtube.com/watch?v=cancel", title: "ביטול" });
  const deadline = Date.now() + 5000;
  while (!readFileSync(logPath, "utf8").includes('"scenario":"cancel"')) {
    assert.ok(Date.now() < deadline);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await srv.send("DELETE", `/api/download/${res.body.jobId}`);
  assert.equal((await settled(res.body.jobId)).status, "cancelled");
  assert.equal((await download("missing", "אחרי ביטול")).status, "done");
  const calls = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
  assert.ok(!calls.some((call) => call.scenario === "cancel" && !call.metadata));
});

test("non-YouTube downloads keep the existing flow without a caption lookup", async () => {
  const before = readFileSync(logPath, "utf8").trim().split("\n").length;
  const res = await srv.send("POST", "/api/download", { url: "https://example.com/lesson", title: "מקור אחר" });
  const job = await settled(res.body.jobId);
  assert.equal(job.status, "done");
  assert.equal(job.captionStatus, undefined);
  const calls = readFileSync(logPath, "utf8").trim().split("\n").slice(before).map(JSON.parse);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].metadata, false);
});

test("download reports live video/audio percentages on both streams, then finishes without claiming 100% early", async () => {
  const res = await srv.send("POST", "/api/download", { items: [{ url: "https://example.com/lesson?v=progress", title: "התקדמות" }] });
  const snapshots = [];
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const job = (await srv.get(`/api/download/${res.body.jobs[0].jobId}`)).body;
    snapshots.push(job);
    if (["done", "error"].includes(job.status)) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(snapshots.at(-1).status, "done");
  assert.equal(snapshots.at(-1).progress, 100);
  assert.equal(snapshots.at(-1).filename, "התקדמות.mp4");
  assert.ok(snapshots.some(job => job.phase === "preparing" && !job.progressKnown));
  for (const [progress, mediaKind] of [[20, "video"], [80, "video"], [10, "audio"], [65, "audio"]]) {
    assert.ok(snapshots.some(job => job.phase === "media" && job.progressKnown && job.progress === progress && job.mediaKind === mediaKind), `${mediaKind} ${progress}% missing`);
  }
  assert.ok(snapshots.some(job => job.phase === "media" && !job.progressKnown));
  assert.ok(snapshots.some(job => job.phase === "processing" && job.status === "running"));
  assert.ok(snapshots.filter(job => job.status !== "done").every(job => job.progress < 100));
});

test("a numbered series download retains its descriptive video title across library rescans", async () => {
  const res = await srv.send("POST", "/api/download", { items: [{ url: "https://youtube.com/watch?v=manual", title: "סדרת לימוד שיעור 1", displayTitle: "משמעות התפילה" }] });
  const job = await settled(res.body.jobs[0].jobId);
  assert.equal(job.status, "done");
  const video = (await srv.get("/api/videos")).body.find(v => v.id === job.filename);
  assert.equal(video.series, "סדרת לימוד");
  assert.equal(video.title, "משמעות התפילה");
  // Changing the directory forces a scan; metadata must remain pinned by uid.
  writeFileSync(path.join(lib.root, "downloaded_videos", "סריקה.mp4"), "scan fixture");
  assert.equal((await srv.get("/api/videos")).body.find(v => v.uid === video.uid).title, "משמעות התפילה");
});

test("the download itself supplies the title without a browser preview, across every lesson consumer", async () => {
  const url = "https://youtube.com/watch?v=missing";
  // No preview/display title: this is a submission made while title resolution
  // is still pending in the browser. Only the storage filename is numbered.
  const response = await srv.send("POST", "/api/download", {
    items: [{ url, title: "", filenameTitle: "חולין השלמה שיעור 14" }],
  });
  const job = await settled(response.body.jobs[0].jobId);
  assert.equal(job.status, "done");
  assert.equal(job.title, sourceTitle);
  assert.equal(job.filename, "חולין השלמה שיעור 14.mp4");
  let video = (await srv.get("/api/videos")).body.find(v => v.id === job.filename);
  const uid = video.uid;
  assert.equal(video.title, sourceTitle);
  assert.equal(video.sourceTitle, sourceTitle);
  assert.equal(video.sourceUrl, url);

  const pl = (await srv.send("POST", "/api/playlists", { title: "כותרות", uids: [uid] })).body;
  await srv.send("POST", "/api/notes", { uid, text: "לבדיקת השם", atSec: 0 });
  await srv.send("POST", "/api/schedule/pin", { uid, date: "2026-09-15" });

  const checkTitles = async (expected) => {
    const videos = (await srv.get("/api/videos")).body;
    video = videos.find(v => v.uid === uid);
    assert.equal(video.title, expected);
    assert.equal(video.sourceTitle, sourceTitle);
    assert.equal(video.sourceUrl, url);
    const playlist = (await srv.get("/api/playlists")).body.playlists.find(p => p.playlistId === pl.playlistId);
    assert.equal(playlist.items.find(it => it.uid === uid).title, expected);
    const notes = (await srv.get("/api/notes")).body.notes;
    assert.equal(notes.find(n => n.uid === uid).lesson.title, expected);
    const plan = (await srv.get("/api/schedule?from=2026-09-15&to=2026-09-15")).body;
    assert.equal(plan.days[0].items.find(it => it.uid === uid).title, expected);
  };
  await checkTitles(sourceTitle);

  const merged = await srv.send("POST", "/api/videos/merge", {
    title: "חבילה חדשה", ids: [video.id, lib.lessons[0]],
  });
  assert.equal(merged.status, 200);
  await checkTitles(sourceTitle);
  const ids = merged.body.renamed.map(item => item.to).reverse();
  assert.equal((await srv.send("POST", "/api/videos/order", { series: "חבילה חדשה", ids })).status, 200);
  await checkTitles(sourceTitle);

  await srv.stop();
  srv = await startServer(lib.root, serverEnv);
  await checkTitles(sourceTitle);

  const newTitle = 'חולין — "שם מתוקן": פרק א / ב';
  assert.equal((await srv.send("POST", `/api/videos/${encodeURIComponent(video.id)}/rename`, { title: newTitle })).status, 200);
  await checkTitles(newTitle);
  const trashed = (await srv.send("DELETE", `/api/videos/${encodeURIComponent(video.id)}`)).body;
  assert.equal(trashed.title, newTitle);
  assert.equal((await srv.get("/api/trash")).body.find(it => it.entryId === trashed.entryId).title, newTitle);
  assert.equal((await srv.send("POST", `/api/trash/${trashed.entryId}/restore`)).status, 200);
  await checkTitles(newTitle);
});

test("single-link and batch-link imports both register the source title; an explicit title remains authoritative", async () => {
  for (const payload of [
    { url: "https://example.com/single", filenameTitle: "יחיד" },
    { urls: ["https://example.com/batch"] },
    { url: "https://example.com/custom", title: 'כותרת "אישית" / נשמרת' },
  ]) {
    const response = await srv.send("POST", "/api/download", payload);
    const job = await settled(response.body.jobId || response.body.jobs[0].jobId);
    assert.equal(job.status, "done");
    const video = (await srv.get("/api/videos")).body.find(v => v.id === job.filename);
    assert.equal(video.title, payload.title || sourceTitle);
    assert.equal(video.sourceTitle, sourceTitle);
    assert.equal(video.sourceUrl, payload.url || payload.urls[0]);
  }
});
