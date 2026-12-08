import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import { existsSync } from "node:fs";

// One transcription runs at a time — the model is heavy to load and CPU-bound,
// so overlapping jobs would just fight each other for cores.
const jobs = new Map(); // videoId -> { status, progress, error, count }
const queue = [];
let active = null;
let activeChild = null; // the whisper process for `active`, so a cancel can reach it

function pythonBin(root) {
  const win = process.platform === "win32";
  const venv = path.join(root, win ? ".venv/Scripts/python.exe" : ".venv/bin/python3");
  return existsSync(venv) ? venv : win ? "python" : "python3";
}

export function getJob(videoId) {
  return jobs.get(videoId) || { status: "idle" };
}

// Everything the server knows about, running or settled — the client polls this
// one list so progress stays visible from any view (and after a page refresh).
export function getAllJobs() {
  return [...jobs.entries()].map(([id, job]) => ({ id, ...job }));
}

// Drops a job wherever it sits: still queued (never starts), running (whisper is
// killed — nothing is lost, the vtt/json are only written at the very end), or
// settled (the card is just forgotten).
export function cancelJob(videoId) {
  const job = jobs.get(videoId);
  if (!job) return { status: "idle" };

  const queued = queue.findIndex((t) => t.videoId === videoId);
  if (queued !== -1) queue.splice(queued, 1);

  if (active === videoId) {
    job.status = "cancelled";
    if (activeChild) {
      try { activeChild.kill("SIGTERM"); } catch {}
    }
    // The close handler advances the queue.
  }
  jobs.delete(videoId);
  return { ...job, removed: true };
}

// resolveChoice is called when the job STARTS, not here: a queue can sit for an
// hour, and the model the user picks in the meantime is the one they meant.
export function enqueueJob({ root, scriptsDir, videoId, videoPath, subtitlesDir, stem, resolveChoice }) {
  const existing = jobs.get(videoId);
  if (existing && (existing.status === "queued" || existing.status === "running")) {
    return existing;
  }

  const job = { status: "queued", progress: 0, error: null, model: null };
  jobs.set(videoId, job);
  queue.push({ root, scriptsDir, videoId, videoPath, subtitlesDir, stem, resolveChoice });
  processQueue();
  return job;
}

function processQueue() {
  if (active || queue.length === 0) return;
  const task = queue.shift();
  active = task.videoId;

  const job = jobs.get(task.videoId);
  job.status = "running";
  job.progress = 0;

  // A broken settings row must not stop a transcription — transcribe.py has its
  // own defaults, so the job simply runs the way it did before this existed.
  let choice = null;
  try {
    choice = task.resolveChoice ? task.resolveChoice() : null;
  } catch (err) {
    console.warn(`[transcribe] could not resolve the model, using the script default — ${err.message || err}`);
  }
  job.model = choice?.model || null;

  const where = choice ? `${choice.model} on ${choice.device}/${choice.computeType}` : "script default";
  console.log(`[transcribe] started: ${task.videoId} with ${where} (${queue.length} queued behind it)`);

  const bin = pythonBin(task.root);
  const args = [
    path.join(task.scriptsDir, "transcribe.py"),
    "--video", task.videoPath,
    "--out-dir", task.subtitlesDir,
    "--stem", task.stem,
  ];
  if (choice) {
    args.push("--model", choice.model, "--device", choice.device, "--compute-type", choice.computeType);
  }

  const child = spawn(bin, args, { cwd: task.root });
  activeChild = child;
  let lastErr = "";

  createInterface({ input: child.stdout }).on("line", (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === "progress" && event.duration) {
      job.progress = Math.min(100, Math.round((event.end / event.duration) * 100));
    } else if (event.type === "warning") {
      // e.g. a cuda load that fell back to the cpu — worth the log, not a failure.
      console.warn(`[transcribe] ${task.videoId}: ${event.message}`);
    } else if (event.type === "error") {
      job.error = event.message;
    } else if (event.type === "done") {
      job.progress = 100;
    }
  });

  child.stderr.on("data", (chunk) => {
    lastErr = chunk.toString().slice(-2000);
  });

  child.on("close", (code) => {
    activeChild = null;
    // A cancel kills the child mid-run; the nonzero exit that follows is expected.
    if (job.status === "cancelled") {
      active = null;
      processQueue();
      return;
    }
    if (code === 0 && !job.error) {
      job.status = "done";
      job.progress = 100;
      console.log(`[transcribe] done: ${task.videoId} -> ${task.subtitlesDir}`);
    } else {
      job.status = "error";
      job.error = job.error || lastErr || `transcribe.py exited with code ${code}`;
      console.warn(`[transcribe] failed: ${task.videoId} — ${job.error}`);
    }
    active = null;
    processQueue();
  });

  child.on("error", (err) => {
    activeChild = null;
    job.status = "error";
    job.error = err.message;
    active = null;
    processQueue();
  });
}
