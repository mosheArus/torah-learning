import { randomUUID } from "node:crypto";
import { get, all, run, tx } from "./db.js";
import { sanitizeTitle, renameToStem, safeMediaName } from "./manage.js";
import { noteRenamed } from "./library.js";

// A "lesson pack" (חבילת שיעורים) is not a new concept in the data model — it is
// the existing filename-derived series, created deliberately: the merge renames
// every chosen file to "<pack> שיעור N" in the order the user set, so parseVideos
// derives one series with the right episode numbers. uid survives every rename,
// which is what keeps progress, playlists and the schedule attached.

// What parseVideos will derive as the series string for "<title> שיעור N" —
// humanizeFilename turns _ and - into spaces, so the guard and the post-merge
// series lookup must compare against this, not against the raw title.
const derivedSeriesOf = (title) =>
  title.replace(/[_-]/g, " ").replace(/\s+/g, " ").trim() || "Videos";

const stageStem = () => `איחוד-${randomUUID()}`;

export function mergePack({ videosDir, subtitlesDir, title, ids, library, resync }) {
  const clean = sanitizeTitle(title);
  if (!clean) throw new Error("צריך שם לחבילה");

  const names = (Array.isArray(ids) ? ids : []).map(safeMediaName);
  if (!names.length || names.some((n) => !n)) throw new Error("רשימת השיעורים לא תקינה");
  if (new Set(names).size !== names.length) throw new Error("שיעור מופיע פעמיים ברשימה");

  const { videos } = library();
  const byId = new Map(videos.map((v) => [v.id, v]));
  for (const n of names) if (!byId.has(n)) throw new Error(`הקובץ לא נמצא בספרייה: ${n}`);

  // A pack name that lands on a series NOT part of this merge would rename files
  // straight into someone else's pack and " (2)"-mangle both. The way to grow an
  // existing pack is to include it in the selection.
  const derived = derivedSeriesOf(clean);
  const selectedSeries = new Set(names.map((n) => byId.get(n).series));
  const clashes = !selectedSeries.has(derived) && videos.some((v) => v.series === derived);
  if (clashes) {
    throw new Error("קיימת כבר חבילה בשם הזה — כדי להוסיף אליה, סמן גם אותה באיחוד, או בחר שם אחר");
  }

  // The series rows these lessons hang off today — needed after the merge to
  // re-point tracks whose source series just emptied out.
  const oldSeriesIds = new Set(
    names
      .map((n) => get("SELECT series_id FROM lesson WHERE filename = ? AND kind = 'local'", n)?.series_id)
      .filter((id) => id !== null && id !== undefined)
  );

  // Two passes: first every file moves to a throwaway unique name, then to its
  // final slot. A single pass would collide with files from the same merge that
  // have not moved yet (reordering [X,Y,Z] to [Y,Z,X] renames Y onto X's name)
  // and uniquePath would "resolve" that with a " (2)" suffix baked into titles.
  const staged = names.map((name) => {
    run("UPDATE lesson SET position_override = NULL WHERE filename = ? AND kind = 'local'", name);
    const res = renameToStem({ videosDir, subtitlesDir, name, stem: stageStem() });
    noteRenamed(name, res.id);
    return { from: name, id: res.id };
  });
  const renamed = staged.map((s, i) => {
    const res = renameToStem({ videosDir, subtitlesDir, name: s.id, stem: `${clean} שיעור ${i + 1}` });
    noteRenamed(s.id, res.id);
    return { from: s.from, to: res.id };
  });

  resync();

  // A track pointing at a series that this merge emptied would surface as
  // "missing source" and its schedule would silently stop — follow the lessons.
  const newSeriesId = get(
    "SELECT series_id FROM series WHERE kind = 'local' AND source_key = ?",
    derived
  )?.series_id;
  const repointed = [];
  if (newSeriesId) {
    for (const sid of oldSeriesIds) {
      if (sid === newSeriesId) continue;
      const left = get("SELECT COUNT(*) c FROM lesson WHERE series_id = ? AND missing_since IS NULL", sid).c;
      if (left) continue;
      for (const t of all("SELECT track_id FROM track WHERE series_id = ?", sid)) {
        run("UPDATE track SET series_id = ? WHERE track_id = ?", newSeriesId, t.track_id);
        repointed.push({ trackId: t.track_id, fromSeriesId: sid });
      }
    }
  }

  return { renamed, seriesTitle: derived, repointed };
}

// Replays a merge backwards from the mapping the merge returned: every file goes
// back to its exact previous name (same two-pass staging), and tracks that were
// followed to the pack go back to their original series.
export function undoMerge({ videosDir, subtitlesDir, renamed, repointed, resync }) {
  const pairs = (Array.isArray(renamed) ? renamed : []).map((p) => ({
    from: safeMediaName(p?.from),
    to: safeMediaName(p?.to),
  }));
  if (!pairs.length || pairs.some((p) => !p.from || !p.to)) throw new Error("רשימת השחזור לא תקינה");

  const staged = pairs.map((p) => {
    run("UPDATE lesson SET position_override = NULL WHERE filename = ? AND kind = 'local'", p.to);
    const res = renameToStem({ videosDir, subtitlesDir, name: p.to, stem: stageStem() });
    noteRenamed(p.to, res.id);
    return { target: p.from, id: res.id };
  });
  const restored = staged.map((s) => {
    const res = renameToStem({ videosDir, subtitlesDir, name: s.id, stem: s.target.slice(0, -4) });
    noteRenamed(s.id, res.id);
    return res.id;
  });

  for (const r of Array.isArray(repointed) ? repointed : []) {
    if (!Number.isInteger(r?.trackId) || !Number.isInteger(r?.fromSeriesId)) continue;
    if (get("SELECT series_id FROM series WHERE series_id = ?", r.fromSeriesId)) {
      run("UPDATE track SET series_id = ? WHERE track_id = ?", r.fromSeriesId, r.trackId);
    }
  }

  resync();
  return { restored };
}

// Ordering an existing pack changes only its saved positions, not its files.
export function reorderPack({ series, ids, library, resync }) {
  const lessons = library().videos.filter(v => v.series === series);
  if (!lessons.length || !Array.isArray(ids) || ids.length !== lessons.length || new Set(ids).size !== ids.length
    || ids.some(id => !lessons.some(v => v.id === id))) {
    throw new Error("רשימת השיעורים השתנתה — רענן את הספרייה ונסה שוב");
  }
  tx(() => ids.forEach((id, position) => {
    run("UPDATE lesson SET position = ?, position_override = ? WHERE filename = ? AND kind = 'local'", position, position, id);
  }));
  resync();
  return { reordered: ids.length };
}
