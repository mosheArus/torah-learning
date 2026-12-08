// Lesson packs: merging series by batch-renaming files to "<pack> שיעור N".
// The suite checks the things a rename can silently break — order, titles free
// of " (2)" suffixes, progress and subtitles following the file, tracks
// following their lessons — plus the undo path.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

const videoNames = async () => (await srv.get("/api/videos")).body.map((v) => v.id);

describe("lesson packs", () => {
  let trackId;
  let firstMerge;
  let secondMerge;

  test("setup: progress, a subtitle sidecar, and a track on the source series", async () => {
    // Progress + subtitles on שיעור 2 — both must survive the renames.
    await srv.send("POST", "/api/progress", {
      updates: [{ filename: "שיחות מניטו שיעור 2.mp3", done: true, updatedAt: Date.now() }],
    });
    writeFileSync(path.join(lib.root, "subtitles", "שיחות מניטו שיעור 2.vtt"), "WEBVTT\n");

    const { body } = await srv.get("/api/tracks");
    const source = body.sources.find((s) => s.title === "שיחות מניטו");
    assert.ok(source, "source series not found");
    const created = await srv.send("POST", "/api/tracks", {
      title: "מסלול שיחות",
      seriesId: source.seriesId,
      perWeek: 3,
    });
    assert.equal(created.status, 200);
    trackId = created.body.trackId;
  });

  test("merge renames in the given order and everything follows the files", async () => {
    // Reversed on purpose: the user dragged שיעור 2 to the front.
    const { status, body } = await srv.send("POST", "/api/videos/merge", {
      title: "שיחות הרב",
      ids: ["שיחות מניטו שיעור 2.mp3", "שיחות מניטו שיעור 1.mp3"],
    });
    assert.equal(status, 200);
    firstMerge = body;
    assert.deepEqual(
      body.renamed.map((p) => p.to),
      ["שיחות הרב שיעור 1.mp3", "שיחות הרב שיעור 2.mp3"]
    );
    assert.equal(body.seriesTitle, "שיחות הרב");

    const videos = (await srv.get("/api/videos")).body;
    const pack = videos.filter((v) => v.series === "שיחות הרב");
    assert.equal(pack.length, 2);
    assert.deepEqual(pack.map((v) => v.episode), [1, 2]);
    assert.ok(!videos.some((v) => v.series === "שיחות מניטו"), "old series should be gone");

    // Progress and subtitles moved with the file that used to be שיעור 2.
    const progress = (await srv.get("/api/progress")).body;
    assert.equal(progress.lessons["שיחות הרב שיעור 1.mp3"]?.done, true);
    assert.equal(pack[0].hasSubtitles, true);
    assert.equal(pack[1].hasSubtitles, false);

    // The track followed its lessons instead of pointing at an empty series.
    const tracks = (await srv.get("/api/tracks")).body.tracks;
    const track = tracks.find((t) => t.trackId === trackId);
    assert.equal(track.seriesTitle, "שיחות הרב");
    assert.equal(track.total, 2);
    assert.equal(track.missingSource, false);
  });

  test("reordering an existing pack never bakes ' (2)' into filenames", async () => {
    const { status, body } = await srv.send("POST", "/api/videos/merge", {
      title: "שיחות הרב",
      ids: ["שיחות הרב שיעור 2.mp3", "שיחות הרב שיעור 1.mp3"],
    });
    assert.equal(status, 200);
    secondMerge = body;
    assert.deepEqual(
      body.renamed.map((p) => p.to),
      ["שיחות הרב שיעור 1.mp3", "שיחות הרב שיעור 2.mp3"]
    );
    for (const name of await videoNames()) {
      assert.ok(!/\(\d+\)/.test(name), `collision suffix leaked into ${name}`);
    }
  });

  test("a pack name that belongs to a series outside the selection is rejected", async () => {
    const { status, body } = await srv.send("POST", "/api/videos/merge", {
      title: "Daf yomi Masechet Chulin",
      ids: ["שיחות הרב שיעור 1.mp3"],
    });
    assert.equal(status, 400);
    assert.ok(body.error.includes("קיימת כבר"), body.error);
  });

  test("bad input answers 400, not a half-done rename", async () => {
    assert.equal((await srv.send("POST", "/api/videos/merge", { title: "", ids: ["שיחות הרב שיעור 1.mp3"] })).status, 400);
    assert.equal((await srv.send("POST", "/api/videos/merge", { title: "חדש", ids: ["לא-קיים.mp3"] })).status, 400);
    assert.equal((await srv.send("POST", "/api/videos/merge", { title: "חדש", ids: [] })).status, 400);
    assert.equal(
      (await srv.send("POST", "/api/videos/merge", { title: "חדש", ids: ["שיחות הרב שיעור 1.mp3", "שיחות הרב שיעור 1.mp3"] })).status,
      400
    );
  });

  test("undo restores the original names and the track's original series", async () => {
    // Undo in reverse order of the merges — each undo assumes the filenames its
    // merge produced are still current.
    const undoReorder = await srv.send("POST", "/api/videos/merge/undo", {
      renamed: secondMerge.renamed,
      repointed: secondMerge.repointed,
    });
    assert.equal(undoReorder.status, 200);

    const { status, body } = await srv.send("POST", "/api/videos/merge/undo", {
      renamed: firstMerge.renamed,
      repointed: firstMerge.repointed,
    });
    assert.equal(status, 200);
    assert.deepEqual(body.restored.sort(), ["שיחות מניטו שיעור 1.mp3", "שיחות מניטו שיעור 2.mp3"].sort());

    const videos = (await srv.get("/api/videos")).body;
    assert.equal(videos.filter((v) => v.series === "שיחות מניטו").length, 2);
    assert.ok(!videos.some((v) => v.series === "שיחות הרב"));

    const progress = (await srv.get("/api/progress")).body;
    assert.equal(progress.lessons["שיחות מניטו שיעור 2.mp3"]?.done, true);

    const track = (await srv.get("/api/tracks")).body.tracks.find((t) => t.trackId === trackId);
    assert.equal(track.seriesTitle, "שיחות מניטו");
    assert.equal(track.missingSource, false);
  });
});
