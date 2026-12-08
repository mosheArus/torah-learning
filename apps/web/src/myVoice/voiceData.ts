import { useCallback, useEffect, useState } from "react";
import { apiJson, type VoiceData } from "../api";
import { useContentRefresh } from "../lib/contentEvents";
import { notifyError } from "../ui/notify";

export const ENTRY_TYPES = {
  question: "שאלה",
  insight: "הבנה",
  difficulty: "קושי",
  changed_view: "שינוי עמדה",
  practice_intention: "כוונה למעשה",
  creation_seed: "זרע ליצירה",
} as const;

export const DOMAINS = {
  torah: "תורה ולימוד",
  avodat_hashem: "עבודת ה׳ ועולם פנימי",
  life: "חיים ואחריות",
  creation: "יצירה ונתינה",
} as const;

export const QUESTION_STATUSES = {
  open: "פתוחה",
  active: "בבירור פעיל",
  sharpened: "התחדדה",
  paused: "מונחת לעת עתה",
} as const;

export const CREATION_STAGES = { seed: "מחשבה ראשונית", draft: "טיוטה", ready: "מוכן להוצאה" } as const;
export const CREATION_KINDS = {
  paragraph: "פסקה",
  article: "מאמר",
  lesson: "שיעור",
  conversation: "שיחה",
  initiative: "מיזם או עשייה",
  other: "אחר",
} as const;

export const WRITING_PROMPTS = [
  "מה הבנתי שלא הבנתי קודם?",
  "מה כאן נוגע לחיים שלי?",
  "מה עדיין קשה לי?",
  "איפה המקור מערער מחשבה שהייתה לי?",
  "מה הייתי רוצה לבדוק או לנסח בעצמי?",
];

export function formatVoiceDate(timestamp: number) {
  return new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "short", year: "numeric" }).format(timestamp);
}

export function useVoiceData({ quiet = false }: { quiet?: boolean } = {}) {
  const [data, setData] = useState<VoiceData | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      const next = await apiJson<VoiceData>("/api/my-voice");
      setData(next);
    } catch (error) {
      if (!quiet) notifyError(error instanceof Error ? error.message : "טעינת הקול שלי נכשלה");
    } finally {
      setLoading(false);
    }
  }, [quiet]);
  useContentRefresh("my-voice", reload);
  useEffect(() => { void reload(); }, [reload]);
  return { data, loading, reload };
}

