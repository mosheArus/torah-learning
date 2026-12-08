// The state router, unchanged in spirit from the vanilla client's go({view}):
// no URLs, one route object, history handled by the views themselves (back
// links). A hook + a module-level setter so non-component code can navigate.

import { useSyncExternalStore } from "react";

export type Route =
  | { view: "home" }
  | { view: "help"; topic?: string }
  | { view: "aids"; aidId?: number }
  | { view: "plan" }
  | { view: "tracks" }
  | { view: "videos" }
  | { view: "video-lessons"; seriesIndex: number }
  | { view: "playlist"; playlistId: number; openPicker?: boolean }
  | { view: "section"; sectionIndex: number }
  | { view: "series"; sectionIndex: number; seriesIndex: number }
  | { view: "search"; query: string }
  | { view: "notes" }
  | { view: "voice"; sourceUid?: string | null; sourceTitle?: string; questionId?: number; compose?: boolean }
  | { view: "knowledge"; nodeId?: number }
  | { view: "manage" };

let route: Route = { view: "home" };
const listeners = new Set<() => void>();

export function go(next: Route) {
  route = next;
  for (const fn of listeners) fn();
}

export function getRoute(): Route {
  return route;
}

export function useRoute(): Route {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => route
  );
}
