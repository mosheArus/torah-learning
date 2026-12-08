// Shared scaffolding for the regression suite.
//
// The point of these tests is confidence that the app still holds together after
// a change — routes answer, modules link, identity survives. They deliberately do
// NOT download anything or run a transcription: those need yt-dlp, ffmpeg and a
// 1.5 GB whisper model, they take minutes, and they exercise other people's code.
// What is tested is our own wiring around them.

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// A library built out of near-empty files. Nothing here is ever played, so a few
// bytes stand in for a lesson perfectly well and the suite stays instant.
export function makeLibrary() {
  const root = mkdtempSync(path.join(tmpdir(), "torah-test-"));
  const videos = path.join(root, "downloaded_videos");
  mkdirSync(videos, { recursive: true });
  mkdirSync(path.join(root, "subtitles"), { recursive: true });

  // Enough of a series that a month of scheduling has something to run through —
  // with only three, a projection test cannot tell "advances correctly" apart from
  // "ran out of lessons".
  const lessons = [
    ...Array.from({ length: 10 }, (_, i) => `Daf_yomi_Masechet_Chulin_page_${53 + i}.mp4`),
    "שיחות מניטו שיעור 1.mp3",
    "שיחות מניטו שיעור 2.mp3",
  ];
  // Distinct sizes: adoption of an externally renamed lesson matches on size, and
  // identical files would make that ambiguous by design.
  lessons.forEach((name, i) => writeFileSync(path.join(videos, name), "x".repeat(1000 + i)));

  writeFileSync(
    path.join(root, "manitou_all_links.md"),
    [
      "## 🎧 שיעורי אודיו",
      "### בראשית",
      "- שיעור א: https://manitou.org.il/arcive/mp3/bereshit-1 | media: https://manitou.org.il/files/bereshit-1.mp3",
      "- שיעור ב: https://manitou.org.il/arcive/mp3/bereshit-2",
      "### שמות",
      "- שיעור א: https://manitou.org.il/arcive/mp3/shemot-1",
      "",
      "## 📖 פרשיות השבוע",
      "### נח",
      "- פרשת נח: https://manitou.org.il/arcive/pash/noach",
      "",
    ].join("\n")
  );

  return { root, videos, lessons, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Boots the real entry point as a child process, exactly the way `pnpm start`
// does — so the version guard, the launcher and the migration all run for real.
// `env` is for the environment a test needs to fence off — HF_HUB_CACHE, so a
// model delete can never reach the real 1.5 GB download in ~/.cache.
export async function startServer(root, env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(REPO, "apps/server/src/index.js")], {
    env: { ...process.env, TORAH_ROOT: root, PORT: String(port), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited early (${child.exitCode}):\n${output}`);
    try {
      const res = await fetch(`${base}/api/videos`);
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`server never came up:\n${output}`);
    await new Promise((r) => setTimeout(r, 50));
  }

  return {
    base,
    port,
    output: () => output,
    async stop() {
      child.kill("SIGTERM");
      await new Promise((r) => child.once("exit", r));
    },
    // Small wrappers so a test reads as what it is checking, not as fetch plumbing.
    async get(pathname) {
      const res = await fetch(base + pathname);
      const text = await res.text();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: res.status, body, text };
    },
    async send(method, pathname, payload) {
      const res = await fetch(base + pathname, {
        method,
        headers: payload === undefined ? {} : { "Content-Type": "application/json" },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      const text = await res.text();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: res.status, body, text };
    },
  };
}
