import { after, before, describe, test } from "node:test";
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

describe("הקול שלי", () => {
  test("starts empty and keeps direction versions without scoring them", async () => {
    const empty = await srv.get("/api/my-voice");
    assert.equal(empty.status, 200);
    assert.equal(empty.body.direction, null);
    assert.deepEqual(empty.body.entries, []);
    assert.deepEqual(empty.body.questions, []);
    assert.deepEqual(empty.body.signs, {
      sharpenedQuestions: 0,
      revisedEntries: 0,
      reflectedPractices: 0,
      shapedCreations: 0,
      linkedThreads: 0,
    });

    await srv.send("PUT", "/api/my-voice/direction", {
      becomeText: "אדם שמקשיב לפני שהוא משיב",
      clarifyText: "מהי אחריות בתוך מחלוקת?",
      giveText: "שיחה שיש בה מקום לאחר",
    });
    await srv.send("PUT", "/api/my-voice/direction", {
      becomeText: "אדם שמקשיב ופועל",
      clarifyText: "מהי אחריות בתוך מחלוקת?",
      giveText: "שיחה שיש בה מקום לאחר",
    });
    const data = (await srv.get("/api/my-voice")).body;
    assert.equal(data.direction.becomeText, "אדם שמקשיב ופועל");
    assert.equal(data.directionHistory.length, 2);
    assert.equal(data.directionHistory[1].becomeText, "אדם שמקשיב לפני שהוא משיב");
  });

  test("links a lesson entry to a living question, practice and draft end to end", async () => {
    const lesson = (await srv.get("/api/videos")).body[0];
    const question = await srv.send("POST", "/api/my-voice/questions", {
      wording: "איך לימוד הופך לאחריות בלי להפוך לסיסמה?",
      initialThought: "חשבתי שהיישום צריך להיות מיידי",
      status: "active",
    });
    assert.equal(question.status, 200);

    const entry = await srv.send("POST", "/api/my-voice/entries", {
      content: "שמתי לב שהמקור מבקש קודם להקשיב לפרטים.",
      entryType: "insight",
      domains: ["torah", "life"],
      sourceKind: "lesson",
      lessonUid: lesson.uid,
      sourceExcerpt: "נוסח מקור שסיפק המשתמש",
      sourceUnderstanding: "כך הבנתי אותו כרגע",
      personalIdea: "אולי להאט לפני החלטה",
      questionId: question.body.questionId,
    });
    assert.equal(entry.status, 200);
    assert.equal(entry.body.lessonUid, lesson.uid);
    assert.equal(entry.body.lessonTitle, lesson.title);
    assert.deepEqual(entry.body.domains, ["torah", "life"]);

    const practice = await srv.send("POST", "/api/my-voice/practices", {
      title: "להשהות תשובה אחת ולשאול שאלה",
      reason: "לבדוק מה משתנה כשאני מקשיב",
      entryId: entry.body.entryId,
      questionId: question.body.questionId,
      reviewOn: "2026-10-18",
    });
    assert.equal(practice.status, 200);

    const creation = await srv.send("POST", "/api/my-voice/creations", {
      title: "הקשבה שאינה פסיביות",
      kind: "paragraph",
      stage: "seed",
      entryId: entry.body.entryId,
      questionId: question.body.questionId,
    });
    assert.equal(creation.status, 200);

    const revised = await srv.send("PATCH", `/api/my-voice/entries/${entry.body.entryId}`, {
      content: "עכשיו אני מבין שההאטה עצמה היא חלק מן האחריות.",
      entryType: "changed_view",
      creationIds: [creation.body.creationId],
    });
    assert.equal(revised.status, 200);
    assert.equal(revised.body.versions.length, 2);
    assert.equal(revised.body.versions[0].content, "שמתי לב שהמקור מבקש קודם להקשיב לפרטים.");
    assert.deepEqual(revised.body.creationLinks, [{ creationId: creation.body.creationId, title: "הקשבה שאינה פסיביות" }]);

    const sharpened = await srv.send("PATCH", `/api/my-voice/questions/${question.body.questionId}`, {
      wording: "איך הקשבה מדויקת נעשית לאחריות בפועל?",
      status: "sharpened",
      encountered: "לימוד אחד וצעד בחיים",
      currentUnderstanding: "האחריות מתחילה בדיוק, לא במהירות",
      stillUnclear: "מתי נכון להפסיק להקשיב ולהכריע?",
    });
    assert.equal(sharpened.status, 200);
    assert.equal(sharpened.body.initialWording, "איך לימוד הופך לאחריות בלי להפוך לסיסמה?");
    assert.equal(sharpened.body.versions.length, 2);

    const reflected = await srv.send("PATCH", `/api/my-voice/practices/${practice.body.practiceId}`, {
      reflection: "השאלה שינתה את הטון של השיחה; למדתי שלא כל השהיה היא הימנעות.",
    });
    assert.equal(reflected.status, 200);
    assert.equal(reflected.body.status, "reflected");

    const drafted = await srv.send("PATCH", `/api/my-voice/creations/${creation.body.creationId}`, {
      body: "טיוטה ראשונה שמבחינה בין הקשבה להסכמה.",
      stage: "draft",
    });
    assert.equal(drafted.status, 200);

    const data = (await srv.get("/api/my-voice")).body;
    assert.equal(data.questions[0].entryCount, 1);
    assert.equal(data.questions[0].practiceCount, 1);
    assert.equal(data.questions[0].creationCount, 1);
    assert.deepEqual(data.signs, {
      sharpenedQuestions: 1,
      revisedEntries: 1,
      reflectedPractices: 1,
      shapedCreations: 1,
      linkedThreads: 1,
    });
    assert.ok(data.events.length >= 7);
  });

  test("weekly reflection, export, deletion and restart preserve the intended boundaries", async () => {
    const weekly = await srv.send("PUT", "/api/my-voice/weekly", {
      weekOf: "2026-10-11",
      occupiedMe: "הקשר בין הקשבה לאחריות",
      changedText: "הבנתי שהאטה יכולה להיות מעשה",
      metLife: "ניסיתי זאת בשיחה",
      continueText: "מתי צריך להכריע?",
    });
    assert.equal(weekly.status, 200);

    const exported = await srv.get("/api/my-voice/export");
    assert.equal(exported.status, 200);
    assert.equal(exported.body.schemaVersion, 1);
    assert.ok(exported.body.exportedAt);
    assert.equal(exported.body.entries.length, 1);

    const entryId = exported.body.entries[0].entryId;
    assert.equal((await srv.send("DELETE", `/api/my-voice/entries/${entryId}`)).body.deleted, 1);
    const afterDelete = (await srv.get("/api/my-voice")).body;
    assert.equal(afterDelete.entries.length, 0);
    assert.equal(afterDelete.practices[0].entryId, null, "deleting personal prose must not delete the user's experiment");
    assert.equal(afterDelete.events.some((event) => event.entityType === "entry"), false, "deleted prose must not remain in timeline snapshots");

    await srv.stop();
    srv = await startServer(lib.root);
    const afterRestart = (await srv.get("/api/my-voice")).body;
    assert.equal(afterRestart.questions.length, 1);
    assert.equal(afterRestart.creations.length, 1);
    assert.equal(afterRestart.weeklyReflections[0].weekOf, "2026-10-11");
  });

  test("rejects links outside the server-owned local data boundary", async () => {
    const badQuestion = await srv.send("POST", "/api/my-voice/entries", { content: "לא יישמר", questionId: 999999 });
    assert.equal(badQuestion.status, 400);
    const badLesson = await srv.send("POST", "/api/my-voice/entries", { content: "גם זה לא", lessonUid: "loc:not-real" });
    assert.equal(badLesson.status, 400);
    assert.equal((await srv.get("/api/my-voice")).body.entries.length, 0);
  });
});
