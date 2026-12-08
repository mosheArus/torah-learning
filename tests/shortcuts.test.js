// The player shortcut mapping is a pure module, so the whole behavior table is
// testable without a DOM.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
// The live copy moved to the React client (apps/web) during the HeroUI
// migration; apps/client keeps a frozen duplicate until cutover.
import { shortcutFor, clampRate } from "../apps/web/src/lib/shortcuts.js";

describe("player shortcuts", () => {
  test("the mapping table", () => {
    assert.deepEqual(shortcutFor({ key: " " }), { type: "toggle" });
    assert.deepEqual(shortcutFor({ key: "ArrowRight" }), { type: "seek", by: 10 });
    assert.deepEqual(shortcutFor({ key: "ArrowLeft" }), { type: "seek", by: -10 });
    assert.deepEqual(shortcutFor({ key: "ArrowRight", shiftKey: true }), { type: "seek", by: 60 });
    assert.deepEqual(shortcutFor({ key: "ArrowLeft", shiftKey: true }), { type: "seek", by: -60 });
    assert.deepEqual(shortcutFor({ key: "+" }), { type: "rate", by: 0.25 });
    assert.deepEqual(shortcutFor({ key: "=" }), { type: "rate", by: 0.25 }); // unshifted plus
    assert.deepEqual(shortcutFor({ key: "-" }), { type: "rate", by: -0.25 });
    // The physical N key means "note" on any layout — on Hebrew it types מ,
    // so the mapping must go by code, not by key.
    assert.deepEqual(shortcutFor({ key: "n", code: "KeyN" }), { type: "note" });
    assert.deepEqual(shortcutFor({ key: "מ", code: "KeyN" }), { type: "note" });
  });

  test("unmapped keys pass through untouched", () => {
    for (const key of ["a", "Enter", "Escape", "ArrowUp", "Tab", "ש"]) {
      assert.equal(shortcutFor({ key }), null, `${key} should not be captured`);
    }
    // A key that merely types the letter n (KeyJ on some layouts) is not the shortcut.
    assert.equal(shortcutFor({ key: "n", code: "KeyJ" }), null);
  });

  test("speed keys step by a quarter, and 0 goes back to normal", () => {
    assert.deepEqual(shortcutFor({ key: ">" }), { type: "rate", by: 0.25 });
    assert.deepEqual(shortcutFor({ key: "<" }), { type: "rate", by: -0.25 });
    assert.deepEqual(shortcutFor({ code: "Digit0" }), { type: "rate", to: 1 });
  });

  test("H and ? ask for the shortcut list", () => {
    assert.deepEqual(shortcutFor({ code: "KeyH" }), { type: "help" });
    assert.deepEqual(shortcutFor({ key: "?" }), { type: "help" });
  });

  test("rate holds to twentieths inside 0.25–3", () => {
    assert.equal(clampRate(1 + 0.25), 1.25);
    assert.equal(clampRate(0.25 - 0.25), 0.25); // the floor
    assert.equal(clampRate(2.5 + 0.25), 2.75); // the old 2.5 ceiling is gone
    assert.equal(clampRate(3 + 0.25), 3); // and 3 is the new one
    assert.equal(clampRate(1.13), 1.15); // a drag lands on a twentieth
    assert.equal(clampRate(1.12), 1.1);
    // A dragged rate must never reach the media element as 1.7500000000000002.
    assert.equal(String(clampRate(1.74)), "1.75");
    assert.equal(clampRate(NaN), 1); // a corrupt localStorage value
  });
});
