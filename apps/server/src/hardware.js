// What this PC can actually run, and which whisper model it should use.
//
// The transcription engine (faster-whisper on CTranslate2) only knows CPU and
// CUDA — Apple's GPU is not an option — so "which model" comes down to three
// numbers: RAM, core count, and NVIDIA VRAM when there is any. Everything below
// is split into probes (impure, cached per process) and rules (pure, unit-tested),
// because the rules are the part that has to be arguable without a machine.

import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync, readdirSync, lstatSync, statSync, rmSync } from "node:fs";
import { getSetting } from "./db.js";

const GB = 1024 ** 3;

// ---------- The catalog ----------
// Three tiers, ordered best-first. sizeBytes is the download (sum of the repo
// files); minMemoryBytes is RAM on a CPU run, cudaMinVramBytes is VRAM on a GPU.

export const MODELS = [
  {
    id: "ivrit-ai/whisper-large-v3-ct2",
    tier: "accurate",
    name: "מדויק",
    label: "Whisper large-v3 · ivrit-ai",
    description: "הדיוק הגבוה ביותר בעברית. איטי פי 3 בערך מהמאוזן — משתלם בעיקר עם כרטיס מסך NVIDIA.",
    hebrewTuned: true,
    sizeBytes: 3_090_836_850,
    minMemoryBytes: 8 * GB,
    cudaMinVramBytes: 6 * GB,
  },
  {
    id: "ivrit-ai/whisper-large-v3-turbo-ct2",
    tier: "balanced",
    name: "מאוזן",
    label: "Whisper large-v3 turbo · ivrit-ai",
    description: "כמעט אותו דיוק בעברית, במהירות גבוהה בהרבה. הבחירה הנכונה לרוב המחשבים.",
    hebrewTuned: true,
    sizeBytes: 1_623_666_540,
    minMemoryBytes: 6 * GB,
    cudaMinVramBytes: 4 * GB,
  },
  {
    id: "Systran/faster-whisper-small",
    tier: "light",
    name: "קל",
    label: "Whisper small · כללי",
    description: "קטן ומהיר, אבל לא מכוון לעברית — עלולות להיות שגיאות במונחים תורניים. רק למחשבים חלשים.",
    hebrewTuned: false,
    sizeBytes: 485_217_847,
    minMemoryBytes: 2 * GB,
    cudaMinVramBytes: 2 * GB,
  },
];

// What transcribe.py used to hard-code, and still the fallback whenever a stored
// setting points at a model that is no longer in the catalog.
export const DEFAULT_MODEL = "ivrit-ai/whisper-large-v3-turbo-ct2";

export function findModel(id) {
  return MODELS.find((m) => m.id === id) || null;
}

// ---------- Probes ----------

// Every platform probe is best-effort: a missing tool, a hardened machine or a
// slow GPU query degrades to null, it never takes the report down. A nonzero exit
// still carries usable stdout (sysctl prints what it knows before complaining
// about a key that does not exist on this Mac), so the catch keeps it.
function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { timeout: 4000, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (err) {
    return typeof err?.stdout === "string" && err.stdout.trim() ? err.stdout : null;
  }
}

const toInt = (v) => {
  const n = parseInt(String(v ?? "").trim(), 10);
  return Number.isFinite(n) ? n : null;
};

function vendorOf(text) {
  const s = String(text || "").toLowerCase();
  if (s.includes("apple")) return "apple";
  if (s.includes("nvidia") || s.includes("geforce") || s.includes("quadro") || s.includes("tesla")) return "nvidia";
  if (s.includes("amd") || s.includes("radeon") || s.includes("ati ")) return "amd";
  if (s.includes("intel")) return "intel";
  return "other";
}

// "8 GB" / "1536 MB" — how system_profiler reports discrete VRAM.
function parseSize(text) {
  const m = /(\d+(?:\.\d+)?)\s*(gb|mb)/i.exec(String(text || ""));
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2].toLowerCase() === "gb" ? GB : 1024 ** 2));
}

function darwinExtras(machine) {
  const sysctl = run("sysctl", ["-n", "machdep.cpu.brand_string", "hw.physicalcpu", "hw.perflevel0.physicalcpu"]);
  if (sysctl) {
    // Matched by shape rather than by position: an Intel Mac has no perflevel0
    // key, so the third line is simply absent.
    const lines = sysctl.trim().split("\n").map((l) => l.trim()).filter(Boolean);
    const numbers = lines.filter((l) => /^\d+$/.test(l)).map(Number);
    const brand = lines.find((l) => !/^\d+$/.test(l));
    if (brand) machine.cpu = brand;
    machine.physicalCores = numbers[0] ?? null;
    machine.performanceCores = machine.appleSilicon ? numbers[1] ?? null : null;
  }

  const raw = run("system_profiler", ["SPDisplaysDataType", "-json"]);
  if (!raw) return;
  try {
    const list = JSON.parse(raw).SPDisplaysDataType || [];
    const entry = list.find((e) => e.sppci_device_type === "spdisplays_gpu") || list[0];
    if (!entry) return;
    const name = entry.sppci_model || entry._name || "GPU";
    const vendorText = entry.sppci_vendor || entry.spdisplays_vendor || name;
    const vendor = /apple/i.test(vendorText) ? "apple" : vendorOf(vendorText);
    // Apple's GPU shares system memory and CTranslate2 cannot target Metal, so
    // there is no VRAM number worth reporting — only a discrete card gets one.
    const vramBytes = vendor === "apple" ? null : parseSize(entry.spdisplays_vram || entry.spdisplays_vram_shared);
    machine.gpu = { name, vendor, vramBytes, cores: toInt(entry.sppci_cores) };
  } catch {
    // Malformed JSON from system_profiler is not worth a failed report.
  }
}

function nvidiaExtras(machine) {
  const out = run("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]);
  if (!out) return false;
  const line = out.trim().split("\n")[0];
  if (!line) return false;
  const [name, mib] = line.split(",").map((s) => s.trim());
  if (!name) return false;
  const mem = toInt(mib);
  machine.gpu = { name, vendor: "nvidia", vramBytes: mem === null ? null : mem * 1024 ** 2, cores: null };
  return true;
}

function windowsExtras(machine) {
  if (nvidiaExtras(machine)) return;
  const out = run("powershell", [
    "-NoProfile",
    "-Command",
    "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json",
  ]);
  if (!out) return;
  try {
    const parsed = JSON.parse(out);
    const entry = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!entry?.Name) return;
    const ram = toInt(entry.AdapterRAM);
    machine.gpu = { name: entry.Name, vendor: vendorOf(entry.Name), vramBytes: ram && ram > 0 ? ram : null, cores: null };
  } catch {}
}

function linuxExtras(machine) {
  // lscpu knows the difference between cores and hyperthreads; os.cpus() does not.
  // One line per logical cpu, so the distinct core ids are the physical cores.
  const lscpu = run("lscpu", ["-p=core"]);
  if (lscpu) {
    const ids = new Set(lscpu.split("\n").map((l) => l.trim()).filter((l) => /^\d+$/.test(l)));
    if (ids.size) machine.physicalCores = ids.size;
  }
  if (nvidiaExtras(machine)) return;
  const out = run("lspci", []);
  if (!out) return;
  const line = out.split("\n").find((l) => /VGA compatible controller|3D controller/i.test(l));
  if (!line) return;
  const name = (line.split(":").slice(2).join(":") || line).trim();
  // No VRAM without nvidia-smi: lspci names the card but never its memory.
  machine.gpu = { name, vendor: vendorOf(name), vramBytes: null, cores: null };
}

// Never throws: whatever could not be discovered stays null.
export function probeMachine() {
  const cpus = os.cpus() || [];
  const machine = {
    platform: process.platform,
    arch: process.arch,
    cpu: cpus[0]?.model?.trim() || "unknown",
    cores: cpus.length || 1,
    physicalCores: null,
    performanceCores: null,
    memoryBytes: os.totalmem(),
    appleSilicon: process.platform === "darwin" && process.arch === "arm64",
    gpu: null,
  };

  try {
    if (process.platform === "darwin") darwinExtras(machine);
    else if (process.platform === "win32") windowsExtras(machine);
    else linuxExtras(machine);
  } catch {
    // A probe that blows up leaves the os-level facts, which are enough to choose.
  }
  return machine;
}

// The same resolution transcribeJobs.js uses, so the report describes the very
// interpreter that will run the transcription.
function pythonBin(root) {
  const win = process.platform === "win32";
  const venv = path.join(root, win ? ".venv/Scripts/python.exe" : ".venv/bin/python3");
  return existsSync(venv) ? venv : win ? "python" : "python3";
}

function lastJsonLine(text) {
  const lines = String(text || "").trim().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith("{")) continue;
    try {
      return JSON.parse(line);
    } catch {}
  }
  return null;
}

function emptyRuntime(error) {
  return {
    python: null,
    fasterWhisper: null,
    ctranslate2: null,
    cuda: false,
    cudaDevices: 0,
    cpuComputeTypes: [],
    cudaComputeTypes: [],
    error,
  };
}

// Asks the engine itself what it supports — versions, CUDA devices and the
// compute types CTranslate2 was built with. A machine with no venv (and the test
// suite's throwaway root) comes back with everything null and `error` set, which
// is a perfectly valid report: the UI then knows to say so in Hebrew.
export function probeRuntime(root) {
  const script = path.join(root, "scripts", "probe.py");
  if (!existsSync(script)) return emptyRuntime(`probe script not found: ${script}`);

  let out;
  try {
    out = execFileSync(pythonBin(root), [script], {
      cwd: root,
      timeout: 15000,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    // probe.py prints {"error": ...} and exits 1 when the engine is missing.
    const failed = lastJsonLine(err?.stdout);
    if (failed?.error) return emptyRuntime(String(failed.error));
    return emptyRuntime(String(err?.message || err).split("\n")[0]);
  }

  const data = lastJsonLine(out);
  if (!data) return emptyRuntime("probe.py produced no JSON output");
  if (data.error) return emptyRuntime(String(data.error));

  const devices = Number(data.cuda_devices) || 0;
  return {
    python: data.python || null,
    fasterWhisper: data.faster_whisper || null,
    ctranslate2: data.ctranslate2 || null,
    cuda: devices > 0,
    cudaDevices: devices,
    cpuComputeTypes: Array.isArray(data.cpu_compute_types) ? data.cpu_compute_types : [],
    cudaComputeTypes: Array.isArray(data.cuda_compute_types) ? data.cuda_compute_types : [],
    error: null,
  };
}

// ---------- The rules (pure) ----------

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
// Physical cores decide throughput; logical cores are the fallback when a
// platform probe could not tell us.
const coresOf = (machine) => machine.physicalCores || machine.cores || 1;
const gb = (bytes) => Math.round((bytes || 0) / GB);
// U+2066/U+2069 isolate a Latin measure inside Hebrew prose, so "32 GB" keeps the
// number before the unit instead of the bidi algorithm showing "GB 32".
const ltr = (text) => `\u2066${text}\u2069`;
const gbText = (bytes) => ltr(`${gb(bytes)} GB`);
const vramOf = (machine) => (machine.gpu && machine.gpu.vramBytes) || null;

export function deviceFor(model, machine, runtime) {
  const vram = vramOf(machine);
  return runtime?.cuda && vram !== null && vram >= model.cudaMinVramBytes ? "cuda" : "cpu";
}

export function computeTypeFor(device, runtime) {
  const supported = (device === "cuda" ? runtime?.cudaComputeTypes : runtime?.cpuComputeTypes) || [];
  if (device === "cuda") {
    if (supported.includes("float16")) return "float16";
    if (supported.includes("int8_float16")) return "int8_float16";
    return "float32";
  }
  // An empty list means the probe never ran, not that int8 is unavailable — every
  // CTranslate2 build has it, and it is what transcribe.py has always defaulted to.
  if (supported.length === 0 || supported.includes("int8")) return "int8";
  return "float32";
}

// "good" — runs at a sensible speed; "slow" — will finish, but the user should
// know what they are asking for; "no" — not enough memory, do not offer it.
export function fitFor(model, machine, runtime) {
  const device = deviceFor(model, machine, runtime);
  const ram = machine.memoryBytes || 0;
  const cores = coresOf(machine);
  const vram = vramOf(machine);
  const gpuName = machine.gpu?.name || "כרטיס המסך";

  if (model.tier === "accurate") {
    if (device === "cuda") {
      return vram >= 8 * GB
        ? { fit: "good", reason: `${gpuName} עם ${gbText(vram)} — המודל המדויק רץ מהר` }
        : { fit: "slow", reason: `${gpuName} עם ${gbText(vram)} — יעבוד, אבל בקושי; המאוזן ירוץ הרבה יותר מהר` };
    }
    if (ram >= 16 * GB) {
      return { fit: "slow", reason: `${gbText(ram)} זיכרון בלי כרטיס NVIDIA — ירוץ על המעבד, איטי פי 3 בערך מהמאוזן` };
    }
    if (ram >= 8 * GB) {
      return { fit: "slow", reason: `${gbText(ram)} זיכרון בלבד — ירוץ בלחץ זיכרון ולאט מאוד` };
    }
    return { fit: "no", reason: "פחות מ-\u20668 GB\u2069 זיכרון — המודל המדויק לא ירוץ במחשב הזה" };
  }

  if (model.tier === "balanced") {
    if (device === "cuda") {
      return { fit: "good", reason: `${gpuName} עם ${gbText(vram)} — המודל המאוזן רץ מהר מאוד` };
    }
    if (ram >= 8 * GB && cores >= 6) {
      return { fit: "good", reason: `${gbText(ram)} זיכרון ו-${cores} ליבות — המודל המאוזן ירוץ בנוחות` };
    }
    if (ram >= 6 * GB) {
      return { fit: "slow", reason: `${gbText(ram)} זיכרון ו-${cores} ליבות — יעבוד, אבל לאט` };
    }
    return { fit: "no", reason: "פחות מ-\u20666 GB\u2069 זיכרון — המודל המאוזן לא ירוץ במחשב הזה" };
  }

  if (ram >= 2 * GB) {
    return { fit: "good", reason: `${gbText(ram)} זיכרון — המודל הקל ירוץ בכל מקרה` };
  }
  return { fit: "no", reason: "פחות מ-\u20662 GB\u2069 זיכרון — אין מספיק זיכרון גם למודל הקל" };
}

// Real-time factors on a modern 8-core CPU, measured against an hour of audio.
const CPU_RTF = { accurate: 0.6, balanced: 0.2, light: 0.08 };
const CUDA_RTF = { accurate: 0.04, balanced: 0.02, light: 0.01 };

// An honest order of magnitude, not a promise — the UI labels it "הערכה".
export function estimateFor(model, machine, device) {
  let rtf;
  if (device === "cuda") {
    rtf = CUDA_RTF[model.tier];
  } else {
    rtf = CPU_RTF[model.tier] * (8 / clamp(coresOf(machine), 2, 16)) ** 0.7;
    if (machine.appleSilicon) rtf *= 0.8; // wide cores and fast memory beat the core count
  }
  const minutes = Math.max(1, Math.round((rtf * 60) / 5) * 5);
  return `≈ ${minutes} דק׳ לשעת שיעור`;
}

function choice(model, machine, runtime, reason) {
  const device = deviceFor(model, machine, runtime);
  return { model: model.id, device, computeType: computeTypeFor(device, runtime), reason };
}

// What "auto" picks. Hebrew accuracy is the thing being optimised for, so the
// balanced model wins even when it is merely "slow" — as long as there is enough
// memory for it. The light model is only ever a last resort.
export function recommend(machine, runtime) {
  const [accurate, balanced, light] = MODELS;
  const ram = machine.memoryBytes || 0;
  const cores = coresOf(machine);
  const vram = vramOf(machine);
  const gpuName = machine.gpu?.name || "כרטיס המסך";

  if (fitFor(accurate, machine, runtime).fit === "good") {
    return choice(accurate, machine, runtime, `${gpuName} עם ${gbText(vram)} — המודל המדויק רץ מהר גם כך`);
  }

  const balancedFit = fitFor(balanced, machine, runtime);
  if (balancedFit.fit === "good") {
    const reason =
      deviceFor(balanced, machine, runtime) === "cuda"
        ? `${gpuName} עם ${gbText(vram)} — המאוזן נותן כמעט אותו דיוק במהירות גבוהה בהרבה`
        : `מעבד ${machine.cpu} עם ${cores} ליבות ו-${gbText(ram)} זיכרון — המאוזן נותן כמעט אותו דיוק במהירות גבוהה בהרבה`;
    return choice(balanced, machine, runtime, reason);
  }

  if (balancedFit.fit === "slow" && ram >= 8 * GB) {
    return choice(
      balanced,
      machine,
      runtime,
      `${gbText(ram)} זיכרון ו-${cores} ליבות — המאוזן יעבוד, אבל לאט; הקל מהיר אך פחות מדויק בעברית`
    );
  }

  const reason =
    ram < 6 * GB
      ? "פחות מ-\u20666 GB\u2069 זיכרון — רק המודל הקל ירוץ במחשב הזה"
      : `${gbText(ram)} זיכרון ו-${cores} ליבות — הקל הוא היחיד שירוץ כאן במהירות סבירה`;
  return choice(light, machine, runtime, reason);
}

// A model the user picked by hand: same derived device and compute type, with the
// fit line as the explanation of what they are in for.
export function choiceFor(modelId, machine, runtime) {
  const model = findModel(modelId) || findModel(DEFAULT_MODEL);
  return choice(model, machine, runtime, fitFor(model, machine, runtime).reason);
}

export function modelStatuses(machine, runtime, cacheDir) {
  return MODELS.map((model) => {
    const device = deviceFor(model, machine, runtime);
    const { fit, reason } = fitFor(model, machine, runtime);
    const { cached, bytes } = cachedModelInfo(model.id, cacheDir);
    const download = downloads.get(model.id) || { status: "idle", error: null };
    return {
      id: model.id,
      tier: model.tier,
      name: model.name,
      label: model.label,
      description: model.description,
      hebrewTuned: model.hebrewTuned,
      sizeBytes: model.sizeBytes,
      minMemoryBytes: device === "cuda" ? model.cudaMinVramBytes : model.minMemoryBytes,
      cached,
      cachedBytes: bytes,
      device,
      computeType: computeTypeFor(device, runtime),
      fit,
      fitReason: reason,
      estimate: estimateFor(model, machine, device),
      download: { ...download },
    };
  });
}

// ---------- The Hugging Face cache on disk ----------

export function hfCacheDir() {
  // Read at call time, not at import: the test suite points HF_HUB_CACHE at a
  // temp dir so a delete can never reach the real 1.5 GB download.
  if (process.env.HF_HUB_CACHE) return path.resolve(process.env.HF_HUB_CACHE);
  if (process.env.HF_HOME) return path.join(path.resolve(process.env.HF_HOME), "hub");
  return path.join(os.homedir(), ".cache", "huggingface", "hub");
}

const modelDir = (id, cacheDir) => path.join(cacheDir, `models--${String(id).split("/").join("--")}`);

// Only real files count, so the snapshot symlinks are not added on top of the
// blobs they point at.
function dirBytes(dir) {
  let total = 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirBytes(full);
    else if (entry.isFile()) {
      try {
        total += lstatSync(full).size;
      } catch {}
    }
  }
  return total;
}

// "Cached" means the weights are really there: HF keeps snapshots/<rev>/model.bin
// as a symlink into blobs/, and an interrupted download leaves that link dangling.
export function cachedModelInfo(id, cacheDir) {
  const dir = modelDir(id, cacheDir);
  if (!existsSync(dir)) return { cached: false, bytes: null };

  let cached = false;
  const snapshots = path.join(dir, "snapshots");
  try {
    for (const rev of readdirSync(snapshots)) {
      const weights = path.join(snapshots, rev, "model.bin");
      if (existsSync(weights) && statSync(weights).size > 0) {
        cached = true;
        break;
      }
    }
  } catch {}

  const blobs = path.join(dir, "blobs");
  return { cached, bytes: existsSync(blobs) ? dirBytes(blobs) : dirBytes(dir) };
}

export function removeCachedModel(id, cacheDir) {
  const dir = modelDir(id, cacheDir);
  if (!existsSync(dir)) return 0;
  const bytes = cachedModelInfo(id, cacheDir).bytes || 0;
  rmSync(dir, { recursive: true, force: true });
  return bytes;
}

// ---------- Downloading a model ----------

const downloads = new Map(); // model id -> { status, error }
let downloading = null;

export function downloadStates() {
  return Object.fromEntries([...downloads.entries()].map(([id, state]) => [id, { ...state }]));
}

// One at a time: two concurrent 3 GB pulls only slow each other down, and the HF
// cache is not something to write to twice at once.
export function startModelDownload({ root, scriptsDir, id }) {
  const model = findModel(id);
  if (!model) throw new Error("מודל לא מוכר");

  const state = downloads.get(model.id);
  if (state?.status === "running") return { status: "running" };
  if (downloading) throw new Error("הורדה אחרת רצה כרגע — נסה שוב כשהיא תסתיים");

  const script = path.join(scriptsDir, "model_tool.py");
  if (!existsSync(script)) throw new Error("סביבת הפייתון לא מוכנה — אי אפשר להוריד מודלים");
  const runtime = probeRuntime(root);
  if (runtime.error) throw new Error("סביבת הפייתון לא מוכנה — אי אפשר להוריד מודלים");

  const job = { status: "running", error: null };
  downloads.set(model.id, job);
  downloading = model.id;

  const child = spawn(pythonBin(root), [script, "download", model.id], { cwd: root });
  let lastErr = "";

  createInterface({ input: child.stdout }).on("line", (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === "error") job.error = event.message;
    else if (event.type === "done") job.status = "done";
  });
  child.stderr.on("data", (chunk) => {
    lastErr = chunk.toString().slice(-2000);
  });

  const settle = (ok, fallback) => {
    downloading = null;
    if (ok && !job.error) {
      job.status = "done";
      console.log(`[hardware] model download finished: ${model.id}`);
      return;
    }
    job.status = "error";
    job.error = job.error || lastErr || fallback;
    console.warn(`[hardware] model download failed: ${model.id} — ${job.error}`);
  };

  child.on("close", (code) => settle(code === 0, `model_tool.py exited with code ${code}`));
  child.on("error", (err) => settle(false, err.message));

  console.log(`[hardware] model download started: ${model.id}`);
  return { status: "running" };
}

// ---------- The report ----------

// Probing costs a couple of hundred milliseconds (system_profiler alone), and the
// answer only changes when hardware does — so it is cached for the life of the
// process and re-run on an explicit refresh.
let cachedMachine = null;
let cachedRuntime = null;
let probedAt = 0;

function probes(root, refresh = false) {
  if (refresh || !cachedMachine || !cachedRuntime) {
    cachedMachine = probeMachine();
    cachedRuntime = probeRuntime(root);
    probedAt = Date.now();
    const gpu = cachedMachine.gpu ? ` gpu=${cachedMachine.gpu.name}` : "";
    console.log(
      `[hardware] probed: ${cachedMachine.cpu} ${cachedMachine.cores} cores, ` +
        `${gb(cachedMachine.memoryBytes)} GB${gpu}, cuda=${cachedRuntime.cuda}` +
        (cachedRuntime.error ? ` (runtime: ${cachedRuntime.error})` : "")
    );
  }
  return { machine: cachedMachine, runtime: cachedRuntime };
}

// The configuration the next transcription will use. Resolved at job start rather
// than at enqueue, so changing the setting affects everything still queued.
export function effectiveChoice(root) {
  const { machine, runtime } = probes(root);
  const auto = getSetting("transcribe.auto", "1") !== "0";
  const picked = auto ? recommend(machine, runtime) : choiceFor(getSetting("transcribe.model", DEFAULT_MODEL), machine, runtime);
  return { ...picked, auto };
}

export function buildReport({ root, refresh = false }) {
  const { machine, runtime } = probes(root, refresh);
  return {
    machine,
    runtime,
    models: modelStatuses(machine, runtime, hfCacheDir()),
    recommendation: recommend(machine, runtime),
    current: effectiveChoice(root),
    probedAt,
  };
}
