import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, linkSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";

export function isYouTubeUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) &&
      (url.hostname === "youtu.be" || url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com"));
  } catch { return false; }
}

// Deliberately independent of the media download: unavailable captions must
// never cause a successful video transfer to fail. No browser cookies required.
function readMetadata(url, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn("yt-dlp", [
      "--ignore-config", "--skip-download", "--dump-single-json", "--no-warnings",
      "--ignore-no-formats-error", "--no-playlist", "--playlist-items", "1",
      "--socket-timeout", "15", "--retries", "1", "--extractor-retries", "1", "--", url,
    ], { signal });
    let output = "";
    let stderr = "";
    let tooLarge = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (tooLarge) return;
      output += chunk.toString();
      if (output.length > 24 * 1024 * 1024) { tooLarge = true; child.kill("SIGTERM"); }
    });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-2000); });
    child.once("error", reject);
    child.once("close", (code) => {
      if (tooLarge) return reject(new Error("YouTube metadata exceeded the size limit"));
      if (code !== 0) return reject(new Error(stderr || "YouTube captions lookup failed"));
      try {
        let info = JSON.parse(output);
        if (Array.isArray(info.entries)) info = info.entries.find(Boolean);
        if (!info) throw new Error("No video metadata");
        resolve(info);
      } catch (err) { reject(err); }
    });
  });
}

export function hebrewCaptionTracks(info) {
  const result = [];
  for (const [kind, languages] of [["manual", info.subtitles], ["automatic", info.automatic_captions]]) {
    for (const language of Object.keys(languages || {}).sort()) {
      if (!/^(he|iw)(?:-|$)/i.test(language)) continue;
      const formats = languages[language].filter((track) => {
        try {
          const url = new URL(track.url);
          return ["https:", "http:"].includes(url.protocol) && !url.searchParams.has("tlang") && ["json3", "vtt"].includes(track.ext);
        } catch { return false; }
      }).sort((a, b) => (a.ext === "json3" ? 0 : 1) - (b.ext === "json3" ? 0 : 1));
      if (formats.length) result.push({ kind, language, formats });
    }
  }
  return result;
}

function decodeVttText(text) {
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text.replace(/<[^>]*>/g, "").replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (raw, entity) => {
    if (entity[0] !== "#") return entities[entity.toLowerCase()] ?? raw;
    const n = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : raw;
  });
}

function clockSeconds(raw) {
  const parts = raw.split(":").map(Number);
  return parts.reduce((n, p) => n * 60 + p, 0);
}

export function parseCaptions(raw, format, { automatic = false } = {}) {
  let segments;
  if (format === "json3") {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.events)) throw new Error("Invalid YouTube caption events");
    segments = parsed.events.filter((e) => Array.isArray(e.segs)).map((e) => ({
      start: Number(e.tStartMs) / 1000,
      end: (Number(e.tStartMs) + Number(e.dDurationMs)) / 1000,
      text: e.segs.map((s) => typeof s.utf8 === "string" ? s.utf8 : "").join(""),
    }));
  } else if (format === "vtt") {
    if (!/^\uFEFF?WEBVTT(?:\s|$)/.test(raw)) throw new Error("Invalid WebVTT header");
    segments = [];
    const lines = raw.replace(/\r/g, "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(/^((?:\d+:)?\d{2}:\d{2}\.\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}\.\d{3})/);
      if (!match) continue;
      const text = [];
      while (++i < lines.length && lines[i].trim()) text.push(lines[i]);
      segments.push({ start: clockSeconds(match[1]), end: clockSeconds(match[2]), text: decodeVttText(text.join(" ")) });
    }
  } else throw new Error("Unsupported caption format");

  const clean = segments.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() }))
    .filter((s) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const result = [];
  for (const segment of clean) {
    const previous = result.at(-1);
    // Automatic captions can repeat the last line as the next rolls on screen.
    // Only remove overlapping repetitions; actual repeated speech stays intact.
    if (automatic && previous && segment.start < previous.end) {
      if (previous.text === segment.text) { previous.end = Math.max(previous.end, segment.end); continue; }
      if (previous.start === segment.start && segment.text.startsWith(previous.text + " ")) {
        previous.text = segment.text; previous.end = Math.max(previous.end, segment.end); continue;
      }
      const before = previous.text.split(" ");
      const after = segment.text.split(" ");
      for (let n = Math.min(before.length, after.length); n > 0; n--) {
        if (before.slice(-n).join(" ") === after.slice(0, n).join(" ")) {
          segment.text = after.slice(n).join(" ");
          break;
        }
      }
      if (!segment.text) { previous.end = Math.max(previous.end, segment.end); continue; }
      if (segment.start > previous.start) previous.end = segment.start;
    }
    result.push(segment);
  }
  if (!result.length) throw new Error("No usable timed captions");
  return result;
}

async function limitedText(response) {
  if (!response.ok || !response.body) throw new Error(`Caption download failed (${response.status})`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 10 * 1024 * 1024) throw new Error("Caption file exceeded the size limit");
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export async function fetchYouTubeTranscript(url, { signal, metadata = readMetadata, fetchImpl = fetch } = {}) {
  const deadline = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(60000)]);
  const info = await metadata(url, deadline);
  deadline.throwIfAborted();
  const tracks = hebrewCaptionTracks(info);
  if (!tracks.length) return null;
  let lastError;
  // Native Hebrew creator captions first; automatic Hebrew is the fallback.
  for (const track of tracks) {
    for (const format of track.formats) {
      deadline.throwIfAborted();
      try {
        const response = await fetchImpl(format.url, {
          signal: AbortSignal.any([deadline, AbortSignal.timeout(15000)]),
          headers: { ...info.http_headers, ...format.http_headers },
        });
        const segments = parseCaptions(await limitedText(response), format.ext, { automatic: track.kind === "automatic" });
        const lastEnd = segments.reduce((end, s) => Math.max(end, s.end), 0);
        return {
          duration: Math.max(Number(info.duration) || 0, lastEnd), segments,
          source: { provider: "youtube", kind: track.kind, language: track.language, url, importedAt: Date.now() },
        };
      } catch (err) { lastError = err; }
    }
  }
  throw lastError || new Error("Could not retrieve Hebrew captions");
}

function timestamp(seconds) {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}

export function saveYouTubeTranscript(subtitlesDir, filename, transcript) {
  const stem = path.parse(path.basename(filename)).name;
  mkdirSync(subtitlesDir, { recursive: true });
  const json = path.join(subtitlesDir, `${stem}.json`);
  const vtt = path.join(subtitlesDir, `${stem}.vtt`);
  // Keep a user's existing transcript, including one generated while downloading.
  if (existsSync(json) || existsSync(vtt)) return false;
  const temporary = path.join(subtitlesDir, `.youtube-${randomUUID()}`);
  const cues = transcript.segments.map((s, i) => `${i + 1}\n${timestamp(s.start)} --> ${timestamp(s.end)}\n${s.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}\n`);
  let publishedJson = false;
  try {
    writeFileSync(`${temporary}-json`, JSON.stringify(transcript), { flag: "wx" });
    writeFileSync(`${temporary}-vtt`, "WEBVTT\n\n" + cues.join("\n"), { flag: "wx" });
    linkSync(`${temporary}-json`, json);
    publishedJson = true;
    // hasSubtitles uses the VTT as its completion marker: publish it last.
    linkSync(`${temporary}-vtt`, vtt);
    return true;
  } catch (err) {
    if (publishedJson) unlinkSync(json);
    if (err.code === "EEXIST") return false;
    throw err;
  } finally {
    for (const suffix of ["-json", "-vtt"]) {
      try { unlinkSync(temporary + suffix); } catch {}
    }
  }
}
