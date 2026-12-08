import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { run, get, all, tx } from "./db.js";

// Full-text search over every transcript in the library. The FTS table is only
// a cache of subtitles/*.json: each file is (re)indexed when its mtime changes
// and dropped when it disappears, so the index is refreshed lazily on search —
// no hook into the transcriber is needed, and a hand-edited transcript just works.

export function syncTranscriptIndex(subtitlesDir) {
  const files = existsSync(subtitlesDir)
    ? readdirSync(subtitlesDir).filter((f) => f.endsWith(".json"))
    : [];
  const seen = new Set();

  tx(() => {
    for (const file of files) {
      const stem = file.slice(0, -5);
      seen.add(stem);
      const mtime = Math.round(statSync(path.join(subtitlesDir, file)).mtimeMs);
      const row = get("SELECT mtime_ms FROM transcript_file WHERE stem = ?", stem);
      if (row && row.mtime_ms === mtime) continue;

      let segments;
      try {
        const parsed = JSON.parse(readFileSync(path.join(subtitlesDir, file), "utf-8"));
        segments = Array.isArray(parsed.segments) ? parsed.segments : [];
      } catch (err) {
        // A half-written file (transcription mid-flight) is left for next time.
        console.warn(`transcript index: skipping unreadable ${file}: ${err.message}`);
        continue;
      }

      run("DELETE FROM transcript_fts WHERE stem = ?", stem);
      let count = 0;
      for (const seg of segments) {
        const text = String(seg?.text || "").trim();
        if (!text) continue;
        run("INSERT INTO transcript_fts (text, stem, start_sec) VALUES (?, ?, ?)", text, stem, seg.start || 0);
        count++;
      }
      run(
        `INSERT INTO transcript_file (stem, mtime_ms, segment_count) VALUES (?, ?, ?)
         ON CONFLICT(stem) DO UPDATE SET mtime_ms = excluded.mtime_ms, segment_count = excluded.segment_count`,
        stem, mtime, count
      );
    }

    // A deleted transcript leaves the index with it.
    for (const row of all("SELECT stem FROM transcript_file")) {
      if (seen.has(row.stem)) continue;
      run("DELETE FROM transcript_fts WHERE stem = ?", row.stem);
      run("DELETE FROM transcript_file WHERE stem = ?", row.stem);
    }
  });
}

// User text → an FTS5 query: every token quoted (so punctuation cannot break the
// syntax) and prefix-matched, which is what makes as-you-type Hebrew feel right.
function ftsQuery(raw) {
  const tokens = String(raw || "")
    .split(/\s+/)
    .map((t) => t.replace(/"/g, "").trim())
    .filter(Boolean);
  if (!tokens.length) return null;
  return tokens.map((t) => `"${t}"*`).join(" ");
}

// Best-ranked segments, grouped per transcript in rank order. The caller maps
// stems onto live library videos (a trashed lesson has no business in results).
export function searchTranscripts(query, { limit = 120, perLesson = 5 } = {}) {
  const fts = ftsQuery(query);
  if (!fts) return [];

  const rows = all(
    "SELECT stem, start_sec, text FROM transcript_fts WHERE transcript_fts MATCH ? ORDER BY rank LIMIT ?",
    fts, limit
  );

  const byStem = new Map();
  for (const row of rows) {
    if (!byStem.has(row.stem)) byStem.set(row.stem, { stem: row.stem, total: 0, matches: [] });
    const hit = byStem.get(row.stem);
    hit.total++;
    if (hit.matches.length < perLesson) {
      hit.matches.push({ start: row.start_sec || 0, text: row.text });
    }
  }
  // Within a lesson, snippets read best in play order.
  for (const hit of byStem.values()) hit.matches.sort((a, b) => a.start - b.start);
  return [...byStem.values()];
}
