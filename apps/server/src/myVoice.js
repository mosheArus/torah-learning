import { Router } from "express";
import { all, get, run, tx } from "./db.js";

// The current product is a local, single-person desktop service.  Ownership is
// deliberately assigned by the server and never accepted from the request, so
// a caller cannot read another namespace by changing a body field.  This is the
// seam an authenticated host can replace later.
export const LOCAL_VOICE_OWNER = "local-owner";

const ENTRY_TYPES = new Set(["question", "insight", "difficulty", "changed_view", "practice_intention", "creation_seed"]);
const DOMAINS = new Set(["torah", "avodat_hashem", "life", "creation"]);
const SOURCE_KINDS = new Set(["lesson", "work", "conversation", "prayer", "relationship", "life_event", "other"]);
const QUESTION_STATUSES = new Set(["open", "active", "sharpened", "paused"]);
const PRACTICE_STATUSES = new Set(["trying", "reflected", "paused"]);
const CREATION_KINDS = new Set(["paragraph", "article", "lesson", "conversation", "initiative", "other"]);
const CREATION_STAGES = new Set(["seed", "draft", "ready"]);

const now = () => Date.now();
const text = (value, max = 20000) => String(value ?? "").trim().slice(0, max);
const nullableText = (value, max = 20000) => {
  const clean = text(value, max);
  return clean || null;
};
const positiveId = (value, label = "מזהה") => {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw new Error(`${label} לא תקין`);
  return number;
};
const choice = (value, allowed, label, { optional = false } = {}) => {
  const clean = text(value, 60);
  if (optional && !clean) return null;
  if (!allowed.has(clean)) throw new Error(`${label} לא תקין`);
  return clean;
};
const dateValue = (value, label, { optional = true } = {}) => {
  const clean = text(value, 10);
  if (!clean && optional) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) throw new Error(`${label} אינו תאריך תקין`);
  return clean;
};
const domainsValue = (value) => {
  const values = Array.isArray(value) ? value : [];
  const unique = [...new Set(values.map((item) => text(item, 30)).filter(Boolean))];
  if (unique.some((item) => !DOMAINS.has(item))) throw new Error("תחום לא תקין");
  return JSON.stringify(unique);
};
const parsedDomains = (value) => {
  try {
    const result = JSON.parse(value || "[]");
    return Array.isArray(result) ? result.filter((item) => DOMAINS.has(item)) : [];
  } catch {
    return [];
  }
};

function owned(table, key, value, owner) {
  const row = get(`SELECT * FROM ${table} WHERE ${key}=? AND owner_key=?`, positiveId(value), owner);
  if (!row) throw new Error("הפריט לא נמצא");
  return row;
}

function ownedQuestion(value, owner) {
  if (value === null || value === undefined || value === "") return null;
  return owned("voice_question", "question_id", value, owner).question_id;
}

function ownedEntry(value, owner) {
  if (value === null || value === undefined || value === "") return null;
  return owned("voice_entry", "entry_id", value, owner).entry_id;
}

function ownedCreation(value, owner) {
  return owned("voice_creation", "creation_id", value, owner).creation_id;
}

function creationIds(value, owner) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => ownedCreation(item, owner)))];
}

function setEntryCreations(entryId, ids, owner) {
  run("DELETE FROM voice_entry_creation WHERE owner_key=? AND entry_id=?", owner, entryId);
  for (const creationId of ids) run(`INSERT INTO voice_entry_creation(owner_key,entry_id,creation_id) VALUES(?,?,?)`, owner, entryId, creationId);
}

function lessonUid(value) {
  const uid = nullableText(value, 250);
  if (uid && !get("SELECT uid FROM lesson WHERE uid=?", uid)) throw new Error("פריט הלימוד המקושר לא נמצא");
  return uid;
}

function timeline(owner, entityType, entityId, eventKind, title, body = "", at = now()) {
  run(`INSERT INTO voice_timeline
    (owner_key,entity_type,entity_id,event_kind,title,body,created_at)
    VALUES (?,?,?,?,?,?,?)`, owner, entityType, entityId, eventKind, title, text(body, 3000), at);
}

const directionShape = (row) => row ? ({
  becomeText: row.become_text,
  clarifyText: row.clarify_text,
  giveText: row.give_text,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}) : null;

const questionShape = (row) => ({
  questionId: row.question_id,
  initialWording: row.initial_wording,
  wording: row.wording,
  status: row.status,
  initialThought: row.initial_thought,
  encountered: row.encountered,
  currentUnderstanding: row.current_understanding,
  stillUnclear: row.still_unclear,
  entryCount: Number(row.entry_count ?? 0),
  practiceCount: Number(row.practice_count ?? 0),
  creationCount: Number(row.creation_count ?? 0),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const entryShape = (row) => ({
  entryId: row.entry_id,
  content: row.content,
  entryType: row.entry_type,
  domains: parsedDomains(row.domains_json),
  sourceKind: row.source_kind,
  lessonUid: row.lesson_uid,
  lessonTitle: row.lesson_title ?? null,
  sourceLabel: row.source_label,
  sourceRef: row.source_ref,
  sourceExcerpt: row.source_excerpt,
  sourceUnderstanding: row.source_understanding,
  personalIdea: row.personal_idea,
  questionId: row.question_id,
  questionWording: row.question_wording ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const practiceShape = (row) => ({
  practiceId: row.practice_id,
  entryId: row.entry_id,
  questionId: row.question_id,
  title: row.title,
  reason: row.reason,
  reviewOn: row.review_on,
  reflection: row.reflection,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const creationShape = (row) => ({
  creationId: row.creation_id,
  entryId: row.entry_id,
  questionId: row.question_id,
  title: row.title,
  kind: row.kind,
  body: row.body,
  stage: row.stage,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const weeklyShape = (row) => ({
  reflectionId: row.reflection_id,
  weekOf: row.week_of,
  occupiedMe: row.occupied_me,
  changedText: row.changed_text,
  metLife: row.met_life,
  continueText: row.continue_text,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

function listQuestions(owner) {
  const rows = all(`SELECT q.*,
      (SELECT COUNT(*) FROM voice_entry e WHERE e.owner_key=q.owner_key AND e.question_id=q.question_id) entry_count,
      (SELECT COUNT(*) FROM voice_practice p WHERE p.owner_key=q.owner_key AND p.question_id=q.question_id) practice_count,
      (SELECT COUNT(*) FROM voice_creation c WHERE c.owner_key=q.owner_key AND c.question_id=q.question_id) creation_count
    FROM voice_question q WHERE q.owner_key=? ORDER BY q.updated_at DESC, q.question_id DESC`, owner);
  const histories = all(`SELECT * FROM voice_question_version WHERE owner_key=? ORDER BY created_at,version_id`, owner);
  const byQuestion = new Map();
  for (const version of histories) {
    const list = byQuestion.get(version.question_id) ?? [];
    list.push({ versionId: version.version_id, wording: version.wording, createdAt: version.created_at });
    byQuestion.set(version.question_id, list);
  }
  return rows.map((row) => ({ ...questionShape(row), versions: byQuestion.get(row.question_id) ?? [] }));
}

function listEntries(owner) {
  const rows = all(`SELECT e.*,q.wording question_wording,l.title lesson_title
    FROM voice_entry e
    LEFT JOIN voice_question q ON q.question_id=e.question_id AND q.owner_key=e.owner_key
    LEFT JOIN lesson l ON l.uid=e.lesson_uid
    WHERE e.owner_key=? ORDER BY e.updated_at DESC,e.entry_id DESC`, owner);
  const histories = all(`SELECT * FROM voice_entry_version WHERE owner_key=? ORDER BY created_at,version_id`, owner);
  const links = all(`SELECT ec.entry_id,c.creation_id,c.title FROM voice_entry_creation ec
    JOIN voice_creation c ON c.creation_id=ec.creation_id AND c.owner_key=ec.owner_key
    WHERE ec.owner_key=? ORDER BY c.updated_at DESC,c.creation_id DESC`, owner);
  const byEntry = new Map();
  for (const version of histories) {
    const list = byEntry.get(version.entry_id) ?? [];
    list.push({ versionId: version.version_id, content: version.content, createdAt: version.created_at });
    byEntry.set(version.entry_id, list);
  }
  return rows.map((row) => ({ ...entryShape(row), versions: byEntry.get(row.entry_id) ?? [],
    creationLinks: links.filter((link) => link.entry_id === row.entry_id).map((link) => ({ creationId: link.creation_id, title: link.title })) }));
}

function listPractices(owner) {
  return all(`SELECT * FROM voice_practice WHERE owner_key=? ORDER BY updated_at DESC,practice_id DESC`, owner).map(practiceShape);
}

function listCreations(owner) {
  return all(`SELECT * FROM voice_creation WHERE owner_key=? ORDER BY updated_at DESC,creation_id DESC`, owner).map(creationShape);
}

export function getVoice(owner = LOCAL_VOICE_OWNER) {
  const direction = directionShape(get("SELECT * FROM voice_direction WHERE owner_key=?", owner));
  const directionHistory = all(`SELECT * FROM voice_direction_version WHERE owner_key=? ORDER BY created_at DESC,version_id DESC`, owner)
    .map((row) => ({ versionId: row.version_id, becomeText: row.become_text, clarifyText: row.clarify_text,
      giveText: row.give_text, createdAt: row.created_at, updatedAt: row.created_at }));
  const questions = listQuestions(owner);
  const entries = listEntries(owner);
  const practices = listPractices(owner);
  const creations = listCreations(owner);
  const weeklyReflections = all(`SELECT * FROM voice_weekly_reflection WHERE owner_key=? ORDER BY week_of DESC`, owner).map(weeklyShape);
  const events = all(`SELECT * FROM voice_timeline WHERE owner_key=? ORDER BY created_at DESC,event_id DESC LIMIT 150`, owner)
    .map((row) => ({ eventId: row.event_id, entityType: row.entity_type, entityId: row.entity_id,
      eventKind: row.event_kind, title: row.title, body: row.body, createdAt: row.created_at }));
  const question = questions.find((item) => item.status === "active") ?? questions.find((item) => item.status !== "paused") ?? null;
  const practice = practices.find((item) => item.status === "trying") ?? null;
  const creation = creations.find((item) => item.stage !== "ready") ?? null;
  return {
    direction,
    directionHistory,
    questions,
    entries,
    practices,
    creations,
    weeklyReflections,
    events,
    featured: { question, entry: entries[0] ?? null, practice, creation },
    signs: {
      sharpenedQuestions: questions.filter((item) => item.status === "sharpened").length,
      revisedEntries: entries.filter((item) => item.versions.length > 1 || item.entryType === "changed_view").length,
      reflectedPractices: practices.filter((item) => item.reflection).length,
      shapedCreations: creations.filter((item) => item.stage !== "seed").length,
      linkedThreads: entries.filter((item) => item.lessonUid && item.questionId).length,
    },
  };
}

export function saveDirection(input, owner = LOCAL_VOICE_OWNER) {
  const values = {
    become: text(input.becomeText, 3000),
    clarify: text(input.clarifyText, 3000),
    give: text(input.giveText, 3000),
  };
  const existing = get("SELECT * FROM voice_direction WHERE owner_key=?", owner);
  if (existing && existing.become_text === values.become && existing.clarify_text === values.clarify && existing.give_text === values.give) {
    return directionShape(existing);
  }
  const at = now();
  tx(() => {
    run(`INSERT INTO voice_direction(owner_key,become_text,clarify_text,give_text,created_at,updated_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(owner_key) DO UPDATE SET
      become_text=excluded.become_text,clarify_text=excluded.clarify_text,give_text=excluded.give_text,updated_at=excluded.updated_at`,
      owner, values.become, values.clarify, values.give, at, at);
    run(`INSERT INTO voice_direction_version(owner_key,become_text,clarify_text,give_text,created_at) VALUES(?,?,?,?,?)`,
      owner, values.become, values.clarify, values.give, at);
    timeline(owner, "direction", null, existing ? "updated" : "created", "הכיוון שלי התעדכן",
      [values.become, values.clarify, values.give].filter(Boolean).join(" · "), at);
  });
  return directionShape(get("SELECT * FROM voice_direction WHERE owner_key=?", owner));
}

export function createQuestion(input, owner = LOCAL_VOICE_OWNER) {
  const wording = text(input.wording, 5000);
  if (!wording) throw new Error("צריך לכתוב את השאלה");
  const status = choice(input.status || "open", QUESTION_STATUSES, "מצב השאלה");
  const at = now();
  let questionId;
  tx(() => {
    questionId = run(`INSERT INTO voice_question
      (owner_key,initial_wording,wording,status,initial_thought,encountered,current_understanding,still_unclear,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, owner, wording, wording, status, text(input.initialThought), text(input.encountered),
      text(input.currentUnderstanding), text(input.stillUnclear), at, at).lastInsertRowid;
    run(`INSERT INTO voice_question_version(owner_key,question_id,wording,created_at) VALUES(?,?,?,?)`, owner, questionId, wording, at);
    timeline(owner, "question", questionId, "created", "שאלה חיה חדשה", wording, at);
  });
  return listQuestions(owner).find((item) => item.questionId === Number(questionId));
}

export function updateQuestion(questionId, input, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_question", "question_id", questionId, owner);
  const next = {
    wording: input.wording === undefined ? old.wording : text(input.wording, 5000),
    status: input.status === undefined ? old.status : choice(input.status, QUESTION_STATUSES, "מצב השאלה"),
    initialThought: input.initialThought === undefined ? old.initial_thought : text(input.initialThought),
    encountered: input.encountered === undefined ? old.encountered : text(input.encountered),
    currentUnderstanding: input.currentUnderstanding === undefined ? old.current_understanding : text(input.currentUnderstanding),
    stillUnclear: input.stillUnclear === undefined ? old.still_unclear : text(input.stillUnclear),
  };
  if (!next.wording) throw new Error("צריך לכתוב את השאלה");
  const at = now();
  tx(() => {
    run(`UPDATE voice_question SET wording=?,status=?,initial_thought=?,encountered=?,current_understanding=?,still_unclear=?,updated_at=?
      WHERE question_id=? AND owner_key=?`, next.wording, next.status, next.initialThought, next.encountered,
      next.currentUnderstanding, next.stillUnclear, at, old.question_id, owner);
    if (next.wording !== old.wording) run(`INSERT INTO voice_question_version(owner_key,question_id,wording,created_at) VALUES(?,?,?,?)`, owner, old.question_id, next.wording, at);
    timeline(owner, "question", old.question_id, "updated", "השאלה התפתחה", next.wording, at);
  });
  return listQuestions(owner).find((item) => item.questionId === old.question_id);
}

export function deleteQuestion(questionId, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_question", "question_id", questionId, owner);
  return tx(() => {
    run("DELETE FROM voice_timeline WHERE owner_key=? AND entity_type='question' AND entity_id=?", owner, old.question_id);
    return { deleted: run("DELETE FROM voice_question WHERE question_id=? AND owner_key=?", old.question_id, owner).changes };
  });
}

function entryValues(input, owner, old = {}) {
  const question = input.questionId === undefined ? (old.question_id ?? null) : ownedQuestion(input.questionId, owner);
  const lesson = input.lessonUid === undefined ? (old.lesson_uid ?? null) : lessonUid(input.lessonUid);
  const content = input.content === undefined ? (old.content ?? "") : text(input.content);
  if (!content) throw new Error("צריך לכתוב את הרשומה");
  return {
    content,
    entryType: input.entryType === undefined ? (old.entry_type ?? null) : choice(input.entryType, ENTRY_TYPES, "סוג הרשומה", { optional: true }),
    domainsJson: input.domains === undefined ? (old.domains_json ?? "[]") : domainsValue(input.domains),
    sourceKind: input.sourceKind === undefined ? (old.source_kind ?? null) : choice(input.sourceKind, SOURCE_KINDS, "סוג המקור", { optional: true }),
    lessonUid: lesson,
    sourceLabel: input.sourceLabel === undefined ? (old.source_label ?? "") : text(input.sourceLabel, 1000),
    sourceRef: input.sourceRef === undefined ? (old.source_ref ?? "") : text(input.sourceRef, 2000),
    sourceExcerpt: input.sourceExcerpt === undefined ? (old.source_excerpt ?? "") : text(input.sourceExcerpt),
    sourceUnderstanding: input.sourceUnderstanding === undefined ? (old.source_understanding ?? "") : text(input.sourceUnderstanding),
    personalIdea: input.personalIdea === undefined ? (old.personal_idea ?? "") : text(input.personalIdea),
    questionId: question,
  };
}

export function createEntry(input, owner = LOCAL_VOICE_OWNER) {
  const value = entryValues(input, owner);
  const projects = creationIds(input.creationIds, owner);
  const at = now();
  let entryId;
  tx(() => {
    entryId = run(`INSERT INTO voice_entry
      (owner_key,content,entry_type,domains_json,source_kind,lesson_uid,source_label,source_ref,source_excerpt,source_understanding,personal_idea,question_id,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, owner, value.content, value.entryType, value.domainsJson, value.sourceKind, value.lessonUid,
      value.sourceLabel, value.sourceRef, value.sourceExcerpt, value.sourceUnderstanding, value.personalIdea, value.questionId, at, at).lastInsertRowid;
    run(`INSERT INTO voice_entry_version(owner_key,entry_id,content,created_at) VALUES(?,?,?,?)`, owner, entryId, value.content, at);
    setEntryCreations(entryId, projects, owner);
    timeline(owner, "entry", entryId, "created", "רשומה חדשה", value.content, at);
  });
  return listEntries(owner).find((item) => item.entryId === Number(entryId));
}

export function updateEntry(entryId, input, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_entry", "entry_id", entryId, owner);
  const value = entryValues(input, owner, old);
  const at = now();
  tx(() => {
    run(`UPDATE voice_entry SET content=?,entry_type=?,domains_json=?,source_kind=?,lesson_uid=?,source_label=?,source_ref=?,
      source_excerpt=?,source_understanding=?,personal_idea=?,question_id=?,updated_at=? WHERE entry_id=? AND owner_key=?`,
      value.content, value.entryType, value.domainsJson, value.sourceKind, value.lessonUid, value.sourceLabel, value.sourceRef,
      value.sourceExcerpt, value.sourceUnderstanding, value.personalIdea, value.questionId, at, old.entry_id, owner);
    if (value.content !== old.content) run(`INSERT INTO voice_entry_version(owner_key,entry_id,content,created_at) VALUES(?,?,?,?)`, owner, old.entry_id, value.content, at);
    if (input.creationIds !== undefined) setEntryCreations(old.entry_id, creationIds(input.creationIds, owner), owner);
    timeline(owner, "entry", old.entry_id, "updated", "הרשומה התפתחה", value.content, at);
  });
  return listEntries(owner).find((item) => item.entryId === old.entry_id);
}

export function deleteEntry(entryId, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_entry", "entry_id", entryId, owner);
  return tx(() => {
    run("DELETE FROM voice_timeline WHERE owner_key=? AND entity_type='entry' AND entity_id=?", owner, old.entry_id);
    return { deleted: run("DELETE FROM voice_entry WHERE entry_id=? AND owner_key=?", old.entry_id, owner).changes };
  });
}

function linkedOrigin(input, owner, old = {}) {
  return {
    entryId: input.entryId === undefined ? (old.entry_id ?? null) : ownedEntry(input.entryId, owner),
    questionId: input.questionId === undefined ? (old.question_id ?? null) : ownedQuestion(input.questionId, owner),
  };
}

export function createPractice(input, owner = LOCAL_VOICE_OWNER) {
  const title = text(input.title, 5000);
  if (!title) throw new Error("צריך לכתוב את הצעד");
  const origin = linkedOrigin(input, owner);
  const status = choice(input.status || "trying", PRACTICE_STATUSES, "מצב הצעד");
  const reviewOn = dateValue(input.reviewOn, "מועד הבדיקה");
  const at = now();
  let practiceId;
  tx(() => {
    practiceId = run(`INSERT INTO voice_practice(owner_key,entry_id,question_id,title,reason,review_on,reflection,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, owner, origin.entryId, origin.questionId, title, text(input.reason), reviewOn,
      text(input.reflection), status, at, at).lastInsertRowid;
    timeline(owner, "practice", practiceId, "created", "צעד מעשי חדש", title, at);
  });
  return listPractices(owner).find((item) => item.practiceId === Number(practiceId));
}

export function updatePractice(practiceId, input, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_practice", "practice_id", practiceId, owner);
  const origin = linkedOrigin(input, owner, old);
  const title = input.title === undefined ? old.title : text(input.title, 5000);
  if (!title) throw new Error("צריך לכתוב את הצעד");
  const value = {
    title,
    reason: input.reason === undefined ? old.reason : text(input.reason),
    reviewOn: input.reviewOn === undefined ? old.review_on : dateValue(input.reviewOn, "מועד הבדיקה"),
    reflection: input.reflection === undefined ? old.reflection : text(input.reflection),
    status: input.status === undefined ? old.status : choice(input.status, PRACTICE_STATUSES, "מצב הצעד"),
  };
  if (value.reflection && input.status === undefined) value.status = "reflected";
  const at = now();
  tx(() => {
    run(`UPDATE voice_practice SET entry_id=?,question_id=?,title=?,reason=?,review_on=?,reflection=?,status=?,updated_at=?
      WHERE practice_id=? AND owner_key=?`, origin.entryId, origin.questionId, value.title, value.reason, value.reviewOn,
      value.reflection, value.status, at, old.practice_id, owner);
    timeline(owner, "practice", old.practice_id, "updated", value.reflection ? "חזרתי אל הצעד" : "הצעד התעדכן",
      value.reflection || value.title, at);
  });
  return listPractices(owner).find((item) => item.practiceId === old.practice_id);
}

export function deletePractice(practiceId, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_practice", "practice_id", practiceId, owner);
  return tx(() => {
    run("DELETE FROM voice_timeline WHERE owner_key=? AND entity_type='practice' AND entity_id=?", owner, old.practice_id);
    return { deleted: run("DELETE FROM voice_practice WHERE practice_id=? AND owner_key=?", old.practice_id, owner).changes };
  });
}

export function createCreation(input, owner = LOCAL_VOICE_OWNER) {
  const title = text(input.title, 5000);
  if (!title) throw new Error("צריך לתת שם ליצירה");
  const origin = linkedOrigin(input, owner);
  const kind = choice(input.kind || "paragraph", CREATION_KINDS, "סוג היצירה");
  const stage = choice(input.stage || "seed", CREATION_STAGES, "שלב היצירה");
  const at = now();
  let creationId;
  tx(() => {
    creationId = run(`INSERT INTO voice_creation(owner_key,entry_id,question_id,title,kind,body,stage,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`, owner, origin.entryId, origin.questionId, title, kind, text(input.body), stage, at, at).lastInsertRowid;
    timeline(owner, "creation", creationId, "created", "זרע ליצירה", title, at);
  });
  return listCreations(owner).find((item) => item.creationId === Number(creationId));
}

export function updateCreation(creationId, input, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_creation", "creation_id", creationId, owner);
  const origin = linkedOrigin(input, owner, old);
  const value = {
    title: input.title === undefined ? old.title : text(input.title, 5000),
    kind: input.kind === undefined ? old.kind : choice(input.kind, CREATION_KINDS, "סוג היצירה"),
    body: input.body === undefined ? old.body : text(input.body),
    stage: input.stage === undefined ? old.stage : choice(input.stage, CREATION_STAGES, "שלב היצירה"),
  };
  if (!value.title) throw new Error("צריך לתת שם ליצירה");
  const at = now();
  tx(() => {
    run(`UPDATE voice_creation SET entry_id=?,question_id=?,title=?,kind=?,body=?,stage=?,updated_at=?
      WHERE creation_id=? AND owner_key=?`, origin.entryId, origin.questionId, value.title, value.kind, value.body,
      value.stage, at, old.creation_id, owner);
    timeline(owner, "creation", old.creation_id, "updated", "היצירה קיבלה צורה", value.title, at);
  });
  return listCreations(owner).find((item) => item.creationId === old.creation_id);
}

export function deleteCreation(creationId, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_creation", "creation_id", creationId, owner);
  return tx(() => {
    run("DELETE FROM voice_timeline WHERE owner_key=? AND entity_type='creation' AND entity_id=?", owner, old.creation_id);
    return { deleted: run("DELETE FROM voice_creation WHERE creation_id=? AND owner_key=?", old.creation_id, owner).changes };
  });
}

export function saveWeekly(input, owner = LOCAL_VOICE_OWNER) {
  const weekOf = dateValue(input.weekOf, "תחילת השבוע", { optional: false });
  const at = now();
  tx(() => {
    run(`INSERT INTO voice_weekly_reflection(owner_key,week_of,occupied_me,changed_text,met_life,continue_text,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner_key,week_of) DO UPDATE SET occupied_me=excluded.occupied_me,
      changed_text=excluded.changed_text,met_life=excluded.met_life,continue_text=excluded.continue_text,updated_at=excluded.updated_at`,
      owner, weekOf, text(input.occupiedMe), text(input.changedText), text(input.metLife), text(input.continueText), at, at);
    const saved = get("SELECT reflection_id FROM voice_weekly_reflection WHERE owner_key=? AND week_of=?", owner, weekOf);
    timeline(owner, "weekly", saved.reflection_id, "updated", "התבוננות שבועית", text(input.occupiedMe, 3000), at);
  });
  return weeklyShape(get("SELECT * FROM voice_weekly_reflection WHERE owner_key=? AND week_of=?", owner, weekOf));
}

export function deleteWeekly(reflectionId, owner = LOCAL_VOICE_OWNER) {
  const old = owned("voice_weekly_reflection", "reflection_id", reflectionId, owner);
  return tx(() => {
    run("DELETE FROM voice_timeline WHERE owner_key=? AND entity_type='weekly' AND entity_id=?", owner, old.reflection_id);
    return { deleted: run("DELETE FROM voice_weekly_reflection WHERE reflection_id=? AND owner_key=?", old.reflection_id, owner).changes };
  });
}

function respond(res, action) {
  try {
    res.json(action());
  } catch (error) {
    res.status(400).json({ error: error.message || String(error) });
  }
}

export const myVoiceRouter = Router();
myVoiceRouter.get("/", (_req, res) => {
  res.set("Cache-Control", "no-store");
  respond(res, () => getVoice());
});
myVoiceRouter.get("/export", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("Content-Disposition", `attachment; filename="my-voice-${new Date().toISOString().slice(0, 10)}.json"`);
  respond(res, () => ({ schemaVersion: 1, exportedAt: new Date().toISOString(), ...getVoice() }));
});
myVoiceRouter.put("/direction", (req, res) => respond(res, () => saveDirection(req.body || {})));
myVoiceRouter.post("/questions", (req, res) => respond(res, () => createQuestion(req.body || {})));
myVoiceRouter.patch("/questions/:id", (req, res) => respond(res, () => updateQuestion(req.params.id, req.body || {})));
myVoiceRouter.delete("/questions/:id", (req, res) => respond(res, () => deleteQuestion(req.params.id)));
myVoiceRouter.post("/entries", (req, res) => respond(res, () => createEntry(req.body || {})));
myVoiceRouter.patch("/entries/:id", (req, res) => respond(res, () => updateEntry(req.params.id, req.body || {})));
myVoiceRouter.delete("/entries/:id", (req, res) => respond(res, () => deleteEntry(req.params.id)));
myVoiceRouter.post("/practices", (req, res) => respond(res, () => createPractice(req.body || {})));
myVoiceRouter.patch("/practices/:id", (req, res) => respond(res, () => updatePractice(req.params.id, req.body || {})));
myVoiceRouter.delete("/practices/:id", (req, res) => respond(res, () => deletePractice(req.params.id)));
myVoiceRouter.post("/creations", (req, res) => respond(res, () => createCreation(req.body || {})));
myVoiceRouter.patch("/creations/:id", (req, res) => respond(res, () => updateCreation(req.params.id, req.body || {})));
myVoiceRouter.delete("/creations/:id", (req, res) => respond(res, () => deleteCreation(req.params.id)));
myVoiceRouter.put("/weekly", (req, res) => respond(res, () => saveWeekly(req.body || {})));
myVoiceRouter.delete("/weekly/:id", (req, res) => respond(res, () => deleteWeekly(req.params.id)));
