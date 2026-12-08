import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  copyFileSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const MEDIA_RE = /\.(mp4|mp3)$/i;
const SIDECAR_EXTS = [".vtt", ".json"];

// Every destructive route addresses a lesson by its media filename, so this is the
// single choke point that keeps a crafted id from reaching outside downloaded_videos/.
export function safeMediaName(id) {
  if (typeof id !== "string" || !id) return null;
  const base = path.basename(id);
  if (base !== id || base.startsWith(".") || !MEDIA_RE.test(base)) return null;
  return base;
}

export function sanitizeTitle(title) {
  return String(title || "")
    .replace(/[/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

const stemOf = (name) => name.slice(0, -4);

function move(from, to) {
  try {
    renameSync(from, to);
  } catch (err) {
    if (err.code !== "EXDEV") throw err; // trash on another volume — copy instead
    copyFileSync(from, to);
    rmSync(from);
  }
}

function uniquePath(dir, stem, ext) {
  let candidate = path.join(dir, `${stem}${ext}`);
  let n = 2;
  while (existsSync(candidate)) {
    candidate = path.join(dir, `${stem} (${n})${ext}`);
    n++;
  }
  return candidate;
}

// The .vtt/.json a lesson carries alongside it; they always share the media stem.
function sidecars(subtitlesDir, name) {
  return SIDECAR_EXTS.map((ext) => path.join(subtitlesDir, stemOf(name) + ext)).filter(existsSync);
}

export function deleteTranscript({ subtitlesDir, name }) {
  const files = sidecars(subtitlesDir, name);
  files.forEach((f) => rmSync(f));
  return { removed: files.length };
}

// Renames a lesson (and its subtitle sidecars) to an exact, pre-sanitized stem.
// " (2)" is appended only when the destination is genuinely taken — batch flows
// avoid even that by staging files on throwaway names first.
export function renameToStem({ videosDir, subtitlesDir, name, stem }) {
  const src = path.join(videosDir, name);
  if (!existsSync(src)) throw new Error("הקובץ לא נמצא");

  const ext = name.slice(-4);
  if (stem + ext === name) return { id: name };

  const dest = uniquePath(videosDir, stem, ext);
  const newStem = stemOf(path.basename(dest));
  for (const f of sidecars(subtitlesDir, name)) {
    move(f, path.join(subtitlesDir, newStem + path.extname(f)));
  }
  move(src, dest);
  return { id: path.basename(dest) };
}

export function renameVideo({ videosDir, subtitlesDir, name, title }) {
  const clean = sanitizeTitle(title);
  if (!clean) throw new Error("שם לא תקין");
  return renameToStem({ videosDir, subtitlesDir, name, stem: clean });
}

// ---------- Trash ----------
// Deleting a lesson throws away a download that can take many minutes to redo, so
// it moves to <root>/.trash/<uuid>/ with a manifest instead of being unlinked.

function entryDirOf(trashDir, entryId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(entryId || ""))) return null;
  const dir = path.join(trashDir, entryId);
  return existsSync(path.join(dir, "meta.json")) ? dir : null;
}

export function listTrash({ trashDir }) {
  if (!existsSync(trashDir)) return [];
  return readdirSync(trashDir)
    .map((entryId) => {
      const dir = entryDirOf(trashDir, entryId);
      if (!dir) return null;
      try {
        return { entryId, ...JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf-8")) };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}

export function trashVideo({ root, videosDir, subtitlesDir, trashDir, name, uid = null, title }) {
  const src = path.join(videosDir, name);
  if (!existsSync(src)) throw new Error("הקובץ לא נמצא");

  const entryId = randomUUID();
  const entryDir = path.join(trashDir, entryId);
  mkdirSync(entryDir, { recursive: true });

  const size = statSync(src).size;
  const files = [{ name, dir: path.relative(root, videosDir) }];
  for (const f of sidecars(subtitlesDir, name)) {
    const base = path.basename(f);
    files.push({ name: base, dir: path.relative(root, subtitlesDir) });
    move(f, path.join(entryDir, base));
  }
  move(src, path.join(entryDir, name));

  const meta = {
    title: String(title || "").trim() || stemOf(name).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim(),
    media: name,
    files,
    size,
    // Restoring can land the lesson under a different filename when the old one
    // was taken, so the name cannot carry its identity across the trash. The uid
    // rides along in the manifest and is what reattaches its progress.
    uid,
    deletedAt: Date.now(),
  };
  writeFileSync(path.join(entryDir, "meta.json"), JSON.stringify(meta, null, 2));
  return { entryId, ...meta };
}

export function restoreTrash({ root, trashDir, entryId }) {
  const entryDir = entryDirOf(trashDir, entryId);
  if (!entryDir) throw new Error("הפריט לא נמצא בסל");
  const meta = JSON.parse(readFileSync(path.join(entryDir, "meta.json"), "utf-8"));

  const mediaEntry = meta.files.find((f) => f.name === meta.media) || { dir: "downloaded_videos" };
  const mediaDir = path.join(root, mediaEntry.dir);
  mkdirSync(mediaDir, { recursive: true });

  // The old name may have been taken while the lesson sat in the trash; whatever
  // name the media lands on becomes the stem the sidecars are restored under.
  const destMedia = uniquePath(mediaDir, stemOf(meta.media), meta.media.slice(-4));
  move(path.join(entryDir, meta.media), destMedia);
  const newStem = stemOf(path.basename(destMedia));

  for (const f of meta.files) {
    if (f.name === meta.media) continue;
    const dir = path.join(root, f.dir);
    mkdirSync(dir, { recursive: true });
    move(path.join(entryDir, f.name), path.join(dir, newStem + path.extname(f.name)));
  }

  rmSync(entryDir, { recursive: true, force: true });
  return { id: path.basename(destMedia), uid: meta.uid || null };
}

export function purgeTrash({ trashDir, entryId }) {
  const entryDir = entryDirOf(trashDir, entryId);
  if (!entryDir) throw new Error("הפריט לא נמצא בסל");
  rmSync(entryDir, { recursive: true, force: true });
  return { ok: true };
}

export function emptyTrash({ trashDir }) {
  const entries = listTrash({ trashDir });
  entries.forEach((e) => rmSync(path.join(trashDir, e.entryId), { recursive: true, force: true }));
  return { removed: entries.length };
}
