import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PlayerDock } from "./PlayerDock";
import { playVideo, closePlayer } from "./playerStore";
import { refreshLibrary } from "../api";
import { downloadStatusText } from "../jobs/jobsStore";

const video = { id: "שיעור.mp4", uid: "loc:youtube", title: "שיעור מיוטיוב", series: "סדרה", url: "/videos/shiur.mp4", size: 100, duration: 60, hasSubtitles: true };
beforeEach(() => {
  localStorage.clear();
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
  HTMLMediaElement.prototype.pause = vi.fn();
});
afterEach(() => { cleanup(); closePlayer(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("imported automatic captions show their origin and clicking a line seeks to its timestamp", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url === "/api/videos" ? [video]
      : url === "/api/catalog" || url === "/api/trash" ? []
      : url === "/api/playlists" ? { playlists: [] }
      : url.startsWith("/api/transcript/") ? { source: { provider: "youtube", kind: "automatic" }, segments: [{ start: 42, end: 45, text: "רעיון מרכזי בלימוד התורה" }] }
      : { notes: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  await refreshLibrary();
  render(<PlayerDock />);
  await act(async () => { playVideo(video); });
  await screen.findByText("YouTube · כתוביות אוטומטיות בעברית");
  fireEvent.click(screen.getByRole("button", { name: /רעיון מרכזי בלימוד התורה/ }));
  expect(document.querySelector("video")!.currentTime).toBe(42);
  expect(screen.queryByRole("button", { name: "צור תמלול אינטראקטיבי" })).toBeNull();

  const separator = screen.getByRole("separator", { name: "שינוי הגודל בין הנגן לתמלול" });
  expect(separator.getAttribute("aria-valuenow")).toBe("58");
  fireEvent.keyDown(separator, { key: "ArrowUp" });
  expect(separator.getAttribute("aria-valuenow")).toBe("54");
  expect(localStorage.getItem("torah-player-video-ratio")).toBe("54");
});

test("copying the transcript puts every line, timestamped, on the clipboard", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url === "/api/videos" ? [video]
      : url === "/api/catalog" || url === "/api/trash" ? []
      : url === "/api/playlists" ? { playlists: [] }
      : url.startsWith("/api/transcript/") ? {
          segments: [
            { start: 5, end: 10, text: "פתיחה" },
            { start: 65, end: 70, text: "המשך השיעור" },
          ],
        }
      : { notes: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

  await refreshLibrary();
  render(<PlayerDock />);
  await act(async () => { playVideo(video); });
  await screen.findByText("פתיחה");

  fireEvent.click(screen.getByRole("button", { name: "העתק את כל התמלול" }));
  expect(writeText).toHaveBeenCalledWith("0:05  פתיחה\n1:05  המשך השיעור");
});

test("without clipboard support, copying fails calmly instead of throwing", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url === "/api/videos" ? [video]
      : url === "/api/catalog" || url === "/api/trash" ? []
      : url === "/api/playlists" ? { playlists: [] }
      : url.startsWith("/api/transcript/") ? { segments: [{ start: 5, end: 10, text: "פתיחה" }] }
      : { notes: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });

  await refreshLibrary();
  render(<PlayerDock />);
  await act(async () => { playVideo(video); });
  await screen.findByText("פתיחה");

  expect(() => fireEvent.click(screen.getByRole("button", { name: "העתק את כל התמלול" }))).not.toThrow();
});

test("download status distinguishes caption lookup, imported captions, and manual fallback", () => {
  const job = { key: "1", jobId: "1", url: "https://youtu.be/x", title: "שיעור", progress: 0, status: "running" };
  expect(downloadStatusText({ ...job, phase: "captions" })).toContain("מחפש כתוביות");
  expect(downloadStatusText({ ...job, status: "done", captionStatus: "manual" })).toContain("עם כתוביות בעברית");
  expect(downloadStatusText({ ...job, status: "done", captionStatus: "failed" })).toContain("אפשר לתמלל בנגן");
});
