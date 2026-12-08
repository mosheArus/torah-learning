// Which whisper model this PC should run — the part that is worth testing is the
// judgement, not the probing. So the rules are exercised against four fabricated
// machines (the dev Mac, a CUDA desktop, a thin laptop, a machine that cannot),
// and the routes are checked against the real server on a throwaway library with
// HF_HUB_CACHE pointed somewhere disposable — a delete here must never be able to
// reach the real 1.5 GB download in ~/.cache.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";
import {
  MODELS,
  DEFAULT_MODEL,
  findModel,
  recommend,
  fitFor,
  deviceFor,
  computeTypeFor,
  estimateFor,
  choiceFor,
  modelStatuses,
  cachedModelInfo,
  removeCachedModel,
} from "../apps/server/src/hardware.js";

const GB = 1024 ** 3;
const [ACCURATE, BALANCED, LIGHT] = MODELS;
const hebrew = (s) => typeof s === "string" && /[֐-׿]/.test(s);
const minutesOf = (estimate) => Number(/(\d+)/.exec(estimate)[1]);

// ---------- The four machines ----------

const macRuntime = {
  python: "3.14.7",
  fasterWhisper: "1.2.1",
  ctranslate2: "4.8.1",
  cuda: false,
  cudaDevices: 0,
  cpuComputeTypes: ["float32", "int8", "int8_float32"],
  cudaComputeTypes: [],
  error: null,
};

const MAC = {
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
  runtime: macRuntime,
};

const CUDA_PC = {
  machine: {
    platform: "linux",
    arch: "x64",
    cpu: "AMD Ryzen 7 5800X",
    cores: 16,
    physicalCores: 8,
    performanceCores: null,
    memoryBytes: 32 * GB,
    appleSilicon: false,
    gpu: { name: "NVIDIA GeForce RTX 3060", vendor: "nvidia", vramBytes: 12 * GB, cores: null },
  },
  runtime: {
    ...macRuntime,
    cuda: true,
    cudaDevices: 1,
    cudaComputeTypes: ["float16", "int8_float16", "int8", "float32"],
    cpuComputeTypes: ["float32", "int8"],
  },
};

const LAPTOP = {
  machine: {
    platform: "win32",
    arch: "x64",
    cpu: "Intel Core i5-8250U",
    cores: 8,
    physicalCores: 4,
    performanceCores: null,
    memoryBytes: 8 * GB,
    appleSilicon: false,
    gpu: { name: "Intel UHD Graphics 620", vendor: "intel", vramBytes: null, cores: null },
  },
  runtime: { ...macRuntime, cpuComputeTypes: ["float32", "int8"] },
};

const TINY = {
  machine: {
    platform: "linux",
    arch: "x64",
    cpu: "Intel Celeron N4020",
    cores: 2,
    physicalCores: 2,
    performanceCores: null,
    memoryBytes: 4 * GB,
    appleSilicon: false,
    gpu: null,
  },
  // A machine with no engine installed: the probe failed, so nothing is known
  // about compute types either.
  runtime: { ...macRuntime, python: null, cpuComputeTypes: [], error: "faster_whisper not installed" },
};

describe("the catalog", () => {
  test("holds the three tiers, best first, and the default is one of them", () => {
    assert.deepEqual(MODELS.map((m) => m.tier), ["accurate", "balanced", "light"]);
    assert.ok(findModel(DEFAULT_MODEL), "the default model is not in the catalog");
    for (const model of MODELS) {
      assert.ok(model.sizeBytes > 100 * 1024 * 1024, `${model.id} has an implausible size`);
      assert.ok(hebrew(model.name) && hebrew(model.description), `${model.id} needs Hebrew copy`);
    }
  });
});

describe("choosing a model", () => {
  test("Apple M4 / 32 GB / no cuda: the balanced model on the cpu", () => {
    const { machine, runtime } = MAC;
    const choice = recommend(machine, runtime);
    assert.equal(choice.model, BALANCED.id);
    assert.equal(choice.device, "cpu");
    assert.equal(choice.computeType, "int8");
    assert.ok(choice.reason.includes("Apple M4"), `reason should name the cpu: ${choice.reason}`);

    assert.equal(fitFor(BALANCED, machine, runtime).fit, "good");
    // large-v3 runs on this Mac, it is just three times slower — offered, not hidden.
    assert.equal(fitFor(ACCURATE, machine, runtime).fit, "slow");
    assert.equal(fitFor(LIGHT, machine, runtime).fit, "good");
    // No CUDA means no gpu run, whatever Apple's own GPU can do.
    assert.equal(deviceFor(ACCURATE, machine, runtime), "cpu");
  });

  test("RTX 3060 12 GB: the accurate model on cuda in float16", () => {
    const { machine, runtime } = CUDA_PC;
    const choice = recommend(machine, runtime);
    assert.equal(choice.model, ACCURATE.id);
    assert.equal(choice.device, "cuda");
    assert.equal(choice.computeType, "float16");
    assert.ok(choice.reason.includes("3060"), `reason should name the card: ${choice.reason}`);

    for (const model of MODELS) {
      assert.equal(fitFor(model, machine, runtime).fit, "good", `${model.id} should fit a 12 GB card`);
      assert.equal(deviceFor(model, machine, runtime), "cuda");
    }
  });

  test("8 GB / 4 cores: still the balanced model, honestly labelled slow", () => {
    const { machine, runtime } = LAPTOP;
    const choice = recommend(machine, runtime);
    // Hebrew accuracy beats speed: the light model is faster but makes mistakes
    // on exactly the words these lessons are made of.
    assert.equal(choice.model, BALANCED.id);
    assert.equal(choice.device, "cpu");
    assert.equal(fitFor(BALANCED, machine, runtime).fit, "slow");
    assert.equal(fitFor(ACCURATE, machine, runtime).fit, "slow");
    assert.equal(fitFor(LIGHT, machine, runtime).fit, "good");
  });

  test("4 GB / 2 cores: only the light model is offered at all", () => {
    const { machine, runtime } = TINY;
    const choice = recommend(machine, runtime);
    assert.equal(choice.model, LIGHT.id);
    assert.equal(fitFor(BALANCED, machine, runtime).fit, "no");
    assert.equal(fitFor(ACCURATE, machine, runtime).fit, "no");
    assert.equal(fitFor(LIGHT, machine, runtime).fit, "good");
    // The probe never ran here, and "unknown" must not be read as "no int8".
    assert.equal(choice.computeType, "int8");
  });

  test("every fit reason is Hebrew, on every machine", () => {
    for (const { machine, runtime } of [MAC, CUDA_PC, LAPTOP, TINY]) {
      assert.ok(hebrew(recommend(machine, runtime).reason));
      for (const model of MODELS) assert.ok(hebrew(fitFor(model, machine, runtime).reason));
    }
  });

  test("compute types follow what the runtime says it has", () => {
    assert.equal(computeTypeFor("cuda", CUDA_PC.runtime), "float16");
    assert.equal(computeTypeFor("cuda", { cudaComputeTypes: ["int8_float16", "float32"] }), "int8_float16");
    assert.equal(computeTypeFor("cuda", { cudaComputeTypes: ["float32"] }), "float32");
    assert.equal(computeTypeFor("cpu", { cpuComputeTypes: ["float32"] }), "float32");
    assert.equal(computeTypeFor("cpu", MAC.runtime), "int8");
  });

  test("a hand-picked model keeps its own device, compute type and Hebrew reason", () => {
    const choice = choiceFor(LIGHT.id, MAC.machine, MAC.runtime);
    assert.equal(choice.model, LIGHT.id);
    assert.equal(choice.device, "cpu");
    assert.ok(hebrew(choice.reason));
    // A setting left over from an older catalog falls back rather than crashing.
    assert.equal(choiceFor("who/knows", MAC.machine, MAC.runtime).model, DEFAULT_MODEL);
  });
});

describe("speed estimates", () => {
  test("read as a Hebrew estimate per hour of audio", () => {
    const estimate = estimateFor(BALANCED, MAC.machine, "cpu");
    assert.match(estimate, /^≈ \d+ דק׳ לשעת שיעור$/);
  });

  test("rank the way the hardware does: gpu beats cpu, small beats large, cores help", () => {
    const cpuBalanced = minutesOf(estimateFor(BALANCED, MAC.machine, "cpu"));
    const cpuAccurate = minutesOf(estimateFor(ACCURATE, MAC.machine, "cpu"));
    const cpuLight = minutesOf(estimateFor(LIGHT, MAC.machine, "cpu"));
    const gpuAccurate = minutesOf(estimateFor(ACCURATE, CUDA_PC.machine, "cuda"));

    assert.ok(cpuAccurate > cpuBalanced, `${cpuAccurate} should exceed ${cpuBalanced}`);
    assert.ok(cpuBalanced >= cpuLight);
    assert.ok(gpuAccurate < cpuAccurate);
    assert.ok(minutesOf(estimateFor(BALANCED, TINY.machine, "cpu")) > cpuBalanced, "2 cores should be slower than 10");
    assert.ok(gpuAccurate >= 1, "an estimate never rounds down to zero");
  });
});

describe("the model cache on disk", () => {
  let cache;

  before(() => {
    cache = mkdtempSync(path.join(tmpdir(), "torah-hf-"));
    // How Hugging Face really lays it out: the weights are a symlink from the
    // snapshot into blobs/, which is where the bytes actually are.
    const small = path.join(cache, "models--Systran--faster-whisper-small");
    mkdirSync(path.join(small, "blobs"), { recursive: true });
    mkdirSync(path.join(small, "snapshots", "abc123"), { recursive: true });
    writeFileSync(path.join(small, "blobs", "deadbeef"), "x".repeat(1234));
    symlinkSync(path.join("..", "..", "blobs", "deadbeef"), path.join(small, "snapshots", "abc123", "model.bin"));

    // An interrupted download: the tree exists, the blob does not.
    const large = path.join(cache, "models--ivrit-ai--whisper-large-v3-ct2");
    mkdirSync(path.join(large, "snapshots", "def456"), { recursive: true });
    symlinkSync(path.join("..", "..", "blobs", "gone"), path.join(large, "snapshots", "def456", "model.bin"));
  });

  after(() => rmSync(cache, { recursive: true, force: true }));

  test("a complete download counts as cached, with its blob size", () => {
    const info = cachedModelInfo("Systran/faster-whisper-small", cache);
    assert.equal(info.cached, true);
    assert.equal(info.bytes, 1234);
  });

  test("a dangling snapshot link is not a cached model", () => {
    const info = cachedModelInfo("ivrit-ai/whisper-large-v3-ct2", cache);
    assert.equal(info.cached, false);
    assert.equal(info.bytes, 0);
  });

  test("a model that was never fetched reports nothing on disk", () => {
    assert.deepEqual(cachedModelInfo("ivrit-ai/whisper-large-v3-turbo-ct2", cache), { cached: false, bytes: null });
  });

  test("removing a model frees its bytes and empties its directory", () => {
    const freed = removeCachedModel("Systran/faster-whisper-small", cache);
    assert.equal(freed, 1234);
    assert.equal(existsSync(path.join(cache, "models--Systran--faster-whisper-small")), false);
    assert.equal(cachedModelInfo("Systran/faster-whisper-small", cache).cached, false);
    // Removing what is not there is not an error — the button stays harmless.
    assert.equal(removeCachedModel("Systran/faster-whisper-small", cache), 0);
  });

  test("model statuses carry the whole catalog, with cache state per model", () => {
    const statuses = modelStatuses(MAC.machine, MAC.runtime, cache);
    assert.deepEqual(statuses.map((m) => m.tier), ["accurate", "balanced", "light"]);
    for (const status of statuses) {
      assert.equal(status.device, "cpu");
      assert.equal(status.download.status, "idle");
      assert.ok(["good", "slow", "no"].includes(status.fit));
      assert.ok(hebrew(status.fitReason) && hebrew(status.estimate));
      assert.equal(typeof status.cached, "boolean");
    }
  });
});

// ---------- The routes ----------

describe("the hardware routes", () => {
  let lib;
  let cache;
  let srv;
  const encoded = (id) => encodeURIComponent(id);

  before(async () => {
    lib = makeLibrary();
    cache = mkdtempSync(path.join(tmpdir(), "torah-hf-route-"));
    srv = await startServer(lib.root, { HF_HUB_CACHE: cache });
  });

  after(async () => {
    await srv.stop();
    lib.cleanup();
    rmSync(cache, { recursive: true, force: true });
  });

  test("GET /api/hardware describes the machine, the catalog and what auto picks", async () => {
    const { status, body } = await srv.get("/api/hardware");
    assert.equal(status, 200);

    assert.ok(body.machine.cores > 0, "a machine with no cores is a broken probe");
    assert.ok(body.machine.memoryBytes > 0);
    assert.ok(typeof body.machine.platform === "string");

    assert.deepEqual(body.models.map((m) => m.tier), ["accurate", "balanced", "light"]);
    const ids = MODELS.map((m) => m.id);
    assert.ok(ids.includes(body.recommendation.model), `${body.recommendation.model} is not in the catalog`);
    assert.ok(hebrew(body.recommendation.reason));

    // Nothing has been configured yet, so the report describes the recommendation.
    assert.equal(body.current.auto, true);
    assert.equal(body.current.model, body.recommendation.model);
    assert.ok(body.probedAt > 0);

    // The test root has no scripts/ and no venv, so the runtime probe is expected
    // to fail — and to say so in English rather than throw.
    assert.equal(typeof body.runtime.cuda, "boolean");
    assert.ok(body.runtime.error === null || typeof body.runtime.error === "string");
  });

  test("GET /api/hardware?refresh=1 re-probes and answers the same shape", async () => {
    const { status, body } = await srv.get("/api/hardware?refresh=1");
    assert.equal(status, 200);
    assert.equal(body.models.length, 3);
  });

  test("GET /api/settings carries the transcription block without losing the old fields", async () => {
    const { status, body } = await srv.get("/api/settings");
    assert.equal(status, 200);
    assert.equal(body.israel, true);
    assert.equal(typeof body.streakThresholdSeconds, "number");
    assert.equal(body.transcribe.auto, true);
    assert.ok(MODELS.some((m) => m.id === body.transcribe.model));
    assert.ok(["cpu", "cuda"].includes(body.transcribe.device));
    assert.ok(body.transcribe.computeType.length > 0);
  });

  test("POST /api/settings rejects a model that is not in the catalog", async () => {
    const { status, body } = await srv.send("POST", "/api/settings", { transcribe: { model: "acme/whisper-xxl" } });
    assert.equal(status, 400);
    assert.equal(body.error, "מודל לא מוכר");
  });

  test("choosing a model by hand turns auto off and sticks", async () => {
    const chosen = "Systran/faster-whisper-small";
    const saved = await srv.send("POST", "/api/settings", { transcribe: { auto: false, model: chosen } });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.transcribe.auto, false);
    assert.equal(saved.body.transcribe.model, chosen);

    const { body } = await srv.get("/api/hardware");
    assert.equal(body.current.auto, false);
    assert.equal(body.current.model, chosen);
    assert.ok(hebrew(body.current.reason));
    // The recommendation is still reported, so the UI can offer to go back to it.
    assert.ok(MODELS.some((m) => m.id === body.recommendation.model));
  });

  test("DELETE refuses the model the next transcription would use", async () => {
    const { status, body } = await srv.send("DELETE", `/api/hardware/models/${encoded("Systran/faster-whisper-small")}`);
    assert.equal(status, 400);
    assert.ok(hebrew(body.error), body.error);
  });

  test("DELETE of a model that was never downloaded answers cleanly", async () => {
    const id = "ivrit-ai/whisper-large-v3-ct2";
    const { status, body } = await srv.send("DELETE", `/api/hardware/models/${encoded(id)}`);
    assert.equal(status, 200);
    assert.deepEqual(body, { removed: true, bytes: 0 });
    // And it went nowhere near the real cache.
    assert.equal(existsSync(path.join(cache, "models--ivrit-ai--whisper-large-v3-ct2")), false);
  });

  test("an id outside the catalog is a 404 on both model routes", async () => {
    const download = await srv.send("POST", `/api/hardware/models/${encoded("acme/nope")}/download`);
    assert.equal(download.status, 404);
    const remove = await srv.send("DELETE", `/api/hardware/models/${encoded("acme/nope")}`);
    assert.equal(remove.status, 404);
  });

  test("POST download answers even with no python runtime — it never hangs", async () => {
    // The throwaway root has no scripts/model_tool.py, so this is the "cannot
    // download" path. What matters is that the route answers in Hebrew instead of
    // starting a 3 GB transfer during a test run.
    const { status, body } = await srv.send("POST", `/api/hardware/models/${encoded(MODELS[1].id)}/download`);
    assert.equal(status, 400);
    assert.ok(hebrew(body.error), body.error);

    const report = await srv.get("/api/hardware");
    assert.equal(report.body.models[1].download.status, "idle");
  });
});
