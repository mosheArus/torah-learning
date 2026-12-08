// ---------- The watch clock ----------
// Time actually spent, which is the number the streak is built on — and a number
// that has to be honest, because a streak kept by accident is worth nothing.
//
// Extracted verbatim from apps/client/src/plan.js for the React client; the one
// change is that the "study time logged" notification is an injected callback
// (`onLogged`) instead of plan.js's module-global `ui`.

const CHUNK_CAP_SECONDS = 15 * 60;
const FLUSH_MS = 60 * 1000;

// `doc` and `win` are parameters rather than globals so the clock can be tested
// without pretending to be a browser — setting a fake `window` on globalThis
// confuses tooling that sniffs for it.
export function createStudyClock({
  media,
  getUid,
  onLogged,
  doc = typeof document === "undefined" ? null : document,
  win = typeof window === "undefined" ? null : window,
  // Injected so the rules below can be tested against exact elapsed times rather
  // than real sleeps — the arithmetic is the whole point, and it deserves precise
  // assertions instead of tolerance ranges.
  now = () => (typeof performance === "undefined" ? Date.now() : performance.now()),
}) {
  let startedAt = null;
  let lastWall = null;
  let lastMedia = null;
  let accrued = 0;
  let uid = null;
  let flushTimer = null;

  const uuid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  function begin() {
    if (lastWall !== null) return;
    uid = getUid() || uid;
    startedAt = startedAt || Date.now();
    lastWall = now();
    lastMedia = media.currentTime;
    if (!flushTimer) flushTimer = setInterval(() => flush(), FLUSH_MS);
  }

  // The whole safety net is one min(). Wall time alone would credit a laptop that
  // slept mid-lesson; media time alone would credit a seek across an hour. The
  // smaller of the two is true in every case — including playing at 1.5×, where
  // the time in the chair is what counts, and a stall, where neither clock moved.
  function accrue() {
    if (lastWall === null) return;
    const wall = (now() - lastWall) / 1000;
    const rate = media.playbackRate || 1;
    const played = Math.max(0, media.currentTime - lastMedia) / rate;
    accrued += Math.max(0, Math.min(wall, played));
    lastWall = now();
    lastMedia = media.currentTime;
  }

  function stop() {
    accrue();
    lastWall = null;
  }

  async function flush({ final = false } = {}) {
    if (lastWall !== null) accrue();
    const seconds = Math.min(accrued, CHUNK_CAP_SECONDS);
    if (seconds < 1) {
      if (final) reset();
      return;
    }
    const payload = {
      chunkId: uuid(),
      uid,
      startedAt: startedAt || Date.now(),
      seconds,
      rate: media.playbackRate || 1,
      source: "player",
    };
    accrued = 0;
    startedAt = Date.now();

    try {
      await fetch("/api/study/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        // Without this the last chunk never leaves a page that is unloading.
        keepalive: true,
      });
      onLogged?.(seconds);
    } catch {
      // Losing a minute of credit is not worth an error in the user's face; the
      // next flush carries on from here.
      accrued += seconds;
    }
    if (final) reset();
  }

  function reset() {
    if (flushTimer) clearInterval(flushTimer);
    flushTimer = null;
    startedAt = null;
    lastWall = null;
    accrued = 0;
  }

  media.addEventListener("play", begin);
  media.addEventListener("playing", begin);
  media.addEventListener("timeupdate", () => {
    if (lastWall !== null) accrue();
  });
  // A seek must not be credited, so the clock stops for its duration.
  media.addEventListener("seeking", stop);
  media.addEventListener("seeked", () => {
    lastMedia = media.currentTime;
    if (!media.paused) begin();
  });
  media.addEventListener("ratechange", accrue);
  media.addEventListener("pause", () => {
    stop();
    flush();
  });
  media.addEventListener("ended", () => {
    stop();
    flush({ final: true });
  });
  doc?.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "hidden") {
      accrue();
      flush();
    }
  });
  win?.addEventListener("pagehide", () => {
    accrue();
    flush();
  });

  return {
    // Switching lessons: bank what belongs to the old one before the uid changes.
    async switchTo(nextUid) {
      stop();
      await flush({ final: true });
      uid = nextUid;
    },
    flush,
    // Stops the flush interval without sending anything. The page never needs
    // this — it lives as long as the tab — but a test process would otherwise be
    // held open by the timer.
    dispose: reset,
  };
}
