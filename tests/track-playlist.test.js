// Tracks built on playlists: the picker offers playlists first, the schedule
// walks the playlist in the user's order (not series order), and a playlist
// that a track depends on cannot be deleted out from under it.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;
let playlistId;
let trackId;

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

describe("playlist-backed tracks", () => {
  test("sources offer playlists first, and hide single-lesson local series", async () => {
    // A lone download becomes a one-lesson "series" — noise, not a track source.
    writeFileSync(path.join(lib.videos, "שיעור בודד על אמונה.mp4"), "x".repeat(4000));

    const videos = (await srv.get("/api/videos")).body;
    const uids = new Map(videos.map((v) => [v.id, v.uid]));
    // Deliberately reversed: the playlist's order is the point.
    const picked = [
      "Daf_yomi_Masechet_Chulin_page_55.mp4",
      "Daf_yomi_Masechet_Chulin_page_54.mp4",
      "Daf_yomi_Masechet_Chulin_page_53.mp4",
    ].map((n) => uids.get(n));
    const created = await srv.send("POST", "/api/playlists", { title: "חזרה הפוכה", uids: picked });
    assert.equal(created.status, 200);
    playlistId = created.body.playlistId;

    const { body } = await srv.get("/api/tracks");
    assert.equal(body.sources[0].kind, "playlist", "playlists should lead the picker");
    assert.equal(body.sources[0].title, "חזרה הפוכה");
    assert.equal(body.sources[0].remaining, 3);
    assert.ok(
      !body.sources.some((s) => s.title === "שיעור בודד על אמונה"),
      "a single-lesson local series leaked into the picker"
    );
    // Multi-lesson series are still offered.
    assert.ok(body.sources.some((s) => s.title === "שיחות מניטו"));
  });

  test("a track on a playlist counts and walks the playlist's own order", async () => {
    const res = await srv.send("POST", "/api/tracks", {
      title: "מסלול מהפלייליסט",
      playlistId,
      perWeek: 5,
    });
    assert.equal(res.status, 200);
    trackId = res.body.trackId;
    assert.equal(res.body.seriesKind, "playlist");
    assert.equal(res.body.seriesTitle, "חזרה הפוכה");
    assert.equal(res.body.total, 3);
    // Playlist order, not filename/episode order: page 55 leads.
    assert.match(res.body.nextUp[0].title, /page 55/);

    const today = (await srv.get("/api/schedule/today")).body;
    const fromTrack = today.items.find((i) => i.trackId === trackId);
    assert.ok(fromTrack, "the playlist track put nothing in today's plan");
    assert.match(fromTrack.title, /page 55/);
  });

  test("finishing the first lesson advances to the next in playlist order", async () => {
    await srv.send("POST", "/api/progress", {
      updates: [{ filename: "Daf_yomi_Masechet_Chulin_page_55.mp4", done: true, updatedAt: Date.now() }],
    });
    const track = (await srv.get("/api/tracks")).body.tracks.find((t) => t.trackId === trackId);
    assert.equal(track.done, 1);
    assert.match(track.nextUp[0].title, /page 54/);
  });

  test("a playlist a track depends on refuses deletion, with a reason", async () => {
    const { status, body } = await srv.send("DELETE", `/api/playlists/${playlistId}`);
    assert.equal(status, 400);
    assert.ok(body.error.includes("מסלול"), body.error);

    // Removing the track frees the playlist.
    assert.equal((await srv.send("DELETE", `/api/tracks/${trackId}?purge=1`)).status, 200);
    assert.equal((await srv.send("DELETE", `/api/playlists/${playlistId}`)).status, 200);
  });
});
