import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { makeLibrary, startServer } from "./helpers.js";

// Recreate the schemas that were actually shipped, including the early v8
// without source_url. All schema changes below touch throwaway libraries only.
for (const schema of ["v7", "v8-title-only", "v8-complete"]) {
  test(`library survives migration from ${schema} and another restart`, async () => {
    const lib = makeLibrary();
    let srv;
    try {
      // This also exercises all migrations on a fresh database.
      srv = await startServer(lib.root);
      const initial = await srv.get("/api/videos");
      assert.equal(initial.status, 200);
      assert.equal(initial.body.length, lib.lessons.length);
      const lesson = initial.body[0];
      const playlist = await srv.send("POST", "/api/playlists", {
        title: "רשימה שנשמרת בשדרוג",
        uids: [lesson.uid],
      });
      assert.equal(playlist.status, 200);
      const progress = await srv.send("POST", "/api/progress", {
        updates: [{ filename: lesson.id, positionSec: 120, durationSec: 600, updatedAt: 1000 }],
      });
      assert.equal(progress.status, 200);
      const savedProgress = (await srv.get("/api/progress")).body;
      await srv.stop();
      srv = null;

      const db = new DatabaseSync(path.join(lib.root, "data", "torah.db"));
      const title = "שם הסרטון המקורי — עם סימני פיסוק!";
      const sourceUrl = "https://example.test/original-video";
      try {
        // A fresh fixture now includes the knowledge schema. Remove it and
        // its seed marker before reconstructing a pre-v9 installation.
        db.exec(`DROP TRIGGER preserve_routine_link;
          DROP TABLE voice_timeline;
          DROP TABLE voice_weekly_reflection;
          DROP TABLE voice_entry_creation;
          DROP TABLE voice_creation;
          DROP TABLE voice_practice;
          DROP TABLE voice_entry_version;
          DROP TABLE voice_entry;
          DROP TABLE voice_question_version;
          DROP TABLE voice_question;
          DROP TABLE voice_direction_version;
          DROP TABLE voice_direction;
          DROP TABLE ai_skill;
          DROP TABLE book_import;
          DROP TABLE knowledge_book;
          DROP TABLE text_plan_source;
          DROP TABLE sefaria_book;
          DROP TABLE routine_action;
          DROP TABLE study_aid;
          DROP TABLE routine_completion;
          DROP TABLE daily_routine;
          DELETE FROM setting WHERE key = 'daily.routines.v1';
          DROP TABLE knowledge_edge;
          DROP TABLE knowledge_card;
          DROP TABLE knowledge_event;
          DROP TABLE knowledge_node;
          DELETE FROM setting WHERE key = 'knowledge.library.v1';`);
        db.prepare("UPDATE lesson SET title = ?, display_title = ?, source_title = ?, source_url = ? WHERE uid = ?")
          .run(title, title, title, sourceUrl, lesson.uid);
        if (schema !== "v8-complete") db.exec("ALTER TABLE lesson DROP COLUMN source_url");
        if (schema === "v7") db.exec("ALTER TABLE lesson DROP COLUMN source_title");
        db.exec(`PRAGMA user_version = ${schema === "v7" ? 7 : 8}`);
      } finally {
        db.close();
      }

      // First restart repairs the schema; the second must not try to add an
      // existing column. Identity, names, progress and playlist membership stay.
      for (let restart = 0; restart < 2; restart++) {
        srv = await startServer(lib.root);
        const videos = await srv.get("/api/videos");
        assert.equal(videos.status, 200);
        assert.equal(videos.body.length, lib.lessons.length);
        const restored = videos.body.find((video) => video.uid === lesson.uid);
        assert.ok(restored);
        assert.equal(restored.id, lesson.id);
        assert.equal(restored.title, title);
        assert.equal(restored.sourceTitle, schema === "v7" ? null : title);
        assert.equal(restored.sourceUrl, schema === "v8-complete" ? sourceUrl : null);
        assert.deepEqual((await srv.get("/api/progress")).body, savedProgress);
        const playlists = await srv.get("/api/playlists");
        assert.equal(playlists.status, 200);
        assert.equal(playlists.body.playlists.length, 1);
        assert.equal(playlists.body.playlists[0].playlistId, playlist.body.playlistId);
        assert.equal(playlists.body.playlists[0].items[0].uid, lesson.uid);
        assert.equal(playlists.body.playlists[0].items[0].title, title);
        const catalog = await srv.get("/api/catalog");
        assert.equal(catalog.status, 200);
        assert.equal(catalog.body.length, 2);
        const knowledge = await srv.get("/api/knowledge");
        assert.equal(knowledge.status, 200);
        assert.ok(knowledge.body.nodes.some(node => node.title.includes("חולין")));
        await srv.stop();
        srv = null;
      }

      const upgraded = new DatabaseSync(path.join(lib.root, "data", "torah.db"), { readOnly: true });
      try {
        assert.ok(upgraded.prepare("PRAGMA user_version").get().user_version >= 9);
        const columns = upgraded.prepare("PRAGMA table_info(lesson)").all().map((column) => column.name);
        assert.ok(columns.includes("source_title"));
        assert.ok(columns.includes("source_url"));
      } finally {
        upgraded.close();
      }
    } finally {
      if (srv) await srv.stop();
      lib.cleanup();
    }
  });
}

test("migration 18 repairs an installation that already ran voice migration 17", async () => {
  const lib = makeLibrary();
  let srv;
  try {
    srv = await startServer(lib.root);
    await srv.stop();
    srv = null;

    const db = new DatabaseSync(path.join(lib.root, "data", "torah.db"));
    try {
      db.exec("DROP TABLE voice_entry_creation; PRAGMA user_version = 17;");
    } finally {
      db.close();
    }

    srv = await startServer(lib.root);
    const voice = await srv.get("/api/my-voice");
    assert.equal(voice.status, 200);
    assert.deepEqual(voice.body.entries, []);
    await srv.stop();
    srv = null;

    const repaired = new DatabaseSync(path.join(lib.root, "data", "torah.db"), { readOnly: true });
    try {
      assert.equal(repaired.prepare("PRAGMA user_version").get().user_version, 18);
      assert.equal(repaired.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='voice_entry_creation'").get().name, "voice_entry_creation");
    } finally {
      repaired.close();
    }
  } finally {
    if (srv) await srv.stop();
    lib.cleanup();
  }
});
