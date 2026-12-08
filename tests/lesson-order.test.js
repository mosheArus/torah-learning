import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib, srv, original, merged, playlistId;
const titles = ["אמונה ובחירה חופשית", "משמעות התפילה בחיי האדם"];
before(async () => {
  lib = makeLibrary();
  titles.forEach((title, i) => writeFileSync(path.join(lib.videos, title + ".mp4"), "x".repeat(10000 + i)));
  srv = await startServer(lib.root);
  original = (await srv.get("/api/videos")).body.filter(v => titles.includes(v.title));
});
after(async () => { await srv?.stop(); lib?.cleanup(); });

test("merging preserves video titles in the library and existing playlists", async () => {
  const created = await srv.send("POST", "/api/playlists", { title: "לימוד", uids: original.map(v => v.uid) });
  playlistId = created.body.playlistId;
  const result = await srv.send("POST", "/api/videos/merge", { title: "מחשבת ישראל", ids: original.map(v => v.id) });
  assert.equal(result.status, 200);
  merged = result.body;
  const pack = (await srv.get("/api/videos")).body.filter(v => v.series === "מחשבת ישראל");
  assert.deepEqual(pack.map(v => v.title), original.map(v => v.title));
  assert.deepEqual(pack.map(v => v.uid), original.map(v => v.uid));
  const playlist = (await srv.get("/api/playlists")).body.playlists.find(p => p.playlistId === playlistId);
  assert.deepEqual(playlist.items.map(v => v.title), original.map(v => v.title));
});

test("pack order survives restart without renaming files or changing an independent playlist", async () => {
  const before = readdirSync(lib.videos).sort();
  const ids = merged.renamed.map(p => p.to).reverse();
  const result = await srv.send("POST", "/api/videos/order", { series: "מחשבת ישראל", ids });
  assert.equal(result.status, 200);
  await srv.stop();
  srv = await startServer(lib.root);
  const pack = (await srv.get("/api/videos")).body.filter(v => v.series === "מחשבת ישראל");
  assert.deepEqual(pack.map(v => v.id), ids);
  assert.deepEqual(pack.map(v => v.title), original.map(v => v.title).reverse());
  assert.deepEqual(readdirSync(lib.videos).sort(), before);
  const playlist = (await srv.get("/api/playlists")).body.playlists.find(p => p.playlistId === playlistId);
  assert.deepEqual(playlist.items.map(v => v.uid), original.map(v => v.uid));
});

test("stale, duplicate or cross-series ordering is rejected without changing the saved order", async () => {
  const ids = merged.renamed.map(p => p.to).reverse();
  for (const invalid of [[], [ids[0]], [ids[0], ids[0]], [ids[0], lib.lessons[0]]]) {
    assert.equal((await srv.send("POST", "/api/videos/order", { series: "מחשבת ישראל", ids: invalid })).status, 400);
  }
  assert.deepEqual((await srv.get("/api/videos")).body.filter(v => v.series === "מחשבת ישראל").map(v => v.id), ids);
});

test("undo and an explicit later rename keep the intended titles", async () => {
  assert.equal((await srv.send("POST", "/api/videos/merge/undo", merged)).status, 200);
  const result = await srv.send("POST", `/api/videos/${encodeURIComponent(original[0].id)}/rename`, { title: "שם מתוקן" });
  assert.equal(result.status, 200);
  const video = (await srv.get("/api/videos")).body.find(v => v.uid === original[0].uid);
  assert.equal(video.title, "שם מתוקן");
});
