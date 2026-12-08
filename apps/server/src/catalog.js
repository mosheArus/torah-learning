import { readFileSync, existsSync } from "node:fs";

const SECTION_ICONS = {
  "שיעורי אודיו": "audio",
  "ביוגרפיה": "video",
  "ספרים": "book",
  "פרשיות השבוע": "scroll",
  "מאמרים": "article",
};

function guessSectionIcon(title) {
  for (const [key, icon] of Object.entries(SECTION_ICONS)) {
    if (title.includes(key)) return icon;
  }
  return "collection";
}

function cleanHeading(raw) {
  let text = raw.replace(/^[^\wא-ת]+/u, "").trim();
  text = text.replace(/\s*\(\d+\)\s*$/, "").trim();
  return text;
}

// "- <title>: <page-url>" with an optional direct media file:
// "- <title>: <page-url> | media: <mp3/mp4-url>" — a lesson that carries media
// plays inside our own player instead of opening the Manitou site.
const LINE_RE = /^-\s*(.+?):\s*(https?:\/\/\S+?)(?:\s*\|\s*media:\s*(\S+))?\s*$/;

export function parseCatalog(catalogPath) {
  if (!existsSync(catalogPath)) return [];

  const sections = [];
  let currentSection = null;
  let currentSeries = null;

  const lines = readFileSync(catalogPath, "utf-8").split("\n");
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (line.startsWith("## ")) {
      currentSection = { title: cleanHeading(line.slice(3)), icon: guessSectionIcon(line.slice(3)), series: [] };
      sections.push(currentSection);
      currentSeries = null;
    } else if (line.startsWith("### ")) {
      if (!currentSection) continue;
      currentSeries = { title: cleanHeading(line.slice(4)), lessons: [] };
      currentSection.series.push(currentSeries);
    } else {
      const m = LINE_RE.exec(line);
      if (m && currentSection) {
        if (!currentSeries) {
          currentSeries = { title: currentSection.title, lessons: [] };
          currentSection.series.push(currentSeries);
        }
        currentSeries.lessons.push({ title: m[1].trim(), url: m[2].trim(), media: m[3] ? m[3].trim() : null });
      }
    }
  }

  return sections.filter((s) => s.series.length);
}
