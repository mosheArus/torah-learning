// The lesson registry, tested directly. These are the rules that let a study
// schedule point at a lesson and still find it weeks later, so they get more
// scrutiny than a route does.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { renameSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { makeLibrary, REPO } from "./helpers.js";

const SRC = path.join(REPO, "apps/server/src");
const { openDatabase, closeDatabase, get, run } = await import(path.join(SRC, "db.js"));
const lib = await import(path.join(SRC, "library.js"));
const progress = await import(path.join(SRC, "progress.js"));

let fixture;
let args;

before(() => {
  fixture = makeLibrary();
  args = {
    videosDir: fixture.videos,
    subtitlesDir: path.join(fixture.root, "subtitles"),
    catalogPath: path.join(fixture.root, "manitou_all_links.md"),
  };
  openDatabase(path.join(fixture.root, "data"));
});

after(() => {
  closeDatabase();
  fixture.cleanup();
});

const rescan = () => {
  lib.invalidateLibraryCache();
  return lib.syncLibrary(args);
};

describe("scanning", () => {
  test("registers every local lesson and every catalog lesson", () => {
    const { videos } = lib.syncLibrary(args);
    assert.equal(videos.length, fixture.lessons.length);
    assert.ok(videos.every((v) => v.uid?.startsWith("loc:")));
    assert.equal(get("SELECT COUNT(*) c FROM lesson WHERE kind='catalog'").c, 4);
    assert.equal(get("SELECT COUNT(*) c FROM series").c, 5); // 2 local + 3 catalog
  });

  test("a second scan with nothing changed is served from cache", () => {
    const t0 = process.hrtime.bigint();
    lib.syncLibrary(args);
    const micros = Number(process.hrtime.bigint() - t0) / 1000;
    assert.ok(micros < 2000, `cached scan took ${micros.toFixed(0)}µs`);
  });

  test("uids are stable across a forced rescan", () => {
    const before = new Map(lib.syncLibrary(args).videos.map((v) => [v.id, v.uid]));
    for (const v of rescan().videos) assert.equal(v.uid, before.get(v.id), `${v.id} was re-issued a uid`);
  });

  test("a new file gets a uid without disturbing the others", () => {
    const before = new Map(rescan().videos.map((v) => [v.id, v.uid]));
    writeFileSync(path.join(fixture.videos, "חדש לגמרי.mp4"), "y".repeat(4242));
    const after = rescan().videos;
    assert.equal(after.length, before.size + 1);
    for (const v of after) if (before.has(v.id)) assert.equal(v.uid, before.get(v.id));
    rmSync(path.join(fixture.videos, "חדש לגמרי.mp4"));
    rescan();
  });
});

describe("identity", () => {
  test("a lesson renamed outside the app is adopted, in one scan", () => {
    const target = fixture.lessons[0];
    const uid = lib.uidForFilename(target);
    assert.ok(uid);

    renameSync(path.join(fixture.videos, target), path.join(fixture.videos, "renamed_in_finder.mp4"));
    rescan();

    assert.equal(lib.uidForFilename("renamed_in_finder.mp4"), uid, "a duplicate lesson was created instead");
    // Retired rows are kept on purpose, so only the present ones are counted here.
    assert.equal(
      get("SELECT COUNT(*) c FROM lesson WHERE kind='local' AND missing_since IS NULL").c,
      fixture.lessons.length
    );

    renameSync(path.join(fixture.videos, "renamed_in_finder.mp4"), path.join(fixture.videos, target));
    rescan();
    assert.equal(lib.uidForFilename(target), uid);
  });

  test("a lesson whose file disappears keeps its row so progress is not orphaned", () => {
    const target = fixture.lessons[1];
    const uid = lib.uidForFilename(target);
    progress.applyUpdates([{ filename: target, positionSec: 250, updatedAt: 1 }]);

    const stashed = path.join(fixture.root, "stashed.mp4");
    renameSync(path.join(fixture.videos, target), stashed);
    rescan();

    assert.equal(lib.uidForFilename(target), null, "a vanished file is still reported as present");
    assert.ok(get("SELECT uid FROM lesson WHERE uid = ?", uid), "the row was deleted with the file");
    assert.equal(get("SELECT position_sec p FROM lesson_progress WHERE uid = ?", uid).p, 250);

    renameSync(stashed, path.join(fixture.videos, target));
    rescan();
    assert.equal(lib.uidForFilename(target), uid, "the lesson did not reattach when its file came back");
    assert.equal(progress.getAllProgress().lessons[target].positionSec, 250);
  });

  test("a catalog uid is derived from the URL, so it never needs reconciling", () => {
    const url = "https://manitou.org.il/arcive/mp3/bereshit-2";
    const first = lib.catalogUid(url);
    rescan();
    assert.equal(lib.catalogUid(url), first);
    assert.ok(get("SELECT uid FROM lesson WHERE uid = ?", first));
  });

  test("hand-edited metadata survives a scan, which is the seam series editing needs", () => {
    // Once the user can rename a series or move a lesson between series, the
    // library scan must stop overwriting what they set. pinned_meta is that flag,
    // and it has to work before the feature is built on top of it.
    const series = get("SELECT series_id, title FROM series WHERE kind = 'local' LIMIT 1");
    run("UPDATE series SET title = ?, pinned_meta = 1 WHERE series_id = ?", "שם שהמשתמש בחר", series.series_id);

    const lesson = get("SELECT uid, title FROM lesson WHERE kind = 'local' AND filename IS NOT NULL LIMIT 1");
    run("UPDATE lesson SET title = ?, pinned_meta = 1 WHERE uid = ?", "כותרת ידנית", lesson.uid);

    rescan();

    assert.equal(get("SELECT title FROM series WHERE series_id = ?", series.series_id).title, "שם שהמשתמש בחר");
    assert.equal(get("SELECT title FROM lesson WHERE uid = ?", lesson.uid).title, "כותרת ידנית");

    run("UPDATE series SET title = ?, pinned_meta = 0 WHERE series_id = ?", series.title, series.series_id);
    run("UPDATE lesson SET title = ?, pinned_meta = 0 WHERE uid = ?", lesson.title, lesson.uid);
    rescan();
    assert.equal(get("SELECT title FROM lesson WHERE uid = ?", lesson.uid).title, lesson.title,
      "an unpinned lesson stopped being refreshed by the scan");
  });
});

describe("progress rules", () => {
  test("done is monotonic across an import, so a re-import cannot un-complete a lesson", () => {
    const target = fixture.lessons[2];
    progress.applyUpdates([{ filename: target, done: true, updatedAt: 500 }]);
    progress.importLegacy({ progress: { [target]: { time: 5, done: false, updatedAt: 99999 } } });
    assert.equal(progress.getAllProgress().lessons[target].done, true);
  });

  test("clearAllProgress only clears the kind it was asked for", () => {
    progress.applyUpdates([
      { filename: fixture.lessons[3], positionSec: 10, updatedAt: 1 },
      { url: "https://manitou.org.il/arcive/mp3/shemot-1", positionSec: 20, updatedAt: 1 },
    ]);
    progress.clearAllProgress({ local: true });
    const after = progress.getAllProgress();
    assert.equal(Object.keys(after.lessons).length, 0);
    assert.ok(Object.keys(after.catalog).length > 0, "catalog progress was cleared too");

    progress.clearAllProgress({ catalog: true });
    assert.equal(Object.keys(progress.getAllProgress().catalog).length, 0);
  });

  test("clearAllProgress with neither flag is a no-op", () => {
    progress.applyUpdates([{ filename: fixture.lessons[3], positionSec: 10, updatedAt: 1 }]);
    assert.equal(progress.clearAllProgress({}), 0);
    assert.ok(progress.getAllProgress().lessons[fixture.lessons[3]]);
  });
});
