// The speed picker, which exists because Chrome's own ⋮ menu stops at 2×.
// The assertion that matters is the last one: picking 3× actually lands on the
// media element, because that is the thing the user could not do before.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PlayerDock } from "./PlayerDock";
import { playCatalogLesson } from "./playerStore";

const LESSON = {
  title: "שיעור א",
  url: "https://manitou.org.il/x",
  media: "https://manitou.org.il/x.mp3",
  uid: "cat:1",
};

beforeEach(() => {
  localStorage.clear();
  // jsdom has no media pipeline: play() is unimplemented and would reject the
  // dock's mount effect before it ever set a rate.
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }))
  );
});

afterEach(cleanup);

describe("playback speed", () => {
  const openPlayer = async () => {
    render(<PlayerDock />);
    await act(async () => {
      playCatalogLesson(LESSON, "בראשית רבה");
    });
    return document.querySelector("video") as HTMLVideoElement;
  };

  test("picking 3× sets it on the media element and remembers it", async () => {
    const media = await openPlayer();
    expect(media.playbackRate).toBe(1);

    fireEvent.click(screen.getByTitle(/מהירות נגינה/));
    // Past the old 2× ceiling in one click — the whole point of the picker.
    fireEvent.click(screen.getByRole("menuitemradio", { name: "3×" }));
    expect(media.playbackRate).toBe(3);

    // jsdom never fires ratechange on its own; the browser does, and that is
    // the single path on which the speed is persisted and the pill relabelled.
    await act(async () => {
      fireEvent.rateChange(media);
    });
    expect(localStorage.getItem("torah-playback-rate")).toBe("3");
    expect(screen.getByTitle(/מהירות נגינה/).textContent).toContain("3×");
  });

  test("the slider covers 0.25× to 3× and the keys cannot escape it", async () => {
    const media = await openPlayer();
    fireEvent.click(screen.getByTitle(/מהירות נגינה/));
    const slider = screen.getByRole("slider", { name: "מהירות נגינה" });

    fireEvent.keyDown(slider, { key: "End" });
    expect(media.playbackRate).toBe(3);
    fireEvent.keyDown(document, { key: "+" }); // the ceiling holds
    expect(media.playbackRate).toBe(3);

    fireEvent.keyDown(slider, { key: "Home" });
    expect(media.playbackRate).toBe(0.25);
    fireEvent.keyDown(document, { key: "-" }); // and so does the floor
    expect(media.playbackRate).toBe(0.25);

    // Arrows on the slider trim the speed; the dock must not seek instead.
    const before = media.currentTime;
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(media.playbackRate).toBe(0.3);
    expect(media.currentTime).toBe(before);
  });

  test("0 returns to normal speed from anywhere", async () => {
    const media = await openPlayer();
    fireEvent.click(screen.getByTitle(/מהירות נגינה/));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "2.5×" }));
    expect(media.playbackRate).toBe(2.5);

    fireEvent.keyDown(document, { code: "Digit0" });
    expect(media.playbackRate).toBe(1);
  });

  test("+ and - still change speed when the native fullscreen video owns focus", async () => {
    const media = await openPlayer();

    // Native fullscreen targets keyboard events at the video element. The
    // player's focus guard must keep native playback keys native without
    // swallowing the app's speed controls.
    media.focus();
    fireEvent.keyDown(media, { key: "+" });
    expect(media.playbackRate).toBe(1.25);

    fireEvent.keyDown(media, { key: "-" });
    expect(media.playbackRate).toBe(1);
  });
});

describe("Manitou download", () => {
  test("the remote player exposes a direct download button", async () => {
    render(<PlayerDock />);
    await act(async () => {
      playCatalogLesson(LESSON, "בראשית רבה");
    });

    const button = screen.getByRole("button", { name: "הורד לספרייה" });
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ jobs: [{ jobId: "test-download", status: "error", error: "test" }] }), { status: 200 })
    );
    fireEvent.click(button);

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/download",
        expect.objectContaining({ method: "POST", body: expect.stringContaining(LESSON.url) })
      );
    });
  });
});

describe("responsive audio player", () => {
  test("audio starts compact, shows a visualizer, and can be made smaller", async () => {
    render(<PlayerDock />);
    await act(async () => {
      playCatalogLesson(LESSON, "בראשית רבה");
    });

    expect(document.querySelector(".audio-visualizer")).not.toBeNull();
    const separator = screen.getByRole("separator", { name: "שינוי הגודל בין הנגן לתמלול" });
    expect(separator.getAttribute("aria-valuenow")).toBe("26");

    fireEvent.click(screen.getByRole("button", { name: "הקטן את הנגן" }));
    expect(separator.getAttribute("aria-valuenow")).toBe("18");
    expect(localStorage.getItem("torah-player-audio-ratio")).toBe("18");
  });
});

describe("the shortcut list", () => {
  test("H opens it, Escape closes it", async () => {
    render(<PlayerDock />);
    await act(async () => {
      playCatalogLesson(LESSON, "בראשית רבה");
    });
    expect(screen.queryByRole("dialog", { name: "קיצורי מקלדת" })).toBeNull();

    await act(async () => {
      fireEvent.keyDown(document, { code: "KeyH" });
    });
    const panel = screen.getByRole("dialog", { name: "קיצורי מקלדת" });
    // It has to name the speed keys, or the range past 2× stays undiscovered.
    expect(panel.textContent).toContain("מהירות");
    expect(panel.textContent).toContain("חידוש");

    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByRole("dialog", { name: "קיצורי מקלדת" })).toBeNull();
  });

  test("the lesson does not move while the list is being read", async () => {
    render(<PlayerDock />);
    await act(async () => {
      playCatalogLesson(LESSON, "בראשית רבה");
    });
    const media = document.querySelector("video") as HTMLVideoElement;

    await act(async () => {
      fireEvent.keyDown(document, { code: "KeyH" });
    });
    fireEvent.keyDown(document, { key: "+" });
    expect(media.playbackRate).toBe(1);

    // H closes it again, and the shortcuts come back.
    await act(async () => {
      fireEvent.keyDown(document, { code: "KeyH" });
    });
    fireEvent.keyDown(document, { key: "+" });
    expect(media.playbackRate).toBe(1.25);
  });
});
