import { all, run } from "./db.js";

export function listSeriesDetails() {
  return Object.fromEntries(all("SELECT * FROM series_details").map((r) => [r.source_key, { teacher: r.teacher, topic: r.topic, level: r.level }]));
}

export function saveSeriesDetails({ sourceKey, teacher = "", topic = "", level = "" }) {
  if (typeof sourceKey !== "string" || !sourceKey.trim() || sourceKey.length > 2000) throw new Error("סדרה לא תקינה");
  if ([teacher, topic, level].some((v) => typeof v !== "string" || v.length > 200)) throw new Error("פרטי הסדרה ארוכים מדי");
  if (!["", "מתחילים", "בינוני", "מתקדמים", "לכל הרמות"].includes(level)) throw new Error("רמת לימוד לא תקינה");
  run(`INSERT INTO series_details (source_key, teacher, topic, level) VALUES (?, ?, ?, ?)
       ON CONFLICT(source_key) DO UPDATE SET teacher = excluded.teacher, topic = excluded.topic, level = excluded.level`,
    sourceKey, teacher.trim(), topic.trim(), level);
  return { teacher: teacher.trim(), topic: topic.trim(), level };
}
