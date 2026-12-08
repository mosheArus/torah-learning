import { notifyLearningChange } from '../lib/learningEvents';
// Background work: the download tray (paste → name → download) and the
// transcription queue. Module state + subscribe, so every view shows the same
// queues and a page refresh reconnects to whatever the server is still running.
// Port of the vanilla downloads/transcriptions machinery; the focus/caret
// juggling of the old poll-tick re-renders is gone — React reconciles inputs.

import { useSyncExternalStore } from "react";
import { apiJson, postJson, refreshLibrary, getLibrary } from "../api";
import { notify } from "../ui/notify";

export const SETTLED = new Set(["done", "error", "cancelled"]);

const listeners = new Set<() => void>();
let version = 0;
function emit() {
  version++;
  for (const fn of listeners) fn();
}

export function useJobs(): number {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version
  );
}

// ---------- Links ----------

const SOURCE_LABELS: Record<string, string> = { manitou: "מכון מניטו", youtube: "יוטיוב" };

// A pasted list arrives newline-, comma- or space-separated, often with markdown
// or quote noise wrapped around the links. Order is kept; duplicates are dropped.
export function parseLinks(text: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const url = token.replace(/^[<([{"'`]+/, "").replace(/[>)\]}"'`.,;]+$/, "");
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    links.push(url);
  }
  return links;
}

export function sourceOf(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host === "manitou.org.il" || host.endsWith(".manitou.org.il")) return "manitou";
    if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "youtube";
    return host;
  } catch {
    return "";
  }
}

export const sourceLabel = (source: string) => SOURCE_LABELS[source] || source || "קישור";
export const shortUrl = (url: string) => url.replace(/^https?:\/\//i, "").replace(/\/+$/, "");

// With no name of any kind there is nothing to show but the link, so trim it
// down to the part that at least identifies the lesson.
export function linkLabel(url: string): string {
  if (!url) return "קישור";
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const tail = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "");
    return `${host} · ${u.searchParams.get("v") || tail || u.pathname}`;
  } catch {
    return url;
  }
}

// ---------- The staging tray ----------

export interface StageItem {
  key: string;
  url: string;
  source: string;
  suggested: string;
  custom: string;
  state: "resolving" | "ready" | "unknown";
  note: string;
}

let seq = 0;
export let stage: StageItem[] = [];
export let seriesName = "";
export let downloadDraft = "";

export function setDownloadDraft(v: string) {
  downloadDraft = v;
  emit();
}

export function setSeriesName(v: string) {
  seriesName = v;
  emit();
}

export function setCustomName(key: string, v: string) {
  const item = stage.find((i) => i.key === key);
  if (item) {
    item.custom = v;
    emit();
  }
}

// Each lookup costs a page fetch or a whole yt-dlp process, so a long paste
// resolves a few at a time and the rows fill in as the answers land.
const resolveQueue: StageItem[] = [];
let resolveActive = 0;

function pumpResolve() {
  while (resolveActive < 3 && resolveQueue.length) {
    const item = resolveQueue.shift()!;
    resolveActive++;
    postJson<{ title?: string; error?: string }>("/api/download/resolve", { url: item.url })
      .then((data) => {
        // A link we cannot identify is still downloadable — the name is only a
        // suggestion — so the reason is shown next to a field left to type in.
        if (data.error) {
          item.state = "unknown";
          item.note = data.error;
        } else {
          item.state = "ready";
          item.suggested = data.title || "";
        }
      })
      .catch(() => {
        item.state = "unknown";
        item.note = "לא הצלחתי לזהות את השיעור — אפשר לכתוב שם ידנית";
      })
      .finally(() => {
        resolveActive--;
        if (stage.includes(item)) emit();
        pumpResolve();
      });
  }
}

// A link already waiting in the tray is not added twice; the paste order is
// otherwise kept exactly, since that is the order a series name numbers by.
export function addToStage(urls: string[]) {
  const known = new Set(stage.map((item) => item.url));
  const added: StageItem[] = urls
    .filter((url) => !known.has(url))
    .map((url) => ({
      key: `st-${++seq}`,
      url,
      source: sourceOf(url),
      suggested: "",
      custom: "",
      state: "resolving",
      note: "",
    }));
  if (!added.length) return;
  stage = stage.concat(added);
  added.forEach((item) => resolveQueue.push(item));
  pumpResolve();
  emit();
}

export function removeFromStage(key: string) {
  stage = stage.filter((item) => item.key !== key);
  if (!stage.length) seriesName = "";
  emit();
}

export function clearStage() {
  stage = [];
  seriesName = "";
  emit();
}

// Preview the lesson name independently of the filename used for grouping.
export function stagePlaceholder(item: StageItem, i: number): string {
  if (item.state === "resolving") return "מזהה את שם השיעור…";
  return item.suggested.trim() || `שיעור ${i + 1}`;
}

export function stageTitle(item: StageItem): string {
  return item.custom.trim() || item.suggested.trim();
}

function stageFilenameTitle(item: StageItem, i: number): string {
  const series = seriesName.trim();
  if (series) return `${series} שיעור ${i + 1}`;
  return stageTitle(item);
}

export function seriesHint(): string {
  const clean = seriesName.trim();
  return clean
    ? `הקבצים יסודרו בתוך ״${clean}״ לפי מספר; במסך יוצג ליד כל מספר שם השיעור שזוהה.`
    : "אפשר לתת שם לסדרה; המספר יוצג בנפרד ושם השיעור שזוהה יישמר.";
}

export function stageNote(item: StageItem, i: number): string {
  if (item.note) return item.note;
  const title = stageFilenameTitle(item, i);
  if (title && getLibrary().videos.some((v) => v.id.slice(0, -4).trim() === title))
    return `כבר קיים שיעור בשם הזה — החדש יישמר כ״${title} (2)״`;
  return "";
}

export function submitStage() {
  if (!stage.length) return;
  const items = stage.map((item, i) => ({
    url: item.url,
    title: stageTitle(item),
    filenameTitle: stageFilenameTitle(item, i),
  }));
  stage = [];
  seriesName = "";
  emit();
  void startDownloadItems(items);
}

// ---------- The queue of transfers already under way ----------

export interface DownloadJob {
  key: string;
  url: string;
  title: string;
  jobId: string | null;
  status: string;
  progress: number;
  error?: string;
  filename?: string;
  phase?: "captions" | "preparing" | "media" | "processing";
  progressKnown?: boolean;
  mediaKind?: "audio" | "video" | "file";
  captionStatus?: "found" | "manual" | "automatic" | "unavailable" | "failed" | "existing";
}

export const downloads = new Map<string, DownloadJob>();

// The catalog downloads in one click and skips the tray — it already knows the
// lesson's Hebrew title, which is exactly what the tray would have asked for.
export function startDownload(url: string, title = "") {
  void startDownloadItems([{ url, title }]);
}

// One request for the whole tray: the server preserves the order and runs the
// transfers one at a time, so a long list will not saturate the connection.
export async function startDownloadItems(items: { url: string; title: string; filenameTitle?: string; displayTitle?: string }[]) {
  const keys = items.map(({ url, title }) => {
    const key = `dl-${++seq}`;
    downloads.set(key, { key, url, title, jobId: null, status: "queued", progress: 0 });
    return key;
  });
  emit();

  let res: { jobs?: (Partial<DownloadJob> & { jobId?: string; status?: string })[] };
  try {
    res = await postJson("/api/download", { items });
  } catch (err) {
    keys.forEach((key) => {
      const job = downloads.get(key);
      if (job)
        downloads.set(key, {
          ...job,
          status: "error",
          error: err instanceof Error ? err.message : "שגיאה בהפעלת ההורדה",
        });
    });
    emit();
    return;
  }

  (res.jobs || []).forEach((job, i) => {
    const existing = downloads.get(keys[i]);
    if (!existing) {
      // The card was dismissed while the request was in flight — do not leave
      // an orphaned job running on the server.
      if (job.jobId) fetch(`/api/download/${job.jobId}`, { method: "DELETE" }).catch(() => {});
      return;
    }
    downloads.set(keys[i], { ...existing, ...job });
    if (job.status !== "error") pollDownload(keys[i]);
  });
  emit();
}

function pollDownload(key: string) {
  setTimeout(async () => {
    const current = downloads.get(key);
    if (!current || !current.jobId) return; // card was removed meanwhile
    let job: Partial<DownloadJob>;
    try {
      job = await apiJson(`/api/download/${current.jobId}`);
    } catch {
      pollDownload(key);
      return;
    }
    if (!downloads.has(key)) return;
    downloads.set(key, { ...current, ...job });

    if (job.status === "done") {
      await refreshLibrary();
      notifyLearningChange();
      emit();
      // Successes drain away on their own; failures stay so a long paste leaves
      // only the links that still need attention on screen.
      forgetDownload(key, 6000);
    } else if (SETTLED.has(job.status ?? "")) {
      emit();
    } else {
      emit();
      pollDownload(key);
    }
  }, 750);
}

function forgetDownload(key: string, delay: number) {
  setTimeout(() => {
    downloads.delete(key);
    emit();
  }, delay);
}

export async function removeDownload(key: string) {
  const job = downloads.get(key);
  if (!job) return;
  downloads.delete(key);
  emit();
  // Also tells the server to drop it — a queued job never starts, a running one
  // is torn down, and a finished one is just forgotten.
  if (job.jobId) {
    try {
      await fetch(`/api/download/${job.jobId}`, { method: "DELETE" });
    } catch {}
  }
}

export function downloadStatusText(job: DownloadJob): string {
  if (job.status === "error") return `שגיאה: ${job.error || "ההורדה נכשלה"}`;
  if (job.status === "done") {
    if (job.captionStatus === "manual") return "ירד לספרייה עם כתוביות בעברית מ־YouTube";
    if (job.captionStatus === "automatic") return "ירד לספרייה עם כתוביות אוטומטיות בעברית מ־YouTube";
    if (job.captionStatus === "unavailable") return "ירד לספרייה · אין כתוביות בעברית, אפשר לתמלל בנגן";
    if (job.captionStatus === "failed") return "ירד לספרייה · לא הצלחנו לייבא כתוביות, אפשר לתמלל בנגן";
    if (job.captionStatus === "existing") return "ירד לספרייה · התמלול הקיים נשמר";
    return "ירד לספרייה";
  }
  if (job.status === "cancelled") return "ההורדה בוטלה";
  if (job.status === "queued") return "ממתין בתור…";
  if (job.phase === "captions") return "מחפש כתוביות בעברית ב־YouTube…";
  if (job.phase === "preparing") return "מכין את ההורדה…";
  if (job.phase === "processing") return "מסיים ומכין את הקובץ לצפייה…";
  const label = job.mediaKind === "audio" ? "מוריד שמע" : job.mediaKind === "video" ? "מוריד וידאו" : "מוריד";
  return downloadProgressIndeterminate(job) ? `${label}…` : `${label}… ${job.progress}%`;
}

export function downloadProgressIndeterminate(job: DownloadJob): boolean {
  return job.status === "queued" || job.phase === "captions" || job.phase === "preparing" || job.phase === "processing"
    || !(job.progressKnown ?? job.progress > 0);
}

// ---------- Transcriptions ----------

export interface TranscriptionJob {
  videoId: string;
  title: string;
  status: string;
  progress: number;
  error?: string;
}

// Keyed by video id, mirroring the server's own map. One shared poll loop reads
// the whole list, so a transcription stays visible from any view, and a page
// refresh reconnects to whatever is still running on the server.
export const transcriptions = new Map<string, TranscriptionJob>();
let transcribePollTimer: ReturnType<typeof setTimeout> | null = null;
let onTranscriptionDoneHook: ((id: string) => void) | null = null;

export function setTranscriptionDoneHook(fn: ((id: string) => void) | null) {
  onTranscriptionDoneHook = fn;
}

function titleForVideo(id: string): string {
  const v = getLibrary().videos.find((x) => x.id === id);
  return v ? v.title : id.replace(/\.(mp4|mp3)$/i, "");
}

function trackTranscription(videoId: string, patch: Partial<TranscriptionJob> & { id?: string }) {
  const prev = transcriptions.get(videoId) || { videoId, title: titleForVideo(videoId), status: "queued", progress: 0 };
  const { id: _drop, ...rest } = patch;
  transcriptions.set(videoId, { ...prev, ...rest, videoId });
}

function transcribeLoopNeeded() {
  return [...transcriptions.values()].some((j) => !SETTLED.has(j.status));
}

export function ensureTranscribeLoop() {
  if (!transcribePollTimer) transcribePollTimer = setTimeout(transcribeTick, 1500);
}

async function transcribeTick() {
  transcribePollTimer = null;
  let list: (Partial<TranscriptionJob> & { id: string })[] | null = null;
  try {
    list = ((await apiJson<{ jobs?: (Partial<TranscriptionJob> & { id: string })[] }>("/api/transcribe")).jobs ?? []);
  } catch {} // server briefly unreachable — keep the entries and try again

  if (list) {
    const seen = new Set<string>();
    for (const job of list) {
      seen.add(job.id);
      const prev = transcriptions.get(job.id);
      const settledBefore = prev && SETTLED.has(prev.status);
      trackTranscription(job.id, job);
      if (job.status === "done" && !settledBefore) void onTranscriptionDone(job.id);
    }
    // A tracked job the server no longer knows about while it should be running
    // means the server restarted underneath it — say that instead of leaving a
    // bar frozen at its last percent.
    for (const [id, entry] of [...transcriptions.entries()]) {
      if (!seen.has(id) && !SETTLED.has(entry.status)) {
        trackTranscription(id, { status: "error", error: "השרת הופעל מחדש באמצע — יש להתחיל את התמלול שוב" });
      }
    }
  }

  if (transcriptions.size) emit();
  if (transcribeLoopNeeded()) ensureTranscribeLoop();
}

async function onTranscriptionDone(id: string) {
  await refreshLibrary(); // hasSubtitles just flipped on disk
  notify(`התמלול של ״${titleForVideo(id)}״ מוכן`);
  onTranscriptionDoneHook?.(id);
  emit();
  // Success cards drain away on their own; failures stay until dismissed.
  setTimeout(() => {
    transcriptions.delete(id);
    fetch(`/api/transcribe/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    emit();
  }, 6000);
}

// The map entry is only created once the server has acknowledged the job, so the
// lost-job check above cannot mistake an in-flight POST for a dead server.
export async function startTranscriptionJob(videoId: string) {
  const job = await apiJson<Partial<TranscriptionJob>>(`/api/transcribe/${encodeURIComponent(videoId)}`, {
    method: "POST",
  });
  trackTranscription(videoId, job);
  ensureTranscribeLoop();
  emit();
}

export function transcribingIds(ids: string[]): string[] {
  return ids.filter((id) => {
    const job = transcriptions.get(id);
    return job && !SETTLED.has(job.status);
  });
}

export async function forgetTranscription(id: string) {
  transcriptions.delete(id);
  emit();
  try {
    await fetch(`/api/transcribe/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch {}
}

export function transcribeStatusText(job: TranscriptionJob): string {
  if (job.status === "error") return `שגיאה: ${job.error || "התמלול נכשל"}`;
  if (job.status === "done") return "התמלול מוכן — זמין בנגן ובחיפוש";
  if (job.status === "queued") return "ממתין בתור לתמלול…";
  if (!job.progress) return "טוען את מודל התמלול…";
  return `מתמלל… ${job.progress}%`;
}

// On app boot: reconnect to whatever the server still runs.
ensureTranscribeLoop();
