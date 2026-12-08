// The תמלול settings section against a mocked /api/hardware: the machine line,
// the recommended/cached badges, and the two writes it can make — turning auto
// off and picking a model. A model that cannot run here is never selectable.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { TranscriptionSettings } from "./TranscriptionSettings";
import { engineLine, machineSubtitle, machineTitle, type HardwareReport, type ModelStatus } from "./hardware";

const ACCURATE: ModelStatus = {
  id: "ivrit-ai/whisper-large-v3-ct2",
  tier: "accurate",
  name: "מדויק",
  label: "Whisper large-v3 · ivrit-ai",
  description: "הדיוק הגבוה ביותר בעברית.",
  hebrewTuned: true,
  sizeBytes: 3_090_836_850,
  minMemoryBytes: 8 * 1024 ** 3,
  cached: false,
  cachedBytes: null,
  device: "cpu",
  computeType: "int8",
  fit: "slow",
  fitReason: "יעבוד על המעבד, אבל לאט",
  estimate: "≈ 30 דק׳ לשעת שיעור",
  download: { status: "idle", error: null },
};

const BALANCED: ModelStatus = {
  id: "ivrit-ai/whisper-large-v3-turbo-ct2",
  tier: "balanced",
  name: "מאוזן",
  label: "Whisper large-v3 turbo · ivrit-ai",
  description: "כמעט אותו דיוק בעברית, במהירות גבוהה בהרבה.",
  hebrewTuned: true,
  sizeBytes: 1_623_666_540,
  minMemoryBytes: 6 * 1024 ** 3,
  cached: true,
  cachedBytes: 1_623_666_540,
  device: "cpu",
  computeType: "int8",
  fit: "good",
  fitReason: "מתאים למחשב הזה",
  estimate: "≈ 10 דק׳ לשעת שיעור",
  download: { status: "idle", error: null },
};

const LIGHT: ModelStatus = {
  id: "Systran/faster-whisper-small",
  tier: "light",
  name: "קל",
  label: "Whisper small · כללי",
  description: "קטן ומהיר, אבל לא מכוון לעברית.",
  hebrewTuned: false,
  sizeBytes: 485_217_847,
  minMemoryBytes: 2 * 1024 ** 3,
  cached: false,
  cachedBytes: null,
  device: "cpu",
  computeType: "int8",
  fit: "good",
  fitReason: "מתאים למחשב הזה",
  estimate: "≈ 5 דק׳ לשעת שיעור",
  download: { status: "idle", error: null },
};

const M4: HardwareReport = {
  machine: {
    platform: "darwin",
    arch: "arm64",
    cpu: "Apple M4",
    cores: 10,
    physicalCores: 10,
    performanceCores: 4,
    memoryBytes: 34_359_738_368,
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
  models: [ACCURATE, BALANCED, LIGHT],
  recommendation: {
    model: BALANCED.id,
    device: "cpu",
    computeType: "int8",
    reason: "מעבד Apple M4 עם 10 ליבות ו-32 GB זיכרון — המאוזן נותן כמעט אותו דיוק במהירות גבוהה בהרבה",
  },
  current: { model: BALANCED.id, device: "cpu", computeType: "int8", reason: "בחירה אוטומטית", auto: true },
  probedAt: 1_757_000_000_000,
};

const manual = (over: Partial<HardwareReport> = {}): HardwareReport => ({
  ...M4,
  current: { ...M4.current, auto: false },
  ...over,
});

let posted: { url: string; body: unknown }[] = [];

function mockApi(report: () => HardwareReport) {
  posted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST" || init?.method === "DELETE")
        posted.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
      const body = url.includes("/api/hardware") && !init?.method ? report() : {};
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

// No globals: true in this project, so the DOM is torn down by hand.
afterEach(cleanup);

describe("pure copy helpers", () => {
  test("machineTitle names the CPU, the cores and the performance cores", () => {
    expect(machineTitle(M4)).toBe("Apple M4 · 10 ליבות (4 ביצועים)");
    const single = { ...M4, machine: { ...M4.machine, cores: 1, performanceCores: null } };
    expect(machineTitle(single)).toBe("Apple M4 · ליבה אחת");
  });

  test("engineLine says the CPU runs it on Apple Silicon and the GPU on cuda", () => {
    expect(engineLine(M4)).toBe(
      "המנוע (faster-whisper) רץ על המעבד ב-int8 — המנוע לא תומך ב-Metal של אפל"
    );
    const cuda: HardwareReport = {
      ...M4,
      machine: { ...M4.machine, appleSilicon: false, cpu: "Intel i7-12700" },
      current: { ...M4.current, device: "cuda", computeType: "float16" },
    };
    expect(engineLine(cuda)).toBe("המנוע רץ על כרטיס ה-NVIDIA (float16)");
    const plainCpu: HardwareReport = { ...cuda, current: { ...M4.current } };
    expect(engineLine(plainCpu)).toBe("המנוע (faster-whisper) רץ על המעבד ב-int8");
  });
});

describe("TranscriptionSettings", () => {
  test("renders the machine, the recommended model and the cached one", async () => {
    mockApi(() => M4);
    render(<TranscriptionSettings />);

    expect(await screen.findByText("Apple M4 · 10 ליבות (4 ביצועים)")).toBeDefined();
    expect(screen.getByText(machineSubtitle(M4))).toBeDefined();
    // The memory figure is an LTR isolate so it reads "32 GB", not "GB 32".
    expect(machineSubtitle(M4)).toBe("\u206632 GB\u2069 זיכרון · כרטיס מסך: Apple M4 (10 ליבות)");
    expect(screen.getByText(/לא תומך ב-Metal/)).toBeDefined();

    const balanced = screen.getByRole("radio", { name: /מאוזן/ });
    expect(within(balanced).getByText("מומלץ למחשב הזה")).toBeDefined();
    expect(within(balanced).getByText(/מותקן/)).toBeDefined();

    // The one that is not on disk yet says so instead.
    const light = screen.getByRole("radio", { name: /קל/ });
    expect(within(light).getByText(/יורד בתמלול הראשון/)).toBeDefined();
    expect(within(light).getByText("לא מכוון לעברית")).toBeDefined();
  });

  test("turning auto off posts {transcribe:{auto:false}}", async () => {
    mockApi(() => M4);
    render(<TranscriptionSettings />);
    await screen.findByText("Apple M4 · 10 ליבות (4 ביצועים)");

    fireEvent.click(screen.getByRole("switch"));

    await waitFor(() => expect(posted.length).toBe(1));
    expect(posted[0].url).toBe("/api/settings");
    expect(posted[0].body).toEqual({ transcribe: { auto: false } });
  });

  test("with auto off, choosing the light model posts its id", async () => {
    mockApi(() => manual());
    render(<TranscriptionSettings />);
    await screen.findByText("Apple M4 · 10 ליבות (4 ביצועים)");

    fireEvent.click(screen.getByRole("radio", { name: /קל/ }));

    await waitFor(() => expect(posted.length).toBe(1));
    expect(posted[0].url).toBe("/api/settings");
    expect(posted[0].body).toEqual({ transcribe: { model: "Systran/faster-whisper-small" } });
  });

  test("a model that does not fit this machine is not selectable", async () => {
    const cannotRun: ModelStatus = {
      ...ACCURATE,
      fit: "no",
      fitReason: "פחות מ-8 GB זיכרון — המודל לא ירוץ כאן",
    };
    mockApi(() => manual({ models: [cannotRun, BALANCED, LIGHT] }));
    render(<TranscriptionSettings />);
    await screen.findByText("Apple M4 · 10 ליבות (4 ביצועים)");

    const accurate = screen.getByRole("radio", { name: /מדויק/ });
    expect(accurate.getAttribute("aria-disabled")).toBe("true");
    expect(within(accurate).getByText(/פחות מ-8 GB זיכרון/)).toBeDefined();

    fireEvent.click(accurate);
    // Give any stray handler a tick to fire before asserting nothing was sent.
    await new Promise((r) => setTimeout(r, 20));
    expect(posted).toEqual([]);
  });
});
