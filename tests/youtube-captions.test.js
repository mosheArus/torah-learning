import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isYouTubeUrl, hebrewCaptionTracks, parseCaptions, fetchYouTubeTranscript, saveYouTubeTranscript } from "../apps/server/src/youtubeCaptions.js";

const track = (id, ext = "json3", query = "") => ({ ext, url: `https://www.youtube.com/api/timedtext?id=${id}&lang=he${query}` });
const captions = (text = "בראשית ברא") => JSON.stringify({ events: [{ tStartMs: 1200, dDurationMs: 2300, segs: [{ utf8: text }] }] });

test("YouTube host detection includes short/mobile links and excludes lookalikes and other sites", () => {
  for (const url of ["https://youtu.be/abc", "https://www.youtube.com/watch?v=abc", "https://m.youtube.com/shorts/abc"]) assert.equal(isYouTubeUrl(url), true);
  for (const url of ["https://youtube.com.evil.test/abc", "https://notyoutube.com/abc", "https://manitou.org.il/a", "file://youtube.com/a", "not a URL"]) assert.equal(isYouTubeUrl(url), false);
});

test("native Hebrew creator captions precede automatic captions; translations and other languages are excluded", () => {
  const tracks = hebrewCaptionTracks({
    subtitles: { iw: [track("manual", "vtt"), track("manual")], en: [track("english")] },
    automatic_captions: { he: [track("translated", "json3", "&tlang=he")], "he-orig": [track("auto")] },
  });
  assert.deepEqual(tracks.map((t) => [t.kind, t.language]), [["manual", "iw"], ["automatic", "he-orig"]]);
  assert.equal(tracks[0].formats[0].ext, "json3");
});

test("JSON3 keeps timestamps and joins word segments; invalid and empty events are ignored", () => {
  const segments = parseCaptions(JSON.stringify({ events: [
    {}, { tStartMs: 0, dDurationMs: 100, segs: [{ utf8: "\n" }] },
    { tStartMs: 500, dDurationMs: 500, segs: [{ utf8: "שלום " }, { utf8: "עולם" }] },
    { tStartMs: -1, dDurationMs: 100, segs: [{ utf8: "invalid" }] },
  ] }), "json3");
  assert.deepEqual(segments, [{ start: 0.5, end: 1, text: "שלום עולם" }]);
  assert.throws(() => parseCaptions('{"events":[]}', "json3"), /No usable/);
  assert.throws(() => parseCaptions('<html>blocked</html>', "vtt"), /Invalid/);
});

test("WebVTT strips timestamps and formatting, decodes entities, and normalizes rolling automatic captions", () => {
  const raw = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000 align:start\n<c>שלום &amp; עולם</c>\n\n2\n00:00:03.000 --> 00:00:06.000\n<00:00:03.500>עולם חדש\n\n3\n00:00:06.000 --> 00:00:07.000\nחדש\n";
  assert.deepEqual(parseCaptions(raw, "vtt", { automatic: true }), [
    { start: 1, end: 3, text: "שלום & עולם" }, { start: 3, end: 6, text: "חדש" }, { start: 6, end: 7, text: "חדש" },
  ]);
  assert.equal(parseCaptions(raw, "vtt")[1].text, "עולם חדש", "manual captions must preserve their wording");
});

test("caption fetch prefers the creator and falls back after malformed captions; no native Hebrew means no fetch", async () => {
  const info = { duration: 100, subtitles: { he: [track("creator")] }, automatic_captions: { "he-orig": [track("auto")] } };
  const calls = [];
  const creator = await fetchYouTubeTranscript("https://youtu.be/lesson", { metadata: async () => info, fetchImpl: async (url) => {
    calls.push(url); return new Response(captions());
  } });
  assert.equal(creator.source.kind, "manual");
  assert.equal(creator.duration, 100);
  assert.equal(calls.length, 1);
  const automatic = await fetchYouTubeTranscript("https://youtu.be/lesson", { metadata: async () => info, fetchImpl: async (url) =>
    new Response(url.includes("creator") ? "bad json" : captions("רעיון מהשיעור")) });
  assert.equal(automatic.source.kind, "automatic");
  assert.equal(automatic.segments[0].text, "רעיון מהשיעור");
  const missing = await fetchYouTubeTranscript("https://youtu.be/lesson", {
    metadata: async () => ({ automatic_captions: { he: [track("translated", "json3", "&tlang=he")] } }),
    fetchImpl: async () => assert.fail("must not fetch an automatic translation"),
  });
  assert.equal(missing, null);
});

test("cancellation prevents fetching captions after metadata lookup", async () => {
  const controller = new AbortController();
  await assert.rejects(() => fetchYouTubeTranscript("https://youtu.be/lesson", {
    signal: controller.signal,
    metadata: async () => { controller.abort(); return { subtitles: { he: [track("manual")] } }; },
    fetchImpl: async () => assert.fail("cancelled caption request ran"),
  }), { name: "AbortError" });
});

test("publishing creates the existing JSON/VTT contract, escapes VTT markup, and preserves existing transcripts", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "torah-captions-"));
  try {
    const transcript = { duration: 4, segments: [{ start: 1.001, end: 3.5, text: "שלום <עולם> & תורה" }], source: { provider: "youtube", kind: "manual" } };
    assert.equal(saveYouTubeTranscript(dir, "שיעור 100% (2).mp4", transcript), true);
    const json = path.join(dir, "שיעור 100% (2).json");
    assert.deepEqual(JSON.parse(readFileSync(json, "utf8")), transcript);
    const vtt = readFileSync(path.join(dir, "שיעור 100% (2).vtt"), "utf8");
    assert.match(vtt, /00:00:01.001 --> 00:00:03.500/);
    assert.match(vtt, /&lt;עולם&gt; &amp;/);
    assert.equal(saveYouTubeTranscript(dir, "שיעור 100% (2).mp4", { ...transcript, segments: [] }), false);
    assert.deepEqual(JSON.parse(readFileSync(json, "utf8")), transcript);
    writeFileSync(path.join(dir, "קיים.vtt"), "existing");
    assert.equal(saveYouTubeTranscript(dir, "קיים.mp3", transcript), false);
    assert.ok(readdirSync(dir).every((name) => !name.startsWith(".youtube-")), "no staging files left behind");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
