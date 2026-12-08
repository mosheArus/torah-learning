import { afterEach, expect, test, vi } from "vitest";
import { addToStage, clearStage, downloads, setCustomName, setSeriesName, stage, stagePlaceholder, submitStage } from "./jobsStore";

afterEach(() => { clearStage(); downloads.clear(); vi.unstubAllGlobals(); });

test("submitting before resolution leaves the title for the downloader; series grouping never becomes the title", async () => {
  const requests: { url: string; body: any }[] = [];
  let resolvePreview!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, body: JSON.parse(String(init?.body)) });
    if (url.endsWith("/resolve")) return new Promise<Response>(resolve => { resolvePreview = resolve; });
    return Promise.resolve(Response.json({ jobs: [] }));
  }));

  addToStage(["https://example.com/lesson"]);
  setSeriesName("חולין השלמה");
  expect(stage[0].state).toBe("resolving");
  submitStage();
  const submitted = requests.find(r => r.url === "/api/download")!.body.items[0];
  expect(submitted).toEqual({ url: "https://example.com/lesson", title: "", filenameTitle: "חולין השלמה שיעור 1" });
  resolvePreview(Response.json({ title: "השם שהגיע מאוחר" }));
  await vi.waitFor(() => expect(stage).toHaveLength(0));
});

test("source titles and custom titles survive series naming with punctuation intact", async () => {
  const source = 'חולין — שיעור 5: "מבוא" / חלק א';
  let submitted: any;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/resolve")) return Response.json({ title: source });
    submitted = JSON.parse(String(init?.body));
    return Response.json({ jobs: [] });
  }));
  addToStage(["https://example.com/one", "https://example.com/two"]);
  await vi.waitFor(() => expect(stage.every(item => item.state === "ready")).toBe(true));
  setSeriesName("חולין השלמה");
  expect(stagePlaceholder(stage[0], 0)).toBe(source);
  setCustomName(stage[1].key, 'השם שלי: "פתיחה"');
  submitStage();
  expect(submitted.items.map((item: any) => item.title)).toEqual([source, 'השם שלי: "פתיחה"']);
  expect(submitted.items.map((item: any) => item.filenameTitle)).toEqual(["חולין השלמה שיעור 1", "חולין השלמה שיעור 2"]);
});
