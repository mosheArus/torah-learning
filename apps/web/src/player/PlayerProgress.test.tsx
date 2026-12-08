// A lesson's position was only banked 1.5s after the last timeupdate tick —
// exiting, pausing, or switching lessons right on top of a tick used to beat
// that timer, so getPlaying() no longer matched by the time it fired and the
// whole session's progress was silently dropped. These pin the fix: the
// position must be visible in the progress store the instant any of those
// three things happen, not 1.5s later.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PlayerDock } from "./PlayerDock";
import { playVideo, closePlayer } from "./playerStore";
import { refreshLibrary, type Video } from "../api";
import { progress, clearAllProgress } from "../lib/progressStore";

const LESSON_SECONDS = 1620; // 27 minutes
const STOPPED_AT = 900; // 15 minutes

const video: Video = {
  id: "שיעור.mp4",
  uid: "loc:1",
  title: "שיעור ראשון",
  series: "סדרה",
  url: "/videos/1.mp4",
  size: 100,
  duration: LESSON_SECONDS,
  hasSubtitles: false,
};
const video2: Video = { ...video, id: "שיעור2.mp4", uid: "loc:2", title: "שיעור שני", url: "/videos/2.mp4" };

beforeEach(() => {
  localStorage.clear();
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
  HTMLMediaElement.prototype.pause = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body =
        url === "/api/videos" ? [video, video2]
        : url === "/api/catalog" || url === "/api/trash" ? []
        : url === "/api/playlists" ? { playlists: [] }
        : { notes: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
});
afterEach(async () => {
  cleanup();
  closePlayer();
  await clearAllProgress();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The debounced save inside onTimeUpdate only fires 1.5s after the last tick;
// none of these tests wait that long, so a pass here means the immediate
// flush paths (not the debounce) are the ones doing the work.
function tickAt(media: HTMLVideoElement, seconds: number) {
  Object.defineProperty(media, "duration", { value: LESSON_SECONDS, configurable: true });
  media.currentTime = seconds;
  fireEvent.timeUpdate(media);
}

test("leaving the player right after a tick still banks the stopped-at position", async () => {
  await refreshLibrary();
  render(<PlayerDock />);
  await act(async () => {
    playVideo(video);
  });
  const media = document.querySelector("video") as HTMLVideoElement;
  tickAt(media, STOPPED_AT);

  fireEvent.click(screen.getByRole("button", { name: "חזרה לספרייה" }));

  expect(progress[video.id]?.time).toBe(STOPPED_AT);
  expect(progress[video.id]?.duration).toBe(LESSON_SECONDS);
});

test("pausing right after a tick banks the position immediately", async () => {
  await refreshLibrary();
  render(<PlayerDock />);
  await act(async () => {
    playVideo(video);
  });
  const media = document.querySelector("video") as HTMLVideoElement;
  tickAt(media, STOPPED_AT);

  fireEvent.pause(media);

  expect(progress[video.id]?.time).toBe(STOPPED_AT);
});

test("switching to another lesson right after a tick banks the outgoing lesson's position", async () => {
  await refreshLibrary();
  render(<PlayerDock />);
  await act(async () => {
    playVideo(video);
  });
  const media = document.querySelector("video") as HTMLVideoElement;
  tickAt(media, STOPPED_AT);

  await act(async () => {
    playVideo(video2);
  });

  expect(progress[video.id]?.time).toBe(STOPPED_AT);
});
