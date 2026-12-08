// Hebrew mock data shaped like apps/web/src/api.ts. No server, no stores.

export interface Lesson {
  title: string;
  url: string;
  media: string | null;
  pct: number;
  done?: boolean;
  status?: string;
}

export interface Series {
  // A kind key resolved to a Lucide icon by SeriesCard — never an emoji.
  icon: "video" | "audio";
  title: string;
  count: string;
  pct: number;
  done?: boolean;
  lessons: Lesson[];
}

export const sections = [
  { title: "שיעורי שמע", icon: "audio" },
  { title: "שיעורי וידאו", icon: "video" },
  { title: "ספרים", icon: "book" },
  { title: "מאמרים", icon: "article" },
];

export const series: Series[] = [
  {
    icon: "video",
    title: "כוזרי",
    count: "1 מתוך 3 הושלמו · באמצע שיעור 2",
    pct: 62,
    lessons: [
      { title: "כוזרי — שיעור 1: פתיחה, שאלת המלך", url: "", media: "kuzari-01.mp4", pct: 100, done: true },
      { title: "כוזרי — שיעור 2: אלוקי אברהם יצחק ויעקב", url: "", media: "kuzari-02.mp4", pct: 47, status: "נותרו 31 דק׳" },
      { title: "כוזרי — שיעור 3: מעמד הר סיני", url: "", media: "kuzari-03.mp4", pct: 0 },
    ],
  },
  {
    icon: "video",
    title: "תניא",
    count: "2 מתוך 2 הושלמו",
    pct: 100,
    done: true,
    lessons: [
      { title: "תניא — פרק א", url: "", media: "tanya-01.mp4", pct: 100, done: true },
      { title: "תניא — פרק ב", url: "", media: "tanya-02.mp4", pct: 100, done: true },
    ],
  },
  {
    icon: "audio",
    title: "פרשת השבוע — בראשית",
    count: "0 מתוך 4 הושלמו · באמצע בראשית",
    pct: 18,
    lessons: [
      { title: "בראשית: מעשה בראשית והאדם", url: "https://manitou.org.il/l/1", media: "a1.mp3", pct: 72 },
      { title: "נח: דור המבול ודור הפלגה", url: "https://manitou.org.il/l/2", media: "a2.mp3", pct: 0 },
      { title: "לך לך: הבחירה באברהם", url: "https://manitou.org.il/l/3", media: null, pct: 0, status: "עצרתי ב-12:30" },
      { title: "וירא: עקידת יצחק", url: "https://manitou.org.il/l/4", media: "a4.mp3", pct: 0 },
    ],
  },
  {
    icon: "audio",
    title: "מסילת ישרים",
    count: "0 מתוך 2 הושלמו",
    pct: 0,
    lessons: [
      { title: "הקדמה: חובת האדם בעולמו", url: "https://manitou.org.il/l/5", media: "a5.mp3", pct: 0 },
      { title: "פרק א — כללות חובת האדם", url: "https://manitou.org.il/l/6", media: "a6.mp3", pct: 0 },
    ],
  },
];

export const today = [
  { title: "כוזרי — שיעור 2: אלוקי אברהם יצחק ויעקב", track: "כוזרי · 2 בשבוע", minutes: 31, pct: 47 },
  { title: "בראשית: מעשה בראשית והאדם", track: "פרשת השבוע", minutes: 12, pct: 72 },
  { title: "מסילת ישרים — הקדמה", track: "מוסר · יום ה׳", minutes: 40, pct: 0 },
];

export const stats = {
  streak: 7,
  bestStreak: 12,
  todayMinutes: 23,
  goalMinutes: 30,
  weekDone: 4,
  weekQuota: 6,
  weekMinutes: 142,
};

export const notes = [
  { at: "12:34", lesson: "כוזרי — שיעור 2", text: "ההבדל בין 'אלוקי אברהם' ל'אלוקי העולם': ידיעה מניסיון מול ידיעה מהיקש." },
  { at: "41:02", lesson: "כוזרי — שיעור 2", text: "לחזור: הקשר לדברי הרב מניטו על 'זהות עברית'." },
  { at: "03:15", lesson: "בראשית: מעשה בראשית", text: "'בראשית' — בשביל ראשית. לבדוק ברש\"י." },
];
