import "@hebcal/learning";
import { DailyLearning, HDate, Location, Zmanim, getSedra, getHolidaysOnDate, ParshaEvent, flags } from "@hebcal/core";
import { getSetting } from "./db.js";

// SINGLE SOURCE OF TRUTH FOR THE JEWISH CALENDAR.
//
// Only this module may import Hebcal. Everything else — schedule, tracks, study
// streaks, text plans, daily-learning cards and .ics export — consumes this
// gateway. @hebcal/core supplies dates/holidays/parasha; @hebcal/learning is the
// official companion package that registers Daf Yomi and the other canonical
// learning cycles in core's DailyLearning registry.

export const CALENDAR_SOURCE = Object.freeze({
  id: "hebcal",
  provider: "Hebcal",
  calendarPackage: "@hebcal/core",
  learningPackage: "@hebcal/learning",
});

export const DEFAULT_LOCATION = Object.freeze({
  latitude: 31.778,
  longitude: 35.235,
  tzid: "Asia/Jerusalem",
  name: "ירושלים",
});

const israel = () => getSetting("calendar.israel", "1") !== "0";

export const toKey = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  // Local, not UTC: a lesson at 21:00 belongs to that evening's civil day, and
  // toISOString would push it into tomorrow for anyone east of Greenwich.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const fromKey = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (key, n) => {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
};

export const todayKey = () => toKey(new Date());

// hebcal renders names with nikud and stamps the Hebrew year onto some holidays
// ("ראש השנה 5787"). The rest of the app writes plain Hebrew, and a vowelled string
// would never match a lesson title when looking for something seasonal to suggest.
// U+05BE (maqaf) sits inside the same Unicode block but is punctuation, not a
// vowel — it is what joins a double parsha, so stripping it turns
// "נצבים־וילך" into "נצביםוילך".
const plain = (text) =>
  String(text || "")
    .replace(/[֑-ֽֿ-ׇ]/g, "")
    .replace(/\s+\d{4}$/, "")
    .replace(/\s+/g, " ")
    .trim();

// One entry per date, built once and reused. A month view asks for 42 days and a
// deadline calculation can walk a year, so recomputing the sedra each time is the
// difference between instant and noticeable.
const cache = new Map();

export function dayInfo(key) {
  const hit = cache.get(key);
  if (hit) return hit;

  const date = fromKey(key);
  const il = israel();
  const hdate = new HDate(date);

  const events = getHolidaysOnDate(hdate, il) || [];
  const holidays = events.map((ev) => plain(ev.render("he")));
  const sedra = getSedra(hdate.getFullYear(), il).lookup(hdate);
  // On a chag the sedra lookup has no parsha of its own — the day's reading is the
  // festival's — so the holiday name is the honest label.
  const parsha = sedra.chag ? null : plain(new ParshaEvent(sedra).render("he"));

  // A rest day for scheduling purposes is a whole civil day, so this is a calendar
  // question rather than a question about a moment. hebcal's isAssurBemlacha
  // answers the latter — it needs a Location and sunset times — which is a
  // different thing and would make the answer depend on the clock.
  //
  // The CHAG flag is exactly the right line: Rosh Hashana and Sukkot I carry it,
  // Chol HaMoed and Chanukah do not. Learning on Chol HaMoed is normal.
  const isChag = events.some((ev) => ev.getFlags() & flags.CHAG);

  const info = {
    date: key,
    hebrew: plain(hdate.renderGematriya(true)),
    weekday: date.getDay(),
    parsha,
    holidays,
    holiday: holidays[0] || null,
    isChag,
    isRestDay: date.getDay() === 6 || isChag,
  };
  cache.set(key, info);
  return info;
}

export function range(fromKeyStr, toKeyStr) {
  const out = [];
  for (let key = fromKeyStr; key <= toKeyStr; key = addDays(key, 1)) out.push(dayInfo(key));
  return out;
}

// Rest days are skipped when assigning lessons, so they must also be invisible to
// the streak — otherwise every Shabbat would break it.
export const isStudyDay = (key) => !dayInfo(key).isRestDay;

// The canonical Daf Yomi cycle is supplied by @hebcal/learning. Keeping it next
// to the rest of the Hebrew calendar prevents the home card from drifting from
// the date used by the schedule. It also gives us the authoritative Sefaria URL.
const DAILY_LEARNING_TITLES = Object.freeze({
  dafYomi: "דף יומי",
  mishnaYomi: "משנה יומית",
  perekYomi: "פרק יומי",
  nachYomi: "נ״ך יומי",
  yerushalmi: "ירושלמי יומי",
  rambam1: "רמב״ם יומי",
  rambam3: "רמב״ם — שלושה פרקים",
  "929": "תנ״ך 929",
});

// One adapter for every canonical daily-learning calendar. Adding Mishna Yomi,
// Nach Yomi or Rambam to the UI must call this function; no feature is allowed
// to calculate a cycle or import the provider independently.
export function dailyLearning(program, date = todayKey()) {
  const event = DailyLearning.lookup(program, new HDate(fromKey(date)), israel());
  if (!event) return null;
  const rendered = plain(event.render("he-x-NoNikud"));
  return {
    program,
    date,
    title: DAILY_LEARNING_TITLES[program] || program,
    assignment: rendered.replace(/^[^:]+:\s*/, ""),
    url: event.url() || null,
    source: CALENDAR_SOURCE.id,
  };
}

export const dafYomi = (date = todayKey()) => dailyLearning("dafYomi", date);

const validTimeZone = (value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
};

const coordinate = (value, fallback, min, max, label) => {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) throw new Error(`${label} אינו תקין`);
  return number;
};

const zmanValue = (key, label, date, formatter) => {
  const valid = date instanceof Date && Number.isFinite(date.getTime());
  return {
    key,
    label,
    time: valid ? formatter.format(date) : null,
    iso: valid ? date.toISOString() : null,
  };
};

// Location-aware knowledge for the Home screen. The Hebrew date is sunset-aware
// at the requested coordinates, and every displayed time comes from the same
// Zmanim instance. Elevation is deliberately off because browser geolocation
// does not reliably provide it; degree-based zmanim are unaffected either way.
export function locatedJewishDay({ latitude, longitude, tzid, at = new Date() } = {}) {
  const lat = coordinate(latitude, DEFAULT_LOCATION.latitude, -90, 90, "קו הרוחב");
  const lon = coordinate(longitude, DEFAULT_LOCATION.longitude, -180, 180, "קו האורך");
  const timezone = validTimeZone(tzid) ? tzid : DEFAULT_LOCATION.tzid;
  const instant = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(instant.getTime())) throw new Error("התאריך אינו תקין");

  // A device in Israel reports Asia/Jerusalem. Everywhere else follows the
  // diaspora calendar; this affects holiday/parasha labels, not solar maths.
  const il = timezone === "Asia/Jerusalem";
  const location = new Location(lat, lon, il, timezone, null, il ? "IL" : undefined);
  const zmanim = new Zmanim(location, instant, false);
  const hdate = Zmanim.makeSunsetAwareHDate(location, instant, false);
  const events = getHolidaysOnDate(hdate, il) || [];
  const holidays = events.map((event) => plain(event.render("he")));
  const sedra = getSedra(hdate.getFullYear(), il).lookup(hdate);
  const parsha = sedra.chag ? null : plain(new ParshaEvent(sedra).render("he"));
  const formatter = new Intl.DateTimeFormat("he-IL", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const gregorianFormatter = new Intl.DateTimeFormat("he-IL", {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const sunset = zmanim.sunset();

  return {
    source: CALENDAR_SOURCE,
    at: instant.toISOString(),
    location: { latitude: lat, longitude: lon, tzid: timezone, israel: il },
    hebrewDate: plain(hdate.renderGematriya(true)),
    gregorianDate: gregorianFormatter.format(instant),
    parsha,
    holidays,
    holiday: holidays[0] || null,
    afterSunset: Number.isFinite(sunset.getTime()) && instant.getTime() >= sunset.getTime(),
    elevationAdjusted: false,
    zmanim: [
      zmanValue("alot", "עלות השחר", zmanim.alotHaShachar(), formatter),
      zmanValue("sunrise", "הנץ החמה", zmanim.sunrise(), formatter),
      zmanValue("shemaMga", "סוף ק״ש מג״א", zmanim.sofZmanShmaMGA(), formatter),
      zmanValue("shemaGra", "סוף ק״ש גר״א", zmanim.sofZmanShma(), formatter),
      zmanValue("tefillah", "סוף זמן תפילה", zmanim.sofZmanTfilla(), formatter),
      zmanValue("chatzot", "חצות היום", zmanim.chatzot(), formatter),
      zmanValue("mincha", "מנחה גדולה", zmanim.minchaGedola(), formatter),
      zmanValue("sunset", "שקיעה", sunset, formatter),
      zmanValue("tzeit", "צאת הכוכבים", zmanim.tzeit(), formatter),
    ],
  };
}

export function nextStudyDay(key) {
  let next = addDays(key, 1);
  for (let i = 0; i < 30 && !isStudyDay(next); i++) next = addDays(next, 1);
  return next;
}

export function countStudyDays(fromKeyStr, toKeyStr) {
  let n = 0;
  for (let key = fromKeyStr; key <= toKeyStr; key = addDays(key, 1)) if (isStudyDay(key)) n++;
  return n;
}

// Seasonal relevance, matched against lesson and series titles. Deliberately
// shallow — it is a "this is the season for it" nudge, not a recommender.
const SEASONS = [
  { name: "אלול", month: 6, from: 1, to: 29, words: ["אלול", "תשובה", "סליחות", "ראש השנה", "אנכי"] },
  { name: "ימים נוראים", month: 7, from: 1, to: 10, words: ["ראש השנה", "יום כיפור", "כיפור", "תשובה", "דין"] },
  { name: "סוכות", month: 7, from: 15, to: 21, words: ["סוכות", "סוכה", "אושפיזין", "ארבעת המינים", "לולב"] },
  { name: "חנוכה", month: 9, from: 25, to: 30, words: ["חנוכה", "יוון", "נס", "מכבים"] },
  { name: "פסח", month: 1, from: 1, to: 21, words: ["פסח", "הגדה", "יציאת מצרים", "חירות", "מצה"] },
  { name: "שבועות", month: 3, from: 1, to: 6, words: ["שבועות", "מתן תורה", "רות", "תורה"] },
  { name: "בין המצרים", month: 5, from: 1, to: 9, words: ["תשעה באב", "חורבן", "אבלות", "בית המקדש"] },
];

// Hebrew month numbers differ in a leap year, so the month is resolved by name.
const MONTH_NAMES = { 1: "Nisan", 3: "Sivan", 5: "Av", 6: "Elul", 7: "Tishrei", 9: "Kislev" };

export function seasonFor(key) {
  const hdate = new HDate(fromKey(key));
  const monthName = hdate.getMonthName();
  const day = hdate.getDate();

  for (const season of SEASONS) {
    if (MONTH_NAMES[season.month] !== monthName) continue;
    if (day < season.from || day > season.to) continue;
    return { name: season.name, words: season.words };
  }
  return null;
}

// The parsha is its own always-on "season": there is one every week, and a lesson
// named after it is the single most obviously timely thing in the library.
export function timelyWords(key) {
  const info = dayInfo(key);
  const season = seasonFor(key);
  const words = season ? [...season.words] : [];
  let label = season?.name || null;

  // Look ahead to the coming Shabbat, so the parsha is useful all week rather
  // than only on Saturday.
  for (let i = 0; i < 7; i++) {
    const ahead = dayInfo(addDays(key, i));
    if (ahead.parsha) {
      const name = ahead.parsha.replace(/^פרשת\s+/, "").trim();
      if (name) {
        words.push(name);
        if (!label) label = ahead.parsha;
      }
      break;
    }
  }
  void info;
  return { label, words };
}

export function clearCache() {
  cache.clear();
}
