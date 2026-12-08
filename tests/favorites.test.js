import { after, before, test } from "node:test";
import assert from "node:assert/strict";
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

test("favorites persist for catalog series and local lessons", async () => {
  const catalog = (await srv.get("/api/catalog")).body;
  const catalogKey = `catalog:${catalog[0].title}||${catalog[0].series[0].title}`;
  const video = (await srv.get("/api/videos")).body[0];

  assert.deepEqual((await srv.get("/api/favorites")).body, { series: [], lessons: [] });

  const series = await srv.send("POST", "/api/favorites", {
    type: "series", key: catalogKey, favorite: true,
  });
  assert.equal(series.status, 200);
  assert.deepEqual(series.body.series, [catalogKey]);

  const lesson = await srv.send("POST", "/api/favorites", {
    type: "lesson", key: video.uid, favorite: true,
  });
  assert.equal(lesson.status, 200);
  assert.deepEqual(lesson.body.lessons, [video.uid]);

  const removed = await srv.send("POST", "/api/favorites", {
    type: "series", key: catalogKey, favorite: false,
  });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.body, { favorite: false, series: [], lessons: [video.uid] });

  assert.equal((await srv.send("POST", "/api/favorites", { type: "other", key: "x", favorite: true })).status, 400);
});
