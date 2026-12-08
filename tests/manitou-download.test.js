import { test, mock } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeLibrary } from "./helpers.js";
import { openDatabase, closeDatabase } from "../apps/server/src/db.js";
import { enqueueDownload, getDownloadJob } from "../apps/server/src/download.js";
import { registerDownloadedLesson, syncLibrary, invalidateLibraryCache } from "../apps/server/src/library.js";

test("Manitou supplies its exact page title through the common registry, even with a numbered filename and an existing catalog entry", async () => {
  const lib = makeLibrary();
  const pageUrl = "https://manitou.org.il/arcive/mp3/bereshit-1";
  const sourceTitle = 'שם המקור: "פתיחה" — שיעור 14';
  const options = { videosDir: lib.videos, subtitlesDir: path.join(lib.root, "subtitles"), catalogPath: path.join(lib.root, "manitou_all_links.md") };
  const fetchMock = mock.method(globalThis, "fetch", async (url) => {
    if (url === pageUrl) return new Response('<title>שם המקור: &quot;פתיחה&quot; — שיעור 14 - מכון מניטו</title><audio src="/files/lesson.mp3"></audio>');
    assert.equal(url, "https://manitou.org.il/files/lesson.mp3");
    return new Response("local fixture", { headers: { "Content-Length": "13" } });
  });
  try {
    openDatabase(path.join(lib.root, "data"));
    const job = enqueueDownload({
      ...options, url: pageUrl, filenameTitle: "סדרה שיעור 1",
      onDownloaded: metadata => registerDownloadedLesson(metadata, options),
    });
    const deadline = Date.now() + 5000;
    while (!["done", "error"].includes(getDownloadJob(job.jobId).status)) {
      assert.ok(Date.now() < deadline, "download did not finish");
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const result = getDownloadJob(job.jobId);
    assert.equal(result.status, "done", result.error);
    assert.equal(result.title, sourceTitle);
    assert.equal(result.filename, "סדרה שיעור 1.mp3");
    const video = syncLibrary(options).videos.find(v => v.id === result.filename);
    assert.equal(video.title, sourceTitle);
    assert.equal(video.sourceTitle, sourceTitle);
    assert.equal(video.sourceUrl, pageUrl);
  } finally {
    fetchMock.mock.restore();
    closeDatabase();
    invalidateLibraryCache();
    lib.cleanup();
  }
});
