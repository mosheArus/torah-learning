// Typed facade over the shared plain-JS progress module (lib/progress.js —
// the live copy, tested via tests/client.test.js). Everything reads the same
// in-memory objects the vanilla client used; writes coalesce to the server.

import * as P from "./progress.js";

export interface ProgressEntry {
  time?: number;
  duration?: number;
  done?: boolean;
  dismissed?: boolean;
  updatedAt?: number;
}

export interface Mark {
  seconds: number;
  updatedAt?: number;
}

export const progress = P.progress as Record<string, ProgressEntry>;
export const visited = P.visited as Record<string, boolean>;
export const marks = P.marks as Record<string, Mark>;

export const setProgress = P.setProgress as (id: string, data: Partial<ProgressEntry>) => void;
export const clearProgress = P.clearProgress as (id: string) => void;
export const clearAllProgress = P.clearAllProgress as () => Promise<void>;
export const clearAllMediaProgress = P.clearAllMediaProgress as () => Promise<void>;
export const markVisited = P.markVisited as (url: string) => void;
export const unmarkVisited = P.unmarkVisited as (url: string) => void;
export const clearAllVisited = P.clearAllVisited as () => Promise<void>;
export const setMark = P.setMark as (url: string, seconds: number) => void;
export const clearMark = P.clearMark as (url: string) => void;
export const clearAllMarks = P.clearAllMarks as () => Promise<void>;
export const hasLegacyBackup = P.hasLegacyBackup as () => boolean;
export const dropLegacyBackup = P.dropLegacyBackup as () => void;
export const refreshProgress = P.refreshProgress as () => Promise<void>;
export const initProgress = P.initProgress as () => Promise<{ offline: boolean; imported: unknown }>;
export const renameKey = P.renameKey as (oldId: string, newId: string) => void;
export const flushNow = P.flushNow as () => Promise<void>;
export const isOnline = P.isOnline as () => boolean;
export const onConnectionChange = P.onConnectionChange as (fn: (online: boolean) => void) => void;

export const pct = P.pct as (id: string) => number;
export const pctFromRaw = P.pctFromRaw as (time?: number, duration?: number, done?: boolean) => number;
export const remainingMinutes = P.remainingMinutes as (id: string) => number | null;
export const statusFromRaw = P.statusFromRaw as (time?: number, duration?: number, done?: boolean) => string | null;
export const parseMarkInput = P.parseMarkInput as (raw: string) => number | null;
export const formatMark = P.formatMark as (seconds: number) => string;
