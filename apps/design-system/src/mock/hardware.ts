// Mock hardware reports for the תמלול settings panel — four machines the app
// has to look right on. Shapes mirror apps/web/src/settings/hardware.ts; the
// design system never imports from apps/web, so the types, formatBytes and the
// three pure copy helpers are duplicated here on purpose.

export type Device = "cpu" | "cuda";
export type Tier = "accurate" | "balanced" | "light";
export type Fit = "good" | "slow" | "no";
export type GpuVendor = "apple" | "nvidia" | "amd" | "intel" | "other";

export interface Gpu {
  name: string;
  vendor: GpuVendor;
  vramBytes: number | null;
  cores: number | null;
}

export interface Machine {
  platform: string;
  arch: string;
  cpu: string;
  cores: number;
  physicalCores: number | null;
  performanceCores: number | null;
  memoryBytes: number;
  appleSilicon: boolean;
  gpu: Gpu | null;
}

export interface Runtime {
  python: string | null;
  fasterWhisper: string | null;
  ctranslate2: string | null;
  cuda: boolean;
  cudaDevices: number;
  cpuComputeTypes: string[];
  cudaComputeTypes: string[];
  error: string | null;
}

export interface ModelDownload {
  status: "idle" | "running" | "done" | "error";
  error: string | null;
}

export interface ModelStatus {
  id: string;
  tier: Tier;
  name: string;
  label: string;
  description: string;
  hebrewTuned: boolean;
  sizeBytes: number;
  minMemoryBytes: number;
  cached: boolean;
  cachedBytes: number | null;
  device: Device;
  computeType: string;
  fit: Fit;
  fitReason: string;
  estimate: string;
  download: ModelDownload;
}

export interface Choice {
  model: string;
  device: Device;
  computeType: string;
  reason: string;
}

export interface HardwareReport {
  machine: Machine;
  runtime: Runtime;
  models: ModelStatus[];
  recommendation: Choice;
  current: Choice & { auto: boolean };
  probedAt: number;
}

// ---------- Copies of apps/web helpers ----------

export function formatBytes(n: number): string {
  if (!n) return "0";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

function coresPhrase(n: number): string {
  return n === 1 ? "ליבה אחת" : `${n} ליבות`;
}

export function machineTitle(report: HardwareReport): string {
  const { cpu, cores, performanceCores } = report.machine;
  const head = `${cpu} · ${coresPhrase(cores)}`;
  return performanceCores ? `${head} (${performanceCores} ביצועים)` : head;
}

export function machineSubtitle(report: HardwareReport): string {
  const { memoryBytes, gpu } = report.machine;
  const parts = [`\u2066${formatBytes(memoryBytes)}\u2069 זיכרון`];
  if (gpu) {
    const detail = gpu.cores
      ? ` (${coresPhrase(gpu.cores)})`
      : gpu.vramBytes
        ? ` (\u2066${formatBytes(gpu.vramBytes)}\u2069)`
        : "";
    parts.push(`כרטיס מסך: ${gpu.name}${detail}`);
  }
  return parts.join(" · ");
}

export function engineLine(report: HardwareReport): string {
  const { device, computeType } = report.current;
  if (device === "cuda") return `המנוע רץ על כרטיס ה-NVIDIA (${computeType})`;
  if (report.machine.appleSilicon)
    return `המנוע (faster-whisper) רץ על המעבד ב-${computeType} — המנוע לא תומך ב-Metal של אפל`;
  return `המנוע (faster-whisper) רץ על המעבד ב-${computeType}`;
}

// ---------- The catalog, and the speed formula from the contract ----------

const GB = 1024 ** 3;

const CATALOG = {
  accurate: {
    id: "ivrit-ai/whisper-large-v3-ct2",
    tier: "accurate" as const,
    name: "מדויק",
    label: "Whisper large-v3 · ivrit-ai",
    description:
      "הדיוק הגבוה ביותר בעברית. איטי פי 3 בערך מהמאוזן — משתלם בעיקר עם כרטיס מסך NVIDIA.",
    hebrewTuned: true,
    sizeBytes: 3_090_836_850,
  },
  balanced: {
    id: "ivrit-ai/whisper-large-v3-turbo-ct2",
    tier: "balanced" as const,
    name: "מאוזן",
    label: "Whisper large-v3 turbo · ivrit-ai",
    description: "כמעט אותו דיוק בעברית, במהירות גבוהה בהרבה. הבחירה הנכונה לרוב המחשבים.",
    hebrewTuned: true,
    sizeBytes: 1_623_666_540,
  },
  light: {
    id: "Systran/faster-whisper-small",
    tier: "light" as const,
    name: "קל",
    label: "Whisper small · כללי",
    description: "קטן ומהיר, אבל לא מכוון לעברית — עלולות להיות שגיאות במונחים תורניים. רק למחשבים חלשים.",
    hebrewTuned: false,
    sizeBytes: 485_217_847,
  },
};

const CPU_RTF = { accurate: 0.6, balanced: 0.2, light: 0.08 };
const CUDA_RTF = { accurate: 0.04, balanced: 0.02, light: 0.01 };

// "≈ N דק׳ לשעת שיעור" — the contract's formula, so the mock numbers stay
// consistent with what the server will really return.
function estimate(tier: Tier, opts: { cores: number; appleSilicon: boolean; cuda: boolean }): string {
  let rtf: number;
  if (opts.cuda) rtf = CUDA_RTF[tier];
  else {
    const scale = (8 / Math.min(16, Math.max(2, opts.cores))) ** 0.7;
    rtf = CPU_RTF[tier] * scale * (opts.appleSilicon ? 0.8 : 1);
  }
  const minutes = Math.max(1, Math.round((rtf * 60) / 5) * 5);
  return `≈ ${minutes} דק׳ לשעת שיעור`;
}

function model(
  tier: Tier,
  over: Partial<ModelStatus> & Pick<ModelStatus, "device" | "computeType" | "fit" | "fitReason" | "estimate">
): ModelStatus {
  const base = CATALOG[tier];
  return {
    ...base,
    minMemoryBytes: tier === "accurate" ? 8 * GB : tier === "balanced" ? 6 * GB : 2 * GB,
    cached: false,
    cachedBytes: null,
    download: { status: "idle", error: null },
    ...over,
  };
}

// ---------- Profiles ----------

// The dev machine this feature was built on.
const macCores = { cores: 10, appleSilicon: true, cuda: false };

export const macM4: HardwareReport = {
  machine: {
    platform: "darwin",
    arch: "arm64",
    cpu: "Apple M4",
    cores: 10,
    physicalCores: 10,
    performanceCores: 4,
    memoryBytes: 32 * GB,
    appleSilicon: true,
    gpu: { name: "Apple M4", vendor: "apple", vramBytes: null, cores: 10 },
  },
  runtime: {
    python: "3.14.0",
    fasterWhisper: "1.2.1",
    ctranslate2: "4.8.1",
    cuda: false,
    cudaDevices: 0,
    cpuComputeTypes: ["float32", "int8", "int8_float32"],
    cudaComputeTypes: [],
    error: null,
  },
  models: [
    model("accurate", {
      device: "cpu",
      computeType: "int8",
      fit: "slow",
      fitReason: "יש מספיק זיכרון, אבל על המעבד המודל המדויק איטי פי 3 בערך מהמאוזן",
      estimate: estimate("accurate", macCores),
    }),
    model("balanced", {
      device: "cpu",
      computeType: "int8",
      fit: "good",
      fitReason: "10 ליבות ו-\u206632 GB\u2069 זיכרון",
      estimate: estimate("balanced", macCores),
      cached: true,
      cachedBytes: 1_623_666_540,
    }),
    model("light", {
      device: "cpu",
      computeType: "int8",
      fit: "good",
      fitReason: "רץ בקלות על כל מחשב",
      estimate: estimate("light", macCores),
    }),
  ],
  recommendation: {
    model: CATALOG.balanced.id,
    device: "cpu",
    computeType: "int8",
    reason:
      "מעבד Apple M4 עם 10 ליבות ו-\u206632 GB\u2069 זיכרון — המאוזן נותן כמעט אותו דיוק במהירות גבוהה בהרבה",
  },
  current: {
    model: CATALOG.balanced.id,
    device: "cpu",
    computeType: "int8",
    reason: "בחירה אוטומטית לפי המחשב",
    auto: true,
  },
  probedAt: Date.parse("2026-09-06T09:00:00Z"),
};

const rtxCores = { cores: 12, appleSilicon: false, cuda: true };

export const windowsRtx3060: HardwareReport = {
  machine: {
    platform: "win32",
    arch: "x64",
    cpu: "Intel Core i7-12700",
    cores: 20,
    physicalCores: 12,
    performanceCores: null,
    memoryBytes: 32 * GB,
    appleSilicon: false,
    gpu: { name: "NVIDIA GeForce RTX 3060", vendor: "nvidia", vramBytes: 12 * GB, cores: null },
  },
  runtime: {
    python: "3.12.7",
    fasterWhisper: "1.2.1",
    ctranslate2: "4.8.1",
    cuda: true,
    cudaDevices: 1,
    cpuComputeTypes: ["float32", "int8", "int8_float32"],
    cudaComputeTypes: ["float16", "int8_float16", "int8", "float32"],
    error: null,
  },
  models: [
    model("accurate", {
      device: "cuda",
      computeType: "float16",
      fit: "good",
      fitReason: "\u206612 GB\u2069 זיכרון ייעודי בכרטיס המסך",
      estimate: estimate("accurate", rtxCores),
    }),
    model("balanced", {
      device: "cuda",
      computeType: "float16",
      fit: "good",
      fitReason: "רץ על כרטיס המסך",
      estimate: estimate("balanced", rtxCores),
    }),
    model("light", {
      device: "cuda",
      computeType: "float16",
      fit: "good",
      fitReason: "רץ על כרטיס המסך",
      estimate: estimate("light", rtxCores),
    }),
  ],
  recommendation: {
    model: CATALOG.accurate.id,
    device: "cuda",
    computeType: "float16",
    reason: "כרטיס NVIDIA עם \u206612 GB\u2069 — המודל המדויק רץ מהר גם כך",
  },
  current: {
    model: CATALOG.accurate.id,
    device: "cuda",
    computeType: "float16",
    reason: "בחירה אוטומטית לפי המחשב",
    auto: true,
  },
  probedAt: Date.parse("2026-09-06T09:00:00Z"),
};

const oldCores = { cores: 2, appleSilicon: false, cuda: false };

export const oldLaptop: HardwareReport = {
  machine: {
    platform: "win32",
    arch: "x64",
    cpu: "Intel Core i5-7200U",
    cores: 4,
    physicalCores: 2,
    performanceCores: null,
    memoryBytes: 8 * GB,
    appleSilicon: false,
    gpu: { name: "Intel HD Graphics 620", vendor: "intel", vramBytes: null, cores: null },
  },
  runtime: {
    python: "3.11.9",
    fasterWhisper: "1.2.1",
    ctranslate2: "4.8.1",
    cuda: false,
    cudaDevices: 0,
    cpuComputeTypes: ["float32", "int8", "int8_float32"],
    cudaComputeTypes: [],
    error: null,
  },
  models: [
    model("accurate", {
      device: "cpu",
      computeType: "int8",
      fit: "slow",
      fitReason: "\u20668 GB\u2069 זיכרון בלבד — המודל ידחוק את הזיכרון של המחשב",
      estimate: estimate("accurate", oldCores),
    }),
    model("balanced", {
      device: "cpu",
      computeType: "int8",
      fit: "slow",
      fitReason: "2 ליבות פיזיות בלבד — יעבוד, אבל לאט",
      estimate: estimate("balanced", oldCores),
    }),
    model("light", {
      device: "cpu",
      computeType: "int8",
      fit: "good",
      fitReason: "המודל היחיד שרץ כאן בנוחות",
      estimate: estimate("light", oldCores),
      cached: true,
      cachedBytes: 485_217_847,
    }),
  ],
  recommendation: {
    model: CATALOG.balanced.id,
    device: "cpu",
    computeType: "int8",
    reason: "\u20668 GB\u2069 זיכרון ו-4 ליבות — המאוזן יעבוד, אבל לאט; הקל מהיר אך פחות מדויק בעברית",
  },
  current: {
    model: CATALOG.balanced.id,
    device: "cpu",
    computeType: "int8",
    reason: "בחירה אוטומטית לפי המחשב",
    auto: true,
  },
  probedAt: Date.parse("2026-09-06T09:00:00Z"),
};

// Same Mac, but the venv was never created — the panel has to say so without
// pretending it knows anything about the engine.
export const noPython: HardwareReport = {
  ...macM4,
  runtime: {
    python: null,
    fasterWhisper: null,
    ctranslate2: null,
    cuda: false,
    cudaDevices: 0,
    cpuComputeTypes: [],
    cudaComputeTypes: [],
    error: "python3 not found and no .venv in the project root",
  },
};

// Variants the stories need on top of the four machines.
export const rtxDownloading: HardwareReport = {
  ...windowsRtx3060,
  models: windowsRtx3060.models.map((m) =>
    m.tier === "balanced" ? { ...m, download: { status: "running" as const, error: null } } : m
  ),
};

export const macManualLight: HardwareReport = {
  ...macM4,
  current: {
    model: CATALOG.light.id,
    device: "cpu",
    computeType: "int8",
    reason: "נבחר ידנית",
    auto: false,
  },
};
