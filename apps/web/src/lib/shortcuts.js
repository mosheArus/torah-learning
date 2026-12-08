// Player keyboard shortcuts, as a pure mapping so the logic is testable without
// a DOM. main.js decides *whether* a keydown belongs to the player (dock open,
// focus not in an input, no modal); this module only decides *what it means*.

// The speed range the player offers: from a quarter of normal — slow enough to
// catch a word in a difficult sugya — up to 3×. The keys move in quarters; the
// slider is free to land anywhere on a twentieth, so a drag feels continuous
// rather than notched.
export const MIN_RATE = 0.25;
export const MAX_RATE = 3;
export const RATE_STEP = 0.25;
const GRAIN = 0.05;

export function clampRate(rate) {
  if (!Number.isFinite(rate)) return 1;
  const stepped = Math.round(rate / GRAIN) * GRAIN;
  // Binary floats leave 1.7500000000000002 behind; two decimals is the most a
  // twentieth can need, and the label prints what the media element holds.
  const tidy = Math.round(stepped * 100) / 100;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, tidy));
}

export function shortcutFor({ key, shiftKey = false, code = "" }) {
  if (key === " ") return { type: "toggle" };
  if (key === "ArrowLeft") return { type: "seek", by: shiftKey ? -60 : -10 };
  if (key === "ArrowRight") return { type: "seek", by: shiftKey ? 60 : 10 };
  // Two ways to the same step: +/- is what the fingers reach for, and >/< is
  // what anyone who has used YouTube already knows.
  if (key === "+" || key === "=" || key === ">") return { type: "rate", by: RATE_STEP };
  if (key === "-" || key === "<") return { type: "rate", by: -RATE_STEP };
  // Physical keys, so they survive the Hebrew layout, where they type other
  // letters entirely: N pauses and jumps to the note input — a chiddush
  // shouldn't wait for the mouse — and H opens the shortcut list.
  if (code === "KeyN") return { type: "note" };
  if (code === "KeyH" || key === "?") return { type: "help" };
  // Back to plain speed without hunting for 1× on the slider.
  if (code === "Digit0" || code === "Numpad0") return { type: "rate", to: 1 };
  return null;
}
