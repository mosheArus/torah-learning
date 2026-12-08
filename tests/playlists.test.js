// Playlists: a hand-picked, hand-ordered watch list of lessons, addressed by
// uid. The suite runs against a throwaway library like every other route test —
// nothing here plays media, it exercises our wiring only.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;
let uids; // uid per lesson filename, from /api/videos

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
  const { body } = await srv.get("/api/videos");
  uids = new Map(body.map((v) => [v.id, v.uid]));
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

const uidOf = (name) => uids.get(name);

describe("playlists", () => {
  let playlistId;

  test("starts empty", async () => {
    const { status, body } = await srv.get("/api/playlists");
    assert.equal(status, 200);
    assert.deepEqual(body, { playlists: [] });
  });

  test("a playlist needs a name", async () => {
    const { status, body } = await srv.send("POST", "/api/playlists", { title: "   " });
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  test("create with an initial selection keeps the given order", async () => {
    const picked = [lib.lessons[3], lib.lessons[0], lib.lessons[7]].map(uidOf);
    const { status, body } = await srv.send("POST", "/api/playlists", {
      title: "לצפייה השבוע",
      uids: picked,
    });
    assert.equal(status, 200);
    playlistId = body.playlistId;
    assert.equal(body.title, "לצפייה השבוע");
    assert.equal(body.total, 3);
    assert.deepEqual(body.items.map((it) => it.uid), picked);
    // Items carry what the client needs to play them without another lookup.
    assert.ok(body.items[0].playUrl.startsWith("/videos/"));
    assert.equal(body.items[0].missing, false);
  });

  test("adding items appends, and duplicates or unknown uids are skipped", async () => {
    const { status, body } = await srv.send("POST", `/api/playlists/${playlistId}/items`, {
      uids: [uidOf(lib.lessons[0]), uidOf(lib.lessons[5]), "loc:no-such-lesson"],
    });
    assert.equal(status, 200);
    assert.equal(body.added, 1);
    assert.equal(body.skipped, 2);
    assert.equal(body.playlist.total, 4);
    assert.equal(body.playlist.items.at(-1).uid, uidOf(lib.lessons[5]));
  });

  test("an empty add is rejected", async () => {
    const { status } = await srv.send("POST", `/api/playlists/${playlistId}/items`, { uids: [] });
    assert.equal(status, 400);
  });

  test("reorder rewrites positions; unmentioned items keep their place after", async () => {
    const current = (await srv.get("/api/playlists")).body.playlists[0].items.map((it) => it.uid);
    const reversedHead = [current[2], current[1], current[0]];
    const { status } = await srv.send("PATCH", `/api/playlists/${playlistId}`, { order: reversedHead });
    assert.equal(status, 200);
    const after = (await srv.get("/api/playlists")).body.playlists[0].items.map((it) => it.uid);
    assert.deepEqual(after, [...reversedHead, current[3]]);
  });

  test("rename sticks", async () => {
    const { status, body } = await srv.send("PATCH", `/api/playlists/${playlistId}`, { title: "חזרה לפני מבחן" });
    assert.equal(status, 200);
    assert.equal(body.title, "חזרה לפני מבחן");
  });

  test("removing an item shrinks the playlist without touching the lesson", async () => {
    const victim = uidOf(lib.lessons[5]);
    const { status, body } = await srv.send("DELETE", `/api/playlists/${playlistId}/items/${encodeURIComponent(victim)}`);
    assert.equal(status, 200);
    assert.equal(body.removed, 1);
    const { body: list } = await srv.get("/api/playlists");
    assert.equal(list.playlists[0].total, 3);
    assert.ok(!list.playlists[0].items.some((it) => it.uid === victim));
    // The lesson itself is still in the library.
    const { body: videos } = await srv.get("/api/videos");
    assert.ok(videos.some((v) => v.uid === victim));
  });

  test("done lessons are counted per playlist", async () => {
    const done = (await srv.get("/api/playlists")).body.playlists[0].items[0];
    await srv.send("POST", "/api/progress", {
      updates: [{ kind: "local", filename: done.filename, done: true, updatedAt: Date.now() }],
    });
    const { body } = await srv.get("/api/playlists");
    assert.equal(body.playlists[0].done, 1);
  });

  test("a playlist entry survives trashing its file, marked missing, and recovers on restore", async () => {
    const item = (await srv.get("/api/playlists")).body.playlists[0].items[0];
    await srv.send("DELETE", `/api/videos/${encodeURIComponent(item.filename)}`);
    let { body } = await srv.get("/api/playlists");
    let entry = body.playlists[0].items.find((it) => it.uid === item.uid);
    assert.ok(entry, "entry disappeared with its file");
    assert.equal(entry.missing, true);

    const trash = (await srv.get("/api/trash")).body;
    await srv.send("POST", `/api/trash/${encodeURIComponent(trash[0].entryId)}/restore`);
    ({ body } = await srv.get("/api/playlists"));
    entry = body.playlists[0].items.find((it) => it.uid === item.uid);
    assert.equal(entry.missing, false);
  });

  test("unknown playlist ids answer 400, not a crash", async () => {
    assert.equal((await srv.send("PATCH", "/api/playlists/9999", { title: "x" })).status, 400);
    assert.equal((await srv.send("DELETE", "/api/playlists/9999")).status, 400);
    assert.equal((await srv.send("POST", "/api/playlists/9999/items", { uids: ["loc:x"] })).status, 400);
  });

  test("deleting a playlist removes it and its items, not the lessons", async () => {
    const { status, body } = await srv.send("DELETE", `/api/playlists/${playlistId}`);
    assert.equal(status, 200);
    assert.equal(body.deleted, 1);
    assert.deepEqual((await srv.get("/api/playlists")).body, { playlists: [] });
    const { body: videos } = await srv.get("/api/videos");
    assert.equal(videos.length, lib.lessons.length);
  });
});
