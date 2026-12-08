// The transcription-hardware slice of the API: the shapes the server probes
// (machine, python runtime, model catalog) plus the four calls the settings
// panel makes. Everything here is Hebrew-facing except the console/log vocabulary.
//
// machineTitle/engineLine/machineSubtitle are pure so they can be unit-tested and
// so the design-system copy of the panel can duplicate them verbatim.

import { apiJson, postJson } from "../api";
import { formatBytes } from "../lib/format";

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
  // English probe failure, for the logs. The UI shows its own Hebrew notice.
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

// ---------- Calls ----------

export function fetchHardware(refresh = false): Promise<HardwareReport> {
  return apiJson<HardwareReport>(`/api/hardware${refresh ? "?refresh=1" : ""}`);
}

export function startModelDownload(id: string): Promise<{ status: "running" | "done" }> {
  return postJson<{ status: "running" | "done" }>(
    `/api/hardware/models/${encodeURIComponent(id)}/download`,
    {}
  );
}

export function deleteModel(id: string): Promise<{ removed: boolean; bytes: number }> {
  return apiJson<{ removed: boolean; bytes: number }>(`/api/hardware/models/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function saveTranscribeSettings(patch: { auto?: boolean; model?: string }): Promise<unknown> {
  return postJson<unknown>("/api/settings", { transcribe: patch });
}

// ---------- Pure copy helpers ----------
// Latin measures ("32 GB") sit inside Hebrew prose wrapped in U+2066/U+2069
// isolates, otherwise the bidi algorithm shows them as "GB 32".

function coresPhrase(n: number): string {
  return n === 1 ? "ליבה אחת" : `${n} ליבות`;
}

// "Apple M4 · 10 ליבות (4 ביצועים)"
export function machineTitle(report: HardwareReport): string {
  const { cpu, cores, performanceCores } = report.machine;
  const head = `${cpu} · ${coresPhrase(cores)}`;
  return performanceCores ? `${head} (${performanceCores} ביצועים)` : head;
}

// "32 GB זיכרון · כרטיס מסך: Apple M4 (10 ליבות)"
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

// What the engine will actually run on — the line that keeps the Metal
// question from coming up again: CTranslate2 has no Metal backend, so on a Mac
// the work stays on the CPU cores no matter how good the GPU is.
export function engineLine(report: HardwareReport): string {
  const { device, computeType } = report.current;
  if (device === "cuda") return `המנוע רץ על כרטיס ה-NVIDIA (${computeType})`;
  if (report.machine.appleSilicon)
    return `המנוע (faster-whisper) רץ על המעבד ב-${computeType} — המנוע לא תומך ב-Metal של אפל`;
  return `המנוע (faster-whisper) רץ על המעבד ב-${computeType}`;
}
