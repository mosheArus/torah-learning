// On-demand validation of the Manitou catalog: every lesson page answers and is
// not login-walled, and every "| media:" file actually streams. NOT part of
// `pnpm test` (it needs the network and a couple of minutes) — run it when you
// want to know what broke:
//
//   pnpm validate:links            # everything
//   pnpm validate:links -- --media # only the media files
//   pnpm validate:links -- --pages # only the lesson pages
//
// Exit code 0 = all good; 1 = problems (listed one per line, TSV-friendly).

import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCatalog } from "../apps/server/src/catalog.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const only = process.argv.includes("--media") ? "media" : process.argv.includes("--pages") ? "pages" : "all";

const lessons = [];
for (const section of parseCatalog(path.join(ROOT, "manitou_all_links.md"))) {
  for (const series of section.series) {
    for (const lesson of series.lessons) {
      lessons.push({ ...lesson, section: section.title, series: series.title });
    }
  }
}

const problems = [];
let checked = 0;

async function checkPage(l) {
  try {
    const res = await fetch(l.url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
    const finalUrl = res.url || l.url;
    if (!res.ok) return problems.push(["page-dead", res.status, l.url, l.series, l.title]);
    if (finalUrl.includes("/login")) return problems.push(["page-login", res.status, l.url, l.series, l.title]);
    const html = await res.text();
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    if (title.trim().startsWith("התחבר")) problems.push(["page-login", res.status, l.url, l.series, l.title]);
  } catch (err) {
    problems.push(["page-error", err.name || "fetch", l.url, l.series, l.title]);
  }
}

async function checkMedia(l) {
  try {
    const res = await fetch(l.media, {
      headers: { "User-Agent": "Mozilla/5.0", Range: "bytes=0-1" },
      redirect: "follow",
    });
    const type = res.headers.get("content-type") || "";
    if (res.status !== 206 && res.status !== 200) {
      problems.push(["media-dead", res.status, l.media, l.series, l.title]);
    } else if (/text\/html/.test(type)) {
      // An HTML answer for a media file is a login wall or an error page.
      problems.push(["media-walled", type, l.media, l.series, l.title]);
    }
    // Read nothing further — the two bytes already proved it streams.
    await res.body?.cancel?.();
  } catch (err) {
    problems.push(["media-error", err.name || "fetch", l.media, l.series, l.title]);
  }
}

// A small pool: fast enough to finish in minutes, polite enough not to hammer.
async function runPool(items, worker, size = 4) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length) {
        const item = queue.shift();
        await worker(item);
        checked++;
        if (checked % 50 === 0) console.error(`… ${checked} checked, ${problems.length} problems`);
        await new Promise((r) => setTimeout(r, 100));
      }
    })
  );
}

const withMedia = lessons.filter((l) => l.media);
console.error(`catalog: ${lessons.length} lessons, ${withMedia.length} with media (checking: ${only})`);

if (only !== "media") await runPool(lessons, checkPage);
if (only !== "pages") await runPool(withMedia, checkMedia);

if (problems.length) {
  console.log("kind\tdetail\turl\tseries\ttitle");
  for (const p of problems) console.log(p.join("\t"));
}
console.error(`\nchecked ${checked} · problems ${problems.length}`);
process.exit(problems.length ? 1 : 0);
