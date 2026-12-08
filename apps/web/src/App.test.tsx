// The app boots: the shell renders with the sidebar groups, the dynamic catalog
// sections, and the home view — against a mocked API. This replaces the old
// jsdom ui.test.js that booted the vanilla bundle.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "./App";
import { refreshLibrary } from "./api";

const CATALOG = [
  {
    title: "שיעורי אודיו (MP3)",
    icon: "audio",
    series: [
      {
        title: "בראשית רבה",
        lessons: [{ title: "שיעור א", url: "https://manitou.org.il/x", media: null, uid: "cat:1" }],
      },
    ],
  },
];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (url.includes("/api/videos")) return json([]);
      if (url.includes("/api/catalog")) return json(CATALOG);
      if (url.includes("/api/trash")) return json([]);
      if (url.includes("/api/playlists")) return json({ playlists: [] });
      if (url.includes("/api/schedule/today")) return json(null);
      if (url.includes("/api/calendar/today")) return json({
        at: "2026-09-15T09:00:00.000Z",
        hebrewDate: "ד׳ תשרי תשפ״ז",
        gregorianDate: "יום שלישי, 15 בספטמבר 2026",
        parsha: "פרשת האזינו",
        holidays: [],
        holiday: null,
        afterSunset: false,
        elevationAdjusted: false,
        location: { latitude: 31.778, longitude: 35.235, tzid: "Asia/Jerusalem", israel: true },
        source: { id: "hebcal", provider: "Hebcal" },
        zmanim: [
          { key: "sunrise", label: "הנץ החמה", time: "06:22", iso: "2026-09-15T03:22:55.000Z" },
          { key: "shemaGra", label: "סוף ק״ש גר״א", time: "09:28", iso: "2026-09-15T06:28:30.000Z" },
          { key: "sunset", label: "שקיעה", time: "18:45", iso: "2026-09-15T15:45:13.000Z" },
          { key: "tzeit", label: "צאת הכוכבים", time: "19:21", iso: "2026-09-15T16:21:30.000Z" },
        ],
      });
      if (url.includes("/api/daily-learning")) return json({
        date: "2026-09-15",
        dafYomi: {
          date: "2026-09-15",
          title: "דף יומי",
          assignment: "חולין דף קל״ח",
          url: "https://www.sefaria.org/Chullin.138a?lang=bi",
          done: false,
        },
        plans: [{
          planId: 1,
          title: "משנה ברכות",
          unitSingular: "פרק",
          unitPlural: "פרקים",
          firstUnit: 1,
          totalUnits: 9,
          completedUnits: 2,
          remaining: 7,
          unitsPerDay: 1,
          cadence: "daily",
          deadline: null,
          active: true,
          percent: 22,
          todayEligible: true,
          todayDone: false,
          assignment: { from: 3, to: 3, count: 1 },
          finishBy: "2026-09-21",
          health: null,
        }],
      });
      if (url.includes("/api/daily-routines")) return json({ date: "2026-09-15", routines: [] });
      if (url.includes("/api/study-aids")) return json({ aids: [] });
      if (url.includes("/api/tracks")) return json({ tracks: [], sources: [] });
      if (url.includes("/api/settings")) return json({ onboarded: true });
      if (url.includes("/api/schedule")) return json({ days: [] });
      if (url.includes("/api/progress")) return json({ migrated: true, lessons: {}, catalog: {} });
      if (url.includes("/api/my-voice")) return json({
        direction: null, directionHistory: [], questions: [], entries: [], practices: [], creations: [],
        weeklyReflections: [], events: [], featured: { question: null, entry: null, practice: null, creation: null },
        signs: { sharpenedQuestions: 0, revisedEntries: 0, reflectedPractices: 0, shapedCreations: 0, linkedThreads: 0 },
      });
      return json({});
    })
  );
});

describe("App shell", () => {
  test("renders the sidebar groups, catalog sections and the home view", async () => {
    render(<App />);
    await refreshLibrary();

    expect(screen.getByText("בית מדרש")).toBeDefined();
    expect(screen.getByText("אישי")).toBeDefined();
    expect(screen.getByText("ארכיון מניטו")).toBeDefined();
    expect(screen.getByText("המחברת")).toBeDefined();
    expect(screen.getByRole("button", { name: "עזרי לימוד" })).toBeDefined();
    expect(screen.getByRole("button", { name: "עזרה" })).toBeDefined();
    // Dynamic catalog section from the (mocked) API — appears in the sidebar
    // nav AND as a library card on home, so expect at least one of each.
    expect((await screen.findAllByText("שיעורי אודיו (MP3)")).length).toBeGreaterThanOrEqual(1);
    // The home view header:
    expect(screen.getByText("שלום")).toBeDefined();
    expect(await screen.findByText("ד׳ תשרי תשפ״ז")).toBeDefined();
    expect(screen.getByText("זמני היום")).toBeDefined();
    expect(screen.getByText("שקיעה")).toBeDefined();
    expect(screen.getByText("18:45")).toBeDefined();
    expect(await screen.findByText("דף יומי")).toBeDefined();
    expect(screen.getByText("חולין דף קל״ח")).toBeDefined();
    expect(screen.getByText("משנה ברכות")).toBeDefined();
    expect(screen.getByText("פרק 3")).toBeDefined();
    expect(screen.getByText("מסלול ספר חדש")).toBeDefined();
  });
});
