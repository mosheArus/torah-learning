import { beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MyVoiceView } from "./MyVoiceView";
import { go } from "../useRoute";

const EMPTY = {
  direction: null,
  directionHistory: [],
  questions: [],
  entries: [],
  practices: [],
  creations: [],
  weeklyReflections: [],
  events: [],
  featured: { question: null, entry: null, practice: null, creation: null },
  signs: { sharpenedQuestions: 0, revisedEntries: 0, reflectedPractices: 0, shapedCreations: 0, linkedThreads: 0 },
};

let requests: { url: string; init?: RequestInit }[];

beforeEach(() => {
  requests = [];
  go({ view: "voice" });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    return new Response(JSON.stringify(init?.method === "POST" ? { entryId: 1 } : EMPTY), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }));
});

describe("MyVoiceView", () => {
  test("offers a calm empty state without requiring every part", async () => {
    render(<MyVoiceView />);
    expect(await screen.findByRole("heading", { name: "הקול שלי" })).toBeDefined();
    expect(screen.getByText("אפשר להתחיל משאלה שלא צריך לפתור מיד")).toBeDefined();
    expect(screen.getByText("משפט אחד מספיק")).toBeDefined();
    expect(screen.getByText(/אין כאן ניתוח אישיות/)).toBeDefined();
  });

  test("opens 'what met me' from a lesson and posts the stable lesson link", async () => {
    go({ view: "voice", sourceUid: "loc:lesson-1", sourceTitle: "שיעור על הקשבה" });
    render(<MyVoiceView />);
    expect(await screen.findByRole("dialog", { name: "רשומה חדשה" })).toBeDefined();
    expect(screen.getByText(/מקושר לפריט הלימוד:/)).toBeDefined();
    fireEvent.change(screen.getByRole("textbox", { name: /מה פגש אותי כאן/ }), { target: { value: "הבנתי שההקשבה קודמת לתשובה" } });
    fireEvent.click(screen.getByRole("button", { name: "שמור רשומה" }));
    await waitFor(() => expect(requests.some((request) => request.url === "/api/my-voice/entries" && request.init?.method === "POST")).toBe(true));
    const saved = requests.find((request) => request.url === "/api/my-voice/entries" && request.init?.method === "POST");
    expect(JSON.parse(String(saved?.init?.body))).toMatchObject({
      content: "הבנתי שההקשבה קודמת לתשובה",
      lessonUid: "loc:lesson-1",
      sourceKind: "lesson",
      sourceLabel: "שיעור על הקשבה",
    });
  });
});
