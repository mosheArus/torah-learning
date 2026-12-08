import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { refreshLibrary, type Video, type Playlist } from "../api";
import { VideoLessonsView } from "./VideoLessonsView";
import { PlaylistView } from "./PlaylistView";
import { playQueueStart, getPlaying, closePlayer } from "../player/playerStore";
import { LessonRow } from "../ui/rows";
import { setProgress, clearAllProgress, formatMark } from "../lib/progressStore";

vi.mock("../player/playerStore", async importOriginal => ({ ...await importOriginal<typeof import("../player/playerStore")>(), playQueueStart: vi.fn() }));
const titles = ["אמונה ובחירה חופשית", "משמעות התפילה בחיי האדם"];
let videos: Video[], playlist: Playlist, failSave: boolean;
let writes: { url: string; body: { ids?: string[]; order?: string[] } }[];

beforeEach(async () => {
  failSave = false;
  writes = [];
  videos = titles.map((title, i) => ({ id: `חבילה שיעור ${i + 1}.mp4`, uid: `loc:${i}`, title, episode: i + 1, series: "מחשבת ישראל", url: `/videos/${i}.mp4`, size: 100, duration: 60, hasSubtitles: true }));
  playlist = { playlistId: 1, title: "לימוד יומי", total: 2, done: 0, items: videos.map((v, i) => ({ uid: v.uid!, title: v.title, seriesTitle: v.series, filename: v.id, position: i, missing: false, done: false })) };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" || init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      writes.push({ url, body });
      if (failSave) return new Response(JSON.stringify({ error: "שמירת הסדר נכשלה" }), { status: 500 });
      if (url === "/api/videos/order") videos = body.ids.map((id: string) => videos.find(v => v.id === id)!);
      if (url === "/api/playlists/1") playlist.items = body.order.map((uid: string) => playlist.items.find(v => v.uid === uid)!);
      return Response.json({});
    }
    return Response.json(url === "/api/videos" ? videos : url === "/api/playlists" ? { playlists: [playlist] } : []);
  }));
  await refreshLibrary();
});
afterEach(async () => { cleanup(); closePlayer(); failSave = false; await clearAllProgress(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

test("a pack shows the full video titles and saves a move without calling merge", async () => {
  render(<VideoLessonsView seriesIndex={0} />);
  expect(screen.getByRole("button", { name: titles[0] })).toBeTruthy();
  expect(screen.getByLabelText("מספר שיעור 1")).toBeTruthy();
  expect(screen.queryByText("שיעור 1")).toBeNull();
  expect((screen.getByRole("button", { name: `העבר למעלה: ${titles[0]}` }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: `העבר למטה: ${titles[0]}` }));
  await waitFor(() => expect((screen.getByRole("button", { name: `העבר למעלה: ${titles[1]}` }) as HTMLButtonElement).disabled).toBe(true));
  expect(writes).toEqual([{ url: "/api/videos/order", body: { series: "מחשבת ישראל", ids: ["חבילה שיעור 2.mp4", "חבילה שיעור 1.mp4"] } }]);
});

test("a lesson number stays separate from the title and becomes the fallback only when the title is empty", () => {
  const view = render(<LessonRow title="שם השיעור המקורי" number={3} onOpen={() => {}} />);
  expect(screen.getByRole("button", { name: "שם השיעור המקורי" })).toBeTruthy();
  const number = screen.getByLabelText("מספר שיעור 3");
  expect(number).toBeTruthy();
  expect(number.parentElement?.firstElementChild).toBe(number);

  view.rerender(<LessonRow title="   " number={3} onOpen={() => {}} />);
  expect(screen.getByRole("button", { name: "שיעור 3" })).toBeTruthy();

  view.rerender(<LessonRow title="מחשבת ישראל שיעור 8" seriesTitle="מחשבת ישראל" number={3} onOpen={() => {}} />);
  expect(screen.getByRole("button", { name: "מחשבת ישראל שיעור 8" })).toBeTruthy();
  expect(screen.queryByText("שיעור 3")).toBeNull();
});

test("existing numbered names survive series, playlist, picker and player display", async () => {
  videos = videos.map((v, i) => ({ ...v, title: `חולין השלמה שיעור ${i + 14}`, series: "חולין השלמה" }));
  playlist.items = playlist.items.map((it, i) => ({ ...it, title: videos[i].title, seriesTitle: videos[i].series, done: i === 0 }));
  await refreshLibrary();
  const view = render(<VideoLessonsView seriesIndex={0} />);
  fireEvent.click(screen.getByRole("button", { name: videos[0].title }));
  expect(getPlaying()?.title).toBe(videos[0].title);
  expect(screen.queryByText("שיעור 1")).toBeNull();
  view.unmount();

  render(<PlaylistView playlistId={1} />);
  for (const v of videos) expect(screen.getByRole("button", { name: v.title })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+ הוסף שיעורים" }));
  for (const v of videos) expect(screen.getByRole("checkbox", { name: new RegExp(v.title) })).toBeTruthy();
});

test("playlist controls save the order and playback uses that order after reopening", async () => {
  const view = render(<PlaylistView playlistId={1} />);
  fireEvent.click(screen.getByRole("button", { name: `העבר למעלה: ${titles[1]}` }));
  await waitFor(() => expect((screen.getByRole("button", { name: `העבר למעלה: ${titles[1]}` }) as HTMLButtonElement).disabled).toBe(true));
  expect(writes[0]).toEqual({ url: "/api/playlists/1", body: { order: ["loc:1", "loc:0"] } });
  view.unmount();
  render(<PlaylistView playlistId={1} />);
  fireEvent.click(screen.getByRole("button", { name: "נגן את הפלייליסט" }));
  expect(vi.mocked(playQueueStart).mock.calls[0][0].map(v => v.title)).toEqual([...titles].reverse());
});

test("playlist picker uses video titles even when an episode number exists", () => {
  render(<PlaylistView playlistId={1} />);
  fireEvent.click(screen.getByRole("button", { name: "+ הוסף שיעורים" }));
  expect(screen.getByRole("checkbox", { name: new RegExp(titles[0]) })).toBeTruthy();
  expect(screen.queryByText("שיעור 1")).toBeNull();
});

test("a lesson under way shows where it stopped and what is left, not its length", async () => {
  videos = videos.map((v, i) => (i === 0 ? { ...v, duration: 1620 } : v));
  await refreshLibrary();
  setProgress(videos[0].id, { time: 900, duration: 1620 });
  render(<VideoLessonsView seriesIndex={0} />);

  expect(screen.getByText("עצרת ב־15:00 · נותרו 12 דק׳")).toBeTruthy();
  expect(screen.queryByText("27:00")).toBeNull();
  // A lesson that has not been started yet keeps showing its full length.
  expect(screen.getByText(formatMark(videos[1].duration!))).toBeTruthy();
});

test("failed ordering leaves the visible order intact and allows retry", async () => {
  failSave = true;
  render(<VideoLessonsView seriesIndex={0} />);
  fireEvent.click(screen.getByRole("button", { name: `העבר למטה: ${titles[0]}` }));
  await waitFor(() => expect(writes).toHaveLength(1));
  await waitFor(() => expect((screen.getByRole("button", { name: `העבר למטה: ${titles[0]}` }) as HTMLButtonElement).disabled).toBe(false));
  expect((screen.getByRole("button", { name: `העבר למעלה: ${titles[0]}` }) as HTMLButtonElement).disabled).toBe(true);
  expect(videos.map(v => v.title)).toEqual(titles);
});
