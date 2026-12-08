import { useEffect, useSyncExternalStore } from "react";
import { apiJson, postJson } from "../api";
import { useContentRefresh } from '../lib/contentEvents';
import { formModal } from "../ui/dialogs";
import { notify, notifyError } from "../ui/notify";

interface Details { teacher: string; topic: string; level: string }
let details: Record<string, Details> = {};
let request: Promise<void> | null = null;
let loaded = false;
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };

async function load(force = false) {
  if (loaded && !force) return;
  if (!request || force) {
    const current = ++version;
    request = apiJson<Record<string, Details>>("/api/series-details").then((res) => {
      if (current !== version) return;
      details = res; loaded = true; listeners.forEach((fn) => fn());
    }).finally(() => { if (current === version) request = null; });
  }
  return request;
}

export function useSeriesDetails(key?: string) {
  useContentRefresh('series-details', () => key ? load(true) : undefined);
  useEffect(() => { if (key) void load().catch(() => {}); }, [key]);
  const all = useSyncExternalStore(subscribe, () => details);
  return key ? all[key] : undefined;
}

export async function editSeriesDetails(sourceKey: string, title: string) {
  try {
    await load();
    const current = details[sourceKey];
    const result = await formModal({ title: "פרטי הסדרה", intro: title, fields: [
      { name: "teacher", label: "שם הרב או המרצה", value: current?.teacher ?? "", placeholder: "אפשר להשאיר ריק" },
      { name: "topic", label: "נושא הלימוד", value: current?.topic ?? "", placeholder: "למשל: גמרא, אמונה, פרשת השבוע" },
      { name: "level", label: "רמת הלימוד", type: "select", value: current?.level ?? "", options: [
        { value: "", label: "טרם הוגדרה" }, ...["מתחילים", "בינוני", "מתקדמים", "לכל הרמות"].map((value) => ({ value, label: value })),
      ] },
    ], confirmLabel: "שמור פרטים" });
    if (!result) return;
    const saved = await postJson<Details>("/api/series-details", { sourceKey, ...result });
    details = { ...details, [sourceKey]: saved };
    listeners.forEach((fn) => fn());
    notify("פרטי הסדרה נשמרו");
  } catch (e) { notifyError(e instanceof Error ? e.message : "שמירת הפרטים נכשלה"); }
}
