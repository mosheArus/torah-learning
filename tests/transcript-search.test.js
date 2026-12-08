// Full-text search across the whisper transcripts. The index is a lazy cache of
// subtitles/*.json refreshed by mtime, so the suite exercises exactly the three
// things that can rot: fresh files get indexed, edited files get re-indexed,
// and lessons that leave the library leave the results.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, utimesSync } from "node:fs";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

let lib;
let srv;

const writeTranscript = (stem, segments, mtimeSec) => {
  const file = path.join(lib.root, "subtitles", `${stem}.json`);
  writeFileSync(file, JSON.stringify({ duration: 600, segments }, null, 0));
  // mtime drives re-indexing; force distinct stamps so edits are always seen.
  utimesSync(file, new Date(mtimeSec * 1000), new Date(mtimeSec * 1000));
};

before(async () => {
  lib = makeLibrary();
  srv = await startServer(lib.root);
});

after(async () => {
  await srv.stop();
  lib.cleanup();
});

describe("transcript search", () => {
  test("finds a phrase, with the lesson and the exact second", async () => {
    writeTranscript("Daf_yomi_Masechet_Chulin_page_53", [
      { start: 12.5, end: 20, text: "היום נדבר על עקדת יצחק ומשמעותה" },
      { start: 95, end: 100, text: "ובזה מסתיים העניין הראשון" },
    ], 1_000_000);
    writeTranscript("שיחות מניטו שיעור 1", [
      { start: 33, end: 40, text: "העקדה מלמדת אותנו על אמונה" },
    ], 1_000_001);

    const { status, body } = await srv.get(`/api/search/transcripts?q=${encodeURIComponent("עקדת יצחק")}`);
    assert.equal(status, 200);
    assert.equal(body.lessons.length, 1);
    const hit = body.lessons[0];
    assert.equal(hit.id, "Daf_yomi_Masechet_Chulin_page_53.mp4");
    assert.ok(hit.uid.startsWith("loc:"));
    assert.equal(hit.matches[0].start, 12.5);
    assert.match(hit.matches[0].text, /עקדת יצחק/);
  });

  test("prefix matching: a partial Hebrew token still hits", async () => {
    const { body } = await srv.get(`/api/search/transcripts?q=${encodeURIComponent("אמונ")}`);
    assert.equal(body.lessons.length, 1);
    assert.equal(body.lessons[0].id, "שיחות מניטו שיעור 1.mp3");
  });

  test("an edited transcript is re-indexed: old text gone, new text found", async () => {
    writeTranscript("Daf_yomi_Masechet_Chulin_page_53", [
      { start: 5, end: 9, text: "פתיחה על הלכות שחיטה" },
    ], 1_000_500);

    const gone = await srv.get(`/api/search/transcripts?q=${encodeURIComponent("עקדת")}`);
    assert.equal(gone.body.lessons.length, 0, "stale segments survived a re-index");

    const found = await srv.get(`/api/search/transcripts?q=${encodeURIComponent("שחיטה")}`);
    assert.equal(found.body.lessons.length, 1);
    assert.equal(found.body.lessons[0].matches[0].start, 5);
  });

  test("a lesson moved to the trash drops out of the results", async () => {
    await srv.send("DELETE", `/api/videos/${encodeURIComponent("שיחות מניטו שיעור 1.mp3")}`);
    const { body } = await srv.get(`/api/search/transcripts?q=${encodeURIComponent("אמונה")}`);
    assert.equal(body.lessons.length, 0);
  });

  test("an empty query answers calmly with nothing", async () => {
    const { status, body } = await srv.get("/api/search/transcripts?q=");
    assert.equal(status, 200);
    assert.deepEqual(body.lessons, []);
  });

  test("quotes and FTS syntax in the query cannot break the search", async () => {
    const { status } = await srv.get(`/api/search/transcripts?q=${encodeURIComponent('"שחיטה OR NEAR(')}`);
    assert.equal(status, 200);
  });
});
