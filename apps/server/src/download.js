import { spawn } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInterface } from "node:readline";
import { isYouTubeUrl, fetchYouTubeTranscript, saveYouTubeTranscript } from "./youtubeCaptions.js";

// One download runs at a time, same reasoning as transcribeJobs.js: keep it simple
// and avoid several big transfers/yt-dlp processes fighting for bandwidth at once.
const jobs = new Map(); // jobId -> { status, progress, error, filename }
// jobId -> abort function for the job that is running right now. Kept out of `jobs`
// so nothing here leaks into the JSON the client polls.
const controls = new Map();
const queue = [];
let active = null;

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; torah-learning-archiver)" };
const ENTITIES = { amp: "&", quot: '"', "#039": "'", apos: "'", lt: "<", gt: ">" };

function decodeEntities(s) {
  return s.replace(/&(#039|amp|quot|apos|lt|gt);/g, (_, name) => ENTITIES[name]);
}

function sanitizeFilename(name) {
  return name
    .replace(/[/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function uniqueDestPath(dir, stem, ext) {
  let candidate = path.join(dir, `${stem}.${ext}`);
  let n = 2;
  while (existsSync(candidate)) {
    candidate = path.join(dir, `${stem} (${n}).${ext}`);
    n++;
  }
  return candidate;
}

// A name typed in the UI arrives without an extension, and yt-dlp picks the
// container itself — so uniqueness has to be checked across every container it
// might land in rather than against one path.
const MEDIA_EXTS = ["mp4", "mp3", "m4a", "webm", "mkv"];

function uniqueStem(dir, stem) {
  const taken = (s) => MEDIA_EXTS.some((ext) => existsSync(path.join(dir, `${s}.${ext}`)));
  if (!taken(stem)) return stem;
  let n = 2;
  while (taken(`${stem} (${n})`)) n++;
  return `${stem} (${n})`;
}

function detectSource(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host === "manitou.org.il" || host.endsWith(".manitou.org.il")) return "manitou";
  } catch {
    return "invalid";
  }
  return "ytdlp";
}

export function getDownloadJob(jobId) {
  return jobs.get(jobId) || { status: "idle" };
}

export function enqueueDownload({ videosDir, subtitlesDir = path.join(path.dirname(videosDir), "subtitles"), url, title, displayTitle, filenameTitle, onDownloaded }) {
  const source = detectSource(url);
  if (source === "invalid") {
    const job = { status: "error", progress: 0, error: "קישור לא תקין" };
    return { jobId: randomUUID(), ...job };
  }

  const jobId = randomUUID();
  const preferredTitle = String(displayTitle || title || "").trim();
  const job = { status: "queued", progress: 0, error: null, filename: null, source, title: preferredTitle };
  jobs.set(jobId, job);
  // The name the user typed (or accepted) in the staging tray becomes the
  // filename verbatim; without one each downloader falls back to its own title.
  queue.push({ jobId, videosDir, subtitlesDir, url, source, onDownloaded, preferredTitle, stem: sanitizeFilename(String(filenameTitle || title || "")) || null });
  processQueue();
  return { jobId, ...job };
}

// Drops a job wherever it currently sits: still queued (never starts), running
// (transfer torn down), or already finished (just forgotten). Returns the final job.
export function cancelDownload(jobId) {
  const job = jobs.get(jobId);
  if (!job) return { status: "idle" };

  if (job.status === "done" || job.status === "error" || job.status === "cancelled") {
    jobs.delete(jobId);
    return { ...job, removed: true };
  }

  const queued = queue.findIndex((t) => t.jobId === jobId);
  if (queued !== -1) queue.splice(queued, 1);

  job.status = "cancelled";
  const abort = controls.get(jobId);
  if (abort) {
    controls.delete(jobId);
    try { abort(); } catch {}
  }
  return { ...job };
}

function processQueue() {
  if (active || queue.length === 0) return;
  const task = queue.shift();
  active = task.jobId;
  const job = jobs.get(task.jobId);
  job.status = "running";
  console.log(`[download] started: ${task.url} (${task.source})`);

  const register = (abort) => controls.set(task.jobId, abort);
  runDownload(task, job, register)
    .then((result) => {
      if (job.status === "cancelled") return;
      const metadata = { ...result, title: task.preferredTitle || result.sourceTitle, sourceUrl: result.sourceUrl || task.url };
      const registered = task.onDownloaded?.(metadata);
      job.title = registered?.title || metadata.title || result.filename;
      job.status = "done";
      job.progress = 100;
      job.filename = result.filename;
      console.log(`[download] done: ${result.filename}`);
    })
    .catch((err) => {
      // A cancel tears the transfer down mid-flight, so the rejection it causes is
      // expected — keep the cancelled status instead of reporting it as a failure.
      if (job.status === "cancelled") return;
      job.status = "error";
      job.error = err.message || String(err);
      console.warn(`[download] failed: ${task.url} — ${job.error}`);
    })
    .finally(() => {
      controls.delete(task.jobId);
      if (job.status === "cancelled") sweepPartials(task.videosDir);
      active = null;
      processQueue();
    });
}

async function runDownload(task, job, register) {
  let transcript = null;
  if (isYouTubeUrl(task.url)) {
    const controller = new AbortController();
    register(() => controller.abort());
    job.phase = "captions";
    try {
      transcript = await fetchYouTubeTranscript(task.url, { signal: controller.signal });
      job.captionStatus = transcript ? "found" : "unavailable";
    } catch {
      // Rate limiting, missing captions and malformed captions leave the video
      // download usable. Local transcription remains an explicit player action.
      job.captionStatus = "failed";
    }
    if (job.status === "cancelled") throw new Error("Download cancelled");
  }
  job.phase = "preparing";
  job.progressKnown = false;
  const runner = task.source === "manitou" ? runManitouDownload : runYtDlpDownload;
  const result = await runner(task.url, task.videosDir, job, register, task.stem);
  if (job.status === "cancelled") throw new Error("Download cancelled");
  if (transcript) {
    try {
      job.captionStatus = saveYouTubeTranscript(task.subtitlesDir, result.filename, transcript) ? transcript.source.kind : "existing";
    } catch {
      job.captionStatus = "failed";
    }
  }
  return result;
}

// yt-dlp leaves *.part / *.ytdl behind when it is killed mid-transfer. Only one
// download ever runs at a time, so anything left over belongs to the job that was
// just cancelled and is safe to drop.
function sweepPartials(videosDir) {
  try {
    for (const name of readdirSync(videosDir)) {
      if (/\.(part|ytdl)$/i.test(name) || /\.part-Frag\d+$/i.test(name)) {
        rmSync(path.join(videosDir, name), { force: true });
      }
    }
  } catch {}
}

// ---------- Manitou (manitou.org.il) ----------
// The site's article pages link the raw mp3/mp4 directly (Joomla "docman" files) —
// no player API, so we just scrape the media URL out of the page HTML.

async function fetchManitouMediaUrl(pageUrl, signal) {
  const res = await fetch(pageUrl, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(`העמוד החזיר שגיאה ${res.status}`);
  const html = await res.text();

  // The audio pages render a wavesurfer player that carries the file in data-url;
  // only the rarer plain-link pages use href/src, so both spellings must be tried.
  const attrMatch = html.match(/(?:href|src|data-src|data-url)="([^"]+\.(?:mp3|mp4))"/i);
  const mediaPath = attrMatch ? attrMatch[1] : (html.match(/[\w./-]+\.(?:mp3|mp4)/i) || [])[0];
  if (!mediaPath) throw new Error("לא נמצא קובץ שמע/וידאו בעמוד הזה (אולי זהו עמוד טקסט/ספר)");

  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  const rawTitle = titleMatch ? decodeEntities(titleMatch[1]).trim() : "";
  const title = rawTitle.split(" - מכון מניטו")[0].trim();

  return { mediaUrl: new URL(mediaPath, pageUrl).href, title };
}

async function downloadToFile(mediaUrl, destPath, onProgress, signal) {
  const res = await fetch(mediaUrl, { headers: HEADERS, signal });
  if (!res.ok || !res.body) throw new Error(`הורדת הקובץ נכשלה (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  let received = 0;

  const nodeStream = Readable.fromWeb(res.body);
  nodeStream.on("data", (chunk) => {
    received += chunk.length;
    onProgress(total ? Math.min(99, Math.round((received / total) * 100)) : null);
  });

  // pipeline (not pipe) so aborting the fetch also tears down the file handle
  // instead of leaving it open on a half-written file.
  await pipeline(nodeStream, createWriteStream(destPath));
}

async function runManitouDownload(url, videosDir, job, register, chosenStem) {
  const controller = new AbortController();
  register(() => controller.abort());

  const { mediaUrl, title } = await fetchManitouMediaUrl(url, controller.signal);
  const ext = mediaUrl.split(".").pop().split(/[?#]/)[0].toLowerCase();
  const stem =
    chosenStem || sanitizeFilename(title) || sanitizeFilename(new URL(url).pathname.split("/").pop());
  const dest = uniqueDestPath(videosDir, stem, ext);

  try {
    await downloadToFile(mediaUrl, dest, (pct) => {
      job.phase = "media";
      job.progressKnown = pct !== null;
      job.progress = pct ?? 0;
    }, controller.signal);
  } catch (err) {
    // uniqueDestPath only ever picks a name nothing else owns, so the half-written
    // file is ours to remove — otherwise a cancel would leave it in the library.
    try { rmSync(dest, { force: true }); } catch {}
    throw err;
  }

  return { filename: path.basename(dest), sourceTitle: title, sourceUrl: url };
}

// ---------- Anything else: yt-dlp (YouTube and whatever else it supports) ----------

function runYtDlpDownload(url, videosDir, job, register, chosenStem) {
  return new Promise((resolve, reject) => {
    // A chosen name goes into the output template literally, so % (the template's
    // own escape) has to be doubled — and --restrict-filenames has to go, since it
    // would transliterate the Hebrew the user just typed back into ASCII.
    const template = chosenStem
      ? path.join(videosDir, `${uniqueStem(videosDir, chosenStem).replace(/%/g, "%%")}.%(ext)s`)
      : path.join(videosDir, "%(title)s.%(ext)s");
    const args = [
      "-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/best",
      "--merge-output-format", "mp4",
      ...(isYouTubeUrl(url) ? ["--no-playlist", "--playlist-items", "1", "--no-write-subs", "--no-write-auto-subs"] : []),
      "-o", template,
      "--no-overwrites",
      ...(chosenStem ? [] : ["--restrict-filenames"]),
      "--newline",
      // --print implies --quiet, which otherwise suppresses ALL progress.
      "--progress",
      "--progress-delta", "0.5",
      "--progress-template", 'download:[torah-progress] {"transfer":%(progress)j,"vcodec":%(info.vcodec|"unknown")j,"acodec":%(info.acodec|"unknown")j}',
      "--progress-template", "postprocess:[torah-processing] %(progress.postprocessor)s",
      "--print", 'after_move:[torah-metadata] {"title":%(title)j,"url":%(webpage_url)j}',
      "--print", "after_move:filepath",
      "--", url,
    ];
    const child = spawn("yt-dlp", args);
    register(() => child.kill("SIGTERM"));
    let resultPath = null;
    let sourceTitle = null;
    let sourceUrl = url;
    let lastErr = "";

    const readLine = (line, isStdout) => {
      if (job.status === "cancelled") return;
      if (line.startsWith("[torah-metadata] ")) {
        try {
          const metadata = JSON.parse(line.slice("[torah-metadata] ".length));
          sourceTitle = typeof metadata.title === "string" ? metadata.title.trim() : null;
          if (typeof metadata.url === "string" && /^https?:\/\//.test(metadata.url)) sourceUrl = metadata.url;
          if (!job.title) job.title = sourceTitle || "";
        } catch { /* Invalid metadata must not discard a successfully downloaded file. */ }
      } else if (line.startsWith("[torah-progress] ")) {
        try {
          const { transfer, vcodec, acodec } = JSON.parse(line.slice("[torah-progress] ".length));
          const total = transfer.total_bytes || transfer.total_bytes_estimate;
          const received = transfer.downloaded_bytes;
          job.phase = transfer.status === "finished" ? "processing" : "media";
          // Video and audio are separate transfers. Label each one's percentage
          // instead of freezing at 99% for the entire audio download.
          job.mediaKind = vcodec === "none" ? "audio" : acodec === "none" ? "video" : "file";
          job.progressKnown = Number.isFinite(total) && total > 0 && Number.isFinite(received) && received >= 0;
          job.progress = job.progressKnown ? Math.min(99, Math.round(received / total * 100)) : 0;
        } catch { /* A malformed progress record must not break the download. */ }
      } else if (line.startsWith("[torah-processing]")) {
        if (job.phase === "media") job.phase = "processing";
      } else if (isStdout && line.trim() && !line.startsWith("[") && !line.startsWith("ERROR")) {
        resultPath = line.trim();
      } else if (!isStdout && line.trim()) {
        lastErr = (lastErr + "\n" + line).slice(-2000).trim();
      }
    };

    // yt-dlp can send progress to either stream. readline also handles split
    // records and split UTF-8 characters without corrupting the final filename.
    createInterface({ input: child.stdout }).on("line", (line) => readLine(line, true));
    createInterface({ input: child.stderr }).on("line", (line) => readLine(line, false));

    child.on("close", (code) => {
      if (code === 0 && resultPath) resolve({ filename: path.basename(resultPath), sourceTitle, sourceUrl });
      else reject(new Error(lastErr || `yt-dlp הסתיים עם קוד ${code}`));
    });

    child.on("error", (err) => reject(err));
  });
}

// ---------- "What is this link?" ----------
// The staging tray asks this the moment a link is pasted, so the name it is about
// to be filed under can be shown — and corrected — before any bytes move.

export async function resolveTitle(url) {
  const source = detectSource(url);
  if (source === "invalid") throw new Error("קישור לא תקין");
  const title = source === "manitou" ? await manitouTitle(url) : await ytDlpTitle(url);
  return { source, title };
}

async function manitouTitle(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: controller.signal });
    if (!res.ok) throw new Error(`העמוד החזיר שגיאה ${res.status}`);
    const html = await res.text();
    const match = html.match(/<title>([^<]*)<\/title>/i);
    const raw = match ? decodeEntities(match[1]).trim() : "";
    // A gated lesson answers 200 with the login page, so the title is the only
    // tell that this link will never download without the user's own cookies.
    if (/^התחבר/.test(raw)) throw new Error("העמוד נעול מאחורי התחברות לאתר מניטו");
    if (!raw) throw new Error("לא נמצאה כותרת בעמוד");
    return raw.split(" - מכון מניטו")[0].trim();
  } finally {
    clearTimeout(timer);
  }
}

function ytDlpTitle(url) {
  return new Promise((resolve, reject) => {
    // -I 1 keeps a playlist link from enumerating hundreds of entries just to
    // answer with a name; --skip-download means nothing is fetched yet.
    const child = spawn("yt-dlp", ["--skip-download", "--no-warnings", "-I", "1", "--print", "%(title)s", url]);
    const timer = setTimeout(() => child.kill("SIGKILL"), 25000);
    let out = "";
    let lastErr = "";

    child.stdout.on("data", (chunk) => { out += chunk.toString(); });
    child.stderr.on("data", (chunk) => { lastErr = chunk.toString().slice(-500).trim(); });
    child.on("close", () => {
      clearTimeout(timer);
      const title = out.split("\n").map((l) => l.trim()).filter(Boolean)[0];
      if (title) resolve(title);
      // yt-dlp prefixes its reason with "ERROR: [extractor] id:"; the reason alone
      // is the only part worth putting next to a name field.
      else reject(new Error(lastErr.replace(/^ERROR:\s*(\[[^\]]+\]\s*[^:]*:\s*)?/, "") || "לא הצלחתי לזהות את שם השיעור"));
    });
    child.on("error", () => {
      clearTimeout(timer);
      reject(new Error("yt-dlp לא זמין"));
    });
  });
}
