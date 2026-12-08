// A favorite is deliberately independent from progress and schedules: it is a
// small personal shortcut, available for both a whole series and one specific
// lesson. The client supplies stable keys (series source keys and lesson uids),
// so a favorite survives a refresh and is shared by every view of that item.

import { all, run } from "./db.js";

const TYPES = new Set(["series", "lesson"]);

function validTarget(type, key) {
  if (!TYPES.has(type)) throw new Error("סוג המועדף אינו תקין");
  if (typeof key !== "string" || !key.trim() || key.length > 2000) {
    throw new Error("המועדף אינו תקין");
  }
  return key.trim();
}

export function listFavorites() {
  const rows = all("SELECT target_type, target_key FROM favorite ORDER BY created_at DESC, target_key");
  return {
    series: rows.filter((row) => row.target_type === "series").map((row) => row.target_key),
    lessons: rows.filter((row) => row.target_type === "lesson").map((row) => row.target_key),
  };
}

export function setFavorite({ type, key, favorite }) {
  const targetKey = validTarget(type, key);
  if (typeof favorite !== "boolean") throw new Error("מצב המועדף אינו תקין");

  if (favorite) {
    run(
      "INSERT OR IGNORE INTO favorite (target_type, target_key, created_at) VALUES (?, ?, ?)",
      type,
      targetKey,
      Date.now()
    );
  } else {
    run("DELETE FROM favorite WHERE target_type = ? AND target_key = ?", type, targetKey);
  }
  return { favorite, ...listFavorites() };
}
