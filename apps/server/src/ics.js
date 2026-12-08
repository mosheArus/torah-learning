import { rangePlan } from "./schedule.js";
import { addDays } from "./hebcal.js";

// Hand-written rather than pulled from a library: the needed surface is one VEVENT
// shape, and the only genuinely tricky part — folding — is tricky in a way the
// generic libraries still get wrong for Hebrew.

const escape = (text) =>
  String(text || "")
    .replace(/\\/g, "\\\\") // backslash first, or it would escape the escapes
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

// RFC 5545 folds at 75 **octets**, not characters. A Hebrew letter is two bytes in
// UTF-8, so a 40-character Hebrew SUMMARY is already over the limit — and a fold
// placed mid-sequence produces a file Google Calendar rejects outright. So the
// measurement is in bytes and the split can only happen on a character boundary.
function fold(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const out = [];
  let current = "";
  let bytes = 0;
  // Iterating the string yields whole code points, so a character is never split.
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines start with a space, which costs one of the 75 octets.
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      out.push(current);
      current = char;
      bytes = size;
    } else {
      current += char;
      bytes += size;
    }
  }
  if (current) out.push(current);
  return out[0] + out.slice(1).map((part) => `\r\n ${part}`).join("");
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateValue = (key) => key.replace(/-/g, "");

export function buildIcs({ from, to, origin = "http://127.0.0.1:8765" }) {
  const days = rangePlan(from, to);
  const dtstamp = stamp(new Date());

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//torah-learning//לוז לימוד//HE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:לוז לימוד",
    "X-WR-TIMEZONE:Asia/Jerusalem",
  ];

  let count = 0;
  for (const day of days) {
    for (const item of day.items) {
      if (item.done) continue;
      count++;
      const description = [
        item.trackTitle ? `מסלול: ${item.trackTitle}` : null,
        `תאריך עברי: ${day.hebrew}`,
        day.parsha ? `${day.parsha}` : null,
        day.holiday ? `${day.holiday}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      lines.push(
        "BEGIN:VEVENT",
        // Stable per lesson per day, so re-importing updates the event instead of
        // creating a second copy of it.
        `UID:${day.date}-${item.uid.replace(/[^a-zA-Z0-9]/g, "")}@torah-learning.local`,
        `DTSTAMP:${dtstamp}`,
        // An all-day event: a לוז entry means "learn this today", not "at 14:00".
        `DTSTART;VALUE=DATE:${dateValue(day.date)}`,
        `DTEND;VALUE=DATE:${dateValue(addDays(day.date, 1))}`, // exclusive end
        fold(`SUMMARY:${escape(`לימוד · ${item.title}`)}`),
        fold(`DESCRIPTION:${escape(description)}`),
        fold(`URL:${origin}/`),
        "CATEGORIES:לימוד תורה",
        "TRANSP:TRANSPARENT",
        "END:VEVENT"
      );
    }
  }

  lines.push("END:VCALENDAR");
  // CRLF throughout, per the spec — some calendar apps simply refuse LF.
  return { body: lines.join("\r\n") + "\r\n", count };
}
