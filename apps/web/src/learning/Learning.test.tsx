import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReviewBlock } from "./ReviewBlock";
import { ReflectionDialog } from "./ReflectionDialog";
import { PlayerDock } from "../player/PlayerDock";
import { closePlayer, getPlaying, playCatalogLesson, playQueueStart } from "../player/playerStore";

const note = { noteId: 12, uid: "cat:1", text: "הרעיון ששמרתי", atSec: 42, createdAt: 1, updatedAt: 1, lesson: { title: "שיעור א", series: "בראשית", kind: "catalog", url: "https://example.com/shiur", filename: null } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
beforeEach(() => {
  localStorage.clear();
  closePlayer();
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
  HTMLMediaElement.prototype.pause = vi.fn();
});
afterEach(() => { cleanup(); closePlayer(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("review hides the answer, preserves it after a failed save, and removes it after success", async () => {
  let answered = false;
  let fail = true;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/review")) {
      expect(JSON.parse(String(init?.body))).toEqual({ remembered: false });
      if (fail) return json({ error: "offline" }, 503);
      answered = true; return json({});
    }
    return json({ notes: answered ? [] : [note], total: answered ? 0 : 1, nextDueAt: answered ? Date.now() + 86400000 : null });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<ReviewBlock />);
  await screen.findByText("שיעור א");
  expect(screen.queryByText(note.text)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "הצג את ההערה שלי" }));
  expect(screen.getByText(note.text)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "נחזור על זה מחר" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "נחזור על זה מחר" }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.getByText(note.text)).toBeDefined();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "נחזור על זה מחר" }));
  await screen.findByText(/כל החזרות להיום הושלמו/);
  expect(screen.queryByText(note.text)).toBeNull();
});

test("reflection keeps typed answers on failure and saves a single note with the original lesson and timestamp", async () => {
  const onClose = vi.fn();
  let fail = true;
  const fetcher = vi.fn(async () => fail ? json({ error: "offline" }, 503) : json({ noteId: 1 }));
  vi.stubGlobal("fetch", fetcher);
  render(<ReflectionDialog uid="cat:1" title="שיעור א" atSec={42} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("מה הרעיון המרכזי שלמדת?"), { target: { value: "רעיון במילים שלי" } });
  fireEvent.click(screen.getByRole("button", { name: "שמור במחברת" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "שמור במחברת" }) as HTMLButtonElement).disabled).toBe(false));
  expect(onClose).not.toHaveBeenCalled();
  expect((screen.getByLabelText("מה הרעיון המרכזי שלמדת?") as HTMLTextAreaElement).value).toBe("רעיון במילים שלי");
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "שמור במחברת" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const request = (fetcher.mock.calls as unknown as [string, RequestInit][])[1];
  expect(request[0]).toBe("/api/notes");
  expect(JSON.parse(String(request[1].body))).toEqual({ uid: "cat:1", atSec: 42, text: "סיכום הלימוד\n\nמה הרעיון המרכזי שלמדת?\nרעיון במילים שלי" });
});

test("finishing a catalog lesson offers reflection; skipping writes no note", async () => {
  const fetcher = vi.fn(async () => json({ notes: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(<PlayerDock />);
  await act(async () => { playCatalogLesson({ title: "שיעור א", uid: "cat:1", url: "https://example.com/shiur", media: "https://example.com/media.mp3" }, "בראשית"); });
  fireEvent.ended(document.querySelector("video")!);
  await screen.findByRole("dialog", { name: "רגע של מחשבה" });
  fireEvent.click(screen.getByRole("button", { name: "דלג הפעם" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "רגע של מחשבה" })).toBeNull());
  expect((fetcher.mock.calls as unknown as [string, RequestInit?][]).some(([url, init]) => url === "/api/notes" && init?.method === "POST")).toBe(false);
});

test("a playlist waits for reflection then continues to the next lesson on skip", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ notes: [] })));
  const videos = [1, 2].map((n) => ({ id: `${n}.mp4`, uid: `loc:${n}`, title: `שיעור ${n}`, series: "חולין", url: `/videos/${n}.mp4`, size: 100, hasSubtitles: false, duration: 60 }));
  render(<PlayerDock />);
  await act(async () => { playQueueStart(videos, 0); });
  fireEvent.ended(document.querySelector("video")!);
  await screen.findByRole("dialog", { name: "רגע של מחשבה" });
  expect(getPlaying()?.uid).toBe("loc:1");
  fireEvent.click(screen.getByRole("button", { name: "דלג הפעם" }));
  await waitFor(() => expect(getPlaying()?.uid).toBe("loc:2"));
});
