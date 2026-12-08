import { readdirSync, statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const NUM_RE = /(\d+)/g;

// ffprobe reads just the container header, so this is cheap even for a large
// file — but a scan runs synchronously, so a missing/corrupt binary or file
// must never throw and stall the library sync.
export function probeDurationSeconds(filePath) {
  try {
    const out = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", filePath],
      { encoding: "utf8", timeout: 5000 }
    );
    const seconds = parseFloat(out);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch {
    return null;
  }
}

function humanizeFilename(stem) {
  return stem.replace(/[_-]/g, " ").replace(/\s+/g, " ").trim();
}

export function parseVideos(videosDir, subtitlesDir) {
  if (!existsSync(videosDir)) return [];

  const items = readdirSync(videosDir)
    .filter((name) => /\.(mp4|mp3)$/i.test(name))
    .sort()
    .map((name) => {
      const stem = name.slice(0, -4);
      // A trailing " (2)" only marks a name that was already taken — it belongs to
      // the file, not to the lesson's place in its series, so both the episode
      // number and the series are read from the name without it.
      const base = stem.replace(/\s*\(\d+\)\s*$/, "");
      const nums = [...base.matchAll(NUM_RE)].map((m) => m[1]);
      const episode = nums.length ? parseInt(nums[nums.length - 1], 10) : null;
      const series =
        humanizeFilename(
          base.replace(/[_\s]*page[_\s]*\d+\s*$/i, "").replace(/[\s-]*שיעור\s*\d+\s*$/, "")
        ) || "Videos";
      return {
        id: name,
        title: humanizeFilename(stem),
        series,
        episode,
        kind: name.toLowerCase().endsWith(".mp3") ? "audio" : "video",
        url: `/videos/${encodeURIComponent(name)}`,
        size: statSync(path.join(videosDir, name)).size,
        hasSubtitles: existsSync(path.join(subtitlesDir, `${stem}.vtt`)),
      };
    });

  items.sort((a, b) => {
    if (a.series !== b.series) return a.series < b.series ? -1 : 1;
    return (a.episode ?? 0) - (b.episode ?? 0);
  });

  return items;
}
