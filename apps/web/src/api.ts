import { notifyLearningChange } from './lib/learningEvents';
import { notifyContentChange, type ContentTopic } from './lib/contentEvents';
// The typed face of the Express API. One fetch helper, the domain types the
// views share, and a tiny module-level store with subscribe/invalidate — the
// React translation of the vanilla client's `state` + `refreshAll()`.

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `שגיאה (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {}
    throw new ApiError(res.status, message);
  }
  const body = await res.json() as T;
  if (init?.method && !['GET', 'HEAD'].includes(init.method.toUpperCase())) {
    if (/^\/api\/(daily-routines|daily-learning|text-plans|tracks|knowledge|sefaria|schedule|playlists|progress|settings|videos|trash|favorites)(\/|\?|$)/.test(url)) notifyLearningChange();
    const topic = url.match(/^\/api\/(study-aids|notes|series-details|my-voice)(\/|\?|$)/)?.[1];
    if (topic) notifyContentChange(topic as ContentTopic);
  }
  return body;
}

export const postJson = <T>(url: string, body: unknown, method = "POST") =>
  apiJson<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

// ---------- Domain types (shapes served by apps/server) ----------

export interface Video {
  id: string;
  kind?: "video" | "audio";
  uid: string | null;
  title: string;
  sourceTitle?: string | null;
  sourceUrl?: string | null;
  series: string;
  episode?: number | null;
  url: string;
  size: number;
  hasSubtitles: boolean;
  createdAt?: number;
  duration: number | null;
}

export interface CatalogLesson {
  title: string;
  url: string;
  media: string | null;
  uid: string | null;
}

export interface CatalogSeries {
  title: string;
  lessons: CatalogLesson[];
}

export interface CatalogSection {
  title: string;
  icon: string;
  series: CatalogSeries[];
}

export interface PlaylistItem {
  uid: string;
  position: number;
  title: string;
  seriesTitle: string | null;
  filename: string | null;
  done: boolean;
  missing: boolean;
}

export interface Playlist {
  playlistId: number;
  title: string;
  total: number;
  done: number;
  items: PlaylistItem[];
}

export interface NoteLesson {
  title: string;
  kind: "local" | "catalog";
  filename: string | null;
  url: string | null;
  series: string | null;
}

export interface Note {
  noteId: number;
  uid: string;
  atSec: number | null;
  text: string;
  createdAt: number;
  updatedAt: number;
  reviewDueAt?: number;
  reviewCount?: number;
  lesson?: NoteLesson;
}

export type VoiceEntryType = "question" | "insight" | "difficulty" | "changed_view" | "practice_intention" | "creation_seed";
export type VoiceDomain = "torah" | "avodat_hashem" | "life" | "creation";
export type VoiceQuestionStatus = "open" | "active" | "sharpened" | "paused";

export interface VoiceDirection {
  becomeText: string;
  clarifyText: string;
  giveText: string;
  createdAt: number;
  updatedAt: number;
}

export interface VoiceQuestion {
  questionId: number;
  initialWording: string;
  wording: string;
  status: VoiceQuestionStatus;
  initialThought: string;
  encountered: string;
  currentUnderstanding: string;
  stillUnclear: string;
  entryCount: number;
  practiceCount: number;
  creationCount: number;
  versions: { versionId: number; wording: string; createdAt: number }[];
  createdAt: number;
  updatedAt: number;
}

export interface VoiceEntry {
  entryId: number;
  content: string;
  entryType: VoiceEntryType | null;
  domains: VoiceDomain[];
  sourceKind: "lesson" | "work" | "conversation" | "prayer" | "relationship" | "life_event" | "other" | null;
  lessonUid: string | null;
  lessonTitle: string | null;
  sourceLabel: string;
  sourceRef: string;
  sourceExcerpt: string;
  sourceUnderstanding: string;
  personalIdea: string;
  questionId: number | null;
  questionWording: string | null;
  creationLinks: { creationId: number; title: string }[];
  versions: { versionId: number; content: string; createdAt: number }[];
  createdAt: number;
  updatedAt: number;
}

export interface VoicePractice {
  practiceId: number;
  entryId: number | null;
  questionId: number | null;
  title: string;
  reason: string;
  reviewOn: string | null;
  reflection: string;
  status: "trying" | "reflected" | "paused";
  createdAt: number;
  updatedAt: number;
}

export interface VoiceCreation {
  creationId: number;
  entryId: number | null;
  questionId: number | null;
  title: string;
  kind: "paragraph" | "article" | "lesson" | "conversation" | "initiative" | "other";
  body: string;
  stage: "seed" | "draft" | "ready";
  createdAt: number;
  updatedAt: number;
}

export interface VoiceWeeklyReflection {
  reflectionId: number;
  weekOf: string;
  occupiedMe: string;
  changedText: string;
  metLife: string;
  continueText: string;
  createdAt: number;
  updatedAt: number;
}

export interface VoiceData {
  direction: VoiceDirection | null;
  directionHistory: (VoiceDirection & { versionId: number })[];
  questions: VoiceQuestion[];
  entries: VoiceEntry[];
  practices: VoicePractice[];
  creations: VoiceCreation[];
  weeklyReflections: VoiceWeeklyReflection[];
  events: { eventId: number; entityType: string; entityId: number | null; eventKind: string; title: string; body: string; createdAt: number }[];
  featured: { question: VoiceQuestion | null; entry: VoiceEntry | null; practice: VoicePractice | null; creation: VoiceCreation | null };
  signs: { sharpenedQuestions: number; revisedEntries: number; reflectedPractices: number; shapedCreations: number; linkedThreads: number };
}

// ---------- The shared store ----------
// Views subscribe; any mutation calls invalidate() and every mounted view
// refetches what it shows. Deliberately simple — no cache keys, no library.

export interface TrashEntry {
  entryId: string;
  title?: string;
  media?: string;
  size?: number;
  deletedAt?: number;
}

export interface Favorites {
  series: string[];
  lessons: string[];
}

export interface LibraryState {
  videos: Video[];
  catalog: CatalogSection[];
  playlists: Playlist[];
  trash: TrashEntry[];
  favorites: Favorites;
}

const EMPTY_FAVORITES: Favorites = { series: [], lessons: [] };
let library: LibraryState = { videos: [], catalog: [], playlists: [], trash: [], favorites: EMPTY_FAVORITES };
let loaded = false;
const listeners = new Set<() => void>();

export function getLibrary(): LibraryState {
  return library;
}

export function isLibraryLoaded() {
  return loaded;
}

export function subscribeLibrary(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let libraryRequest = 0;
export async function refreshLibrary(): Promise<LibraryState> {
  const request = ++libraryRequest;
  const [videos, catalog, trash, playlists, favorites] = await Promise.all([
    apiJson<Video[]>("/api/videos").catch(() => library.videos),
    apiJson<CatalogSection[]>("/api/catalog").catch(() => library.catalog),
    apiJson<TrashEntry[]>("/api/trash").catch(() => library.trash),
    apiJson<{ playlists: Playlist[] }>("/api/playlists").catch(() => ({ playlists: library.playlists })),
    apiJson<Favorites>("/api/favorites").catch(() => library.favorites),
  ]);
  if (request !== libraryRequest) return library;
  library = {
    videos,
    catalog,
    trash: Array.isArray(trash) ? trash : [],
    playlists: playlists.playlists ?? [],
    favorites: {
      series: Array.isArray(favorites?.series) ? favorites.series : [],
      lessons: Array.isArray(favorites?.lessons) ? favorites.lessons : [],
    },
  };
  loaded = true;
  for (const fn of listeners) fn();
  return library;
}
