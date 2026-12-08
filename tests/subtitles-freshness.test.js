// A finished transcription only ADDS a sidecar file in subtitles/ — it touches
// neither the videos directory nor the catalog. The library cache used to key
// only on those two, so hasSubtitles stayed false until an unrelated change
// (the bug: a fresh transcript never showed up without a server restart).

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;
const NAME = "שיחות מניטו שיעור 1.mp3";
const stem = NAME.slice(0, -4);

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

describe("subtitles freshness", () => {
  test("a sidecar written after the first request flips hasSubtitles without any other change", async () => {
    const first = (await srv.get("/api/videos")).body.find((v) => v.id === NAME);
    assert.equal(first.hasSubtitles, false, "no sidecar yet");

    // The transcriber's only footprint: a .vtt (and .json) landing in subtitles/.
    writeFileSync(path.join(lib.root, "subtitles", `${stem}.vtt`), "WEBVTT\n");

    const second = (await srv.get("/api/videos")).body.find((v) => v.id === NAME);
    assert.equal(second.hasSubtitles, true, "the new sidecar must be seen on the very next request");
  });

  test("deleting the sidecar flips it back", async () => {
    unlinkSync(path.join(lib.root, "subtitles", `${stem}.vtt`));
    const third = (await srv.get("/api/videos")).body.find((v) => v.id === NAME);
    assert.equal(third.hasSubtitles, false);
  });
});
