// What is playing now. Module state + subscribe, same pattern as useRoute:
// any view calls playVideo()/playCatalogLesson(), the dock renders it.

import { useSyncExternalStore } from "react";
import type { CatalogLesson, Video } from "../api";
import { lessonTitle } from "../lib/lessonTitle";

export interface PlayingLesson {
  kind: "local" | "remote";
  mediaKind: "video" | "audio";
  uid: string | null;
  title: string;
  subtitle: string;
  src: string;
  /** local: the filename id progress is keyed by */
  localId: string | null;
  /** remote: the catalog page url marks are keyed by */
  url: string | null;
  /** explicit seek (a note timestamp, a transcript hit) — outranks saved resume */
  seekTo: number | null;
  /** bump to force a re-seek even when the same lesson is reopened */
  nonce: number;
}

let current: PlayingLesson | null = null;
let nonce = 0;
const listeners = new Set<() => void>();

function set(next: PlayingLesson | null) {
  current = next;
  for (const fn of listeners) fn();
}

export function usePlaying(): PlayingLesson | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current
  );
}

export function getPlaying() {
  return current;
}

// The playlist being watched: playing from a playlist fills the queue, and the
// dock's "ended" handler walks it. Playing anything outside a playlist clears it.
let playQueue: Video[] = [];
let playQueueIndex = -1;

const isAudioSource = (url: string) => /\.(mp3|m4a|aac|wav|ogg|opus)(?:[?#]|$)/i.test(url);

export function playQueueStart(videos: Video[], startIndex: number) {
  playQueue = videos;
  playQueueIndex = startIndex;
  playVideo(videos[startIndex], { queued: true });
}

// The lesson that should follow the one that just ended, or null.
export function playQueueAdvance(endedLocalId: string): Video | null {
  if (
    playQueueIndex >= 0 &&
    playQueueIndex < playQueue.length - 1 &&
    playQueue[playQueueIndex]?.id === endedLocalId
  ) {
    playQueueIndex++;
    return playQueue[playQueueIndex];
  }
  return null;
}

export function playVideo(v: Video, opts: { seekTo?: number; queued?: boolean } = {}) {
  if (!opts.queued) {
    playQueue = [];
    playQueueIndex = -1;
  }
  set({
    kind: "local",
    mediaKind: v.kind === "audio" || isAudioSource(v.id) || isAudioSource(v.url) ? "audio" : "video",
    uid: v.uid,
    title: lessonTitle(v.title, opts.queued ? playQueueIndex + 1 : undefined),
    subtitle: v.series,
    src: v.url,
    localId: v.id,
    url: null,
    seekTo: opts.seekTo ?? null,
    nonce: ++nonce,
  });
}

export function playCatalogLesson(
  lesson: CatalogLesson,
  seriesTitle: string | undefined,
  opts: { seekTo?: number } = {}
) {
  if (!lesson.media) return;
  playQueue = [];
  playQueueIndex = -1;
  set({
    kind: "remote",
    mediaKind: isAudioSource(lesson.media) ? "audio" : "video",
    uid: lesson.uid,
    title: lessonTitle(lesson.title),
    subtitle: [seriesTitle, "מתנגן ישירות מאתר מכון מניטו"].filter(Boolean).join(" · "),
    src: lesson.media,
    localId: null,
    url: lesson.url,
    seekTo: opts.seekTo ?? null,
    nonce: ++nonce,
  });
}

export function closePlayer() {
  playQueue = [];
  playQueueIndex = -1;
  set(null);
}

// A rename or delete of the playing file leaves the dock pointing at a name
// that no longer exists — close it rather than let the next play 404.
export function closePlayerIfCurrent(localId: string) {
  if (current?.localId === localId) closePlayer();
}
