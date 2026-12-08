import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, Clock3, LocateFixed, MapPin, RotateCcw, Sun } from "lucide-react";
import { apiJson } from "../api";
import { MagenDavid } from "../ui/MagenDavid";
import { notifyError } from "../ui/notify";

interface SavedLocation {
  mode: "default" | "device";
  latitude: number;
  longitude: number;
  tzid: string;
}

interface ZmanValue {
  key: string;
  label: string;
  time: string | null;
  iso: string | null;
}

interface LocatedJewishDay {
  at: string;
  hebrewDate: string;
  gregorianDate: string;
  parsha: string | null;
  holidays: string[];
  holiday: string | null;
  afterSunset: boolean;
  elevationAdjusted: boolean;
  location: { latitude: number; longitude: number; tzid: string; israel: boolean };
  zmanim: ZmanValue[];
  source: { id: string; provider: string };
}

const STORAGE_KEY = "torah-calendar-location-v1";
const JERUSALEM: SavedLocation = {
  mode: "default",
  latitude: 31.778,
  longitude: 35.235,
  tzid: "Asia/Jerusalem",
};

const ZMAN_HINTS: Record<string, string> = {
  alot: "עלות השחר לפי 16.1° מתחת לאופק",
  sunrise: "הנץ החמה — זריחת השמש",
  shemaMga: "סוף זמן קריאת שמע לפי מגן אברהם, 72 דקות לפני הזריחה ועד 72 דקות אחרי השקיעה",
  shemaGra: "סוף זמן קריאת שמע לפי הגר״א, מהנץ עד השקיעה",
  tefillah: "סוף זמן תפילת שחרית לפי הגר״א",
  chatzot: "חצות היום ההלכתי",
  mincha: "הזמן המוקדם למנחה גדולה לפי הגר״א",
  sunset: "שקיעת החמה",
  tzeit: "צאת הכוכבים כשהשמש 8.5° מתחת לאופק",
};

function validLocation(value: unknown): value is SavedLocation {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SavedLocation>;
  return item.mode === "device" &&
    Number.isFinite(item.latitude) && Math.abs(item.latitude!) <= 90 &&
    Number.isFinite(item.longitude) && Math.abs(item.longitude!) <= 180 &&
    typeof item.tzid === "string" && !!item.tzid;
}

function initialLocation(): SavedLocation {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return validLocation(stored) ? stored : JERUSALEM;
  } catch {
    return JERUSALEM;
  }
}

function locationQuery(location: SavedLocation) {
  const params = new URLSearchParams({
    lat: String(location.latitude),
    lon: String(location.longitude),
    tzid: location.tzid,
  });
  return `/api/calendar/today?${params}`;
}

const shortZone = (tzid: string) => tzid.split("/").pop()?.replaceAll("_", " ") || tzid;

export function TodayKnowledgeCards({ scheduleRestDay = false }: { scheduleRestDay?: boolean }) {
  const [location, setLocation] = useState<SavedLocation>(initialLocation);
  const [day, setDay] = useState<LocatedJewishDay | null>(null);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let current = true;
    let request = 0;
    setLoading(true);
    const reload = () => {
      const version = ++request;
      void apiJson<LocatedJewishDay>(locationQuery(location))
      .then((value) => {
        if (current && version === request) setDay(value);
      })
      .catch((error) => {
        if (current && version === request) notifyError(error instanceof Error ? error.message : "לא הצלחנו לחשב את זמני היום");
      })
      .finally(() => {
        if (current && version === request) setLoading(false);
      });
    };
    reload();
    const refresh = () => { if (!document.hidden) reload(); };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [location]);

  const nextZman = useMemo(
    () => day?.zmanim.find((item) => item.iso && new Date(item.iso).getTime() > Date.now())?.key || null,
    [day]
  );

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      notifyError("הדפדפן הזה לא תומך בזיהוי מיקום");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // A tenth of a kilometre is much more precision than zmanim need, and
        // avoids persisting the browser's full GPS reading.
        const rounded = (n: number) => Math.round(n * 1000) / 1000;
        const next: SavedLocation = {
          mode: "device",
          latitude: rounded(position.coords.latitude),
          longitude: rounded(position.coords.longitude),
          tzid: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setLocation(next);
        setLocating(false);
      },
      (error) => {
        setLocating(false);
        notifyError(error.code === error.PERMISSION_DENIED
          ? "לא ניתנה הרשאה למיקום — ממשיכים לפי המיקום השמור"
          : "לא הצלחנו לקבל את המיקום מהמכשיר");
      },
      { enableHighAccuracy: false, maximumAge: 30 * 60 * 1000, timeout: 10000 }
    );
  };

  const resetLocation = () => {
    localStorage.removeItem(STORAGE_KEY);
    setLocation(JERUSALEM);
  };

  const locationName = location.mode === "default"
    ? "ירושלים · ברירת מחדל"
    : `המיקום שלי · ${shortZone(location.tzid)}`;

  return (
    <header className="mb-8 border-b border-(--separator) pb-5" aria-labelledby="today-knowledge-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <MagenDavid size={25} className="shrink-0 text-(--progress-fill)" />
            <h1 id="today-knowledge-title" className="font-display text-[30px] font-bold leading-tight">שלום</h1>
          </div>
          <p className="mt-1 text-[13px] text-(--muted)">
            {scheduleRestDay ? "שבת ומועד · סדר היום שלך במנוחה" : "סדר הלימוד שלך להיום"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {location.mode === "device" && (
            <button
              type="button"
              onClick={resetLocation}
              title="חזור לברירת המחדל: ירושלים"
              aria-label="חזור לזמני ירושלים"
              className="grid size-8 place-items-center rounded-lg border border-(--border) text-(--muted) hover:text-(--link)"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            disabled={locating}
            onClick={useMyLocation}
            className="inline-flex items-center gap-2 rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-[12.5px] text-(--muted) transition-colors hover:border-(--progress-fill) hover:text-(--progress-fill) disabled:opacity-50"
          >
            <LocateFixed size={14} aria-hidden="true" />
            {locating ? "מאתר…" : location.mode === "device" ? "עדכן מיקום" : "השתמש במיקום שלי"}
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 overflow-hidden rounded-(--radius) border border-(--border) bg-(--surface) lg:grid-cols-[minmax(225px,0.72fr)_minmax(0,2.4fr)]">
        <section className="relative border-b border-(--separator) bg-(--surface-secondary)/35 p-4 lg:border-b-0 lg:border-e" aria-label="התאריך העברי הנוכחי">
          <CalendarDays size={18} strokeWidth={1.5} className="absolute end-4 top-4 text-(--progress-fill)" aria-hidden="true" />
          <div className="pe-8">
            {loading && !day ? (
              <p className="text-[13px] text-(--muted)">מחשב את היום…</p>
            ) : day ? (
              <>
                <p className="text-[11px] font-medium text-(--muted)">היום בלוח העברי</p>
                <p className="mt-1 font-display text-[25px] font-bold leading-tight">{day.hebrewDate}</p>
                <p className="mt-1 text-[11.5px] text-(--muted)">{day.gregorianDate}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {day.parsha && <span className="rounded-md bg-(--surface) px-2 py-1 text-[11.5px]">{day.parsha}</span>}
                  {day.holiday && <span className="rounded-md bg-(--progress-fill)/15 px-2 py-1 text-[12px] text-(--foreground)">{day.holiday}</span>}
                </div>
                {day.afterSunset && (
                  <p className="mt-3 flex items-center gap-1.5 text-[11px] text-(--done)">
                    <Check size={13} aria-hidden="true" /> היום העברי כבר התחלף בשקיעה
                  </p>
                )}
              </>
            ) : (
              <p className="text-[13px] text-(--danger)">לא ניתן להציג כרגע את התאריך העברי.</p>
            )}
          </div>
        </section>

        <section className="p-4" aria-label="זמני היום">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-[16px] font-semibold">
                <Clock3 size={17} className="text-(--progress-fill)" aria-hidden="true" /> זמני היום
              </h2>
              <p className="mt-0.5 flex items-center gap-1 text-[11.5px] text-(--muted)" title={day ? `${day.location.latitude}, ${day.location.longitude}` : undefined}>
                <MapPin size={11} aria-hidden="true" /> {locationName}
              </p>
            </div>
          </div>

          {loading && !day ? (
            <p className="text-[13px] text-(--muted)">מחשב זמנים לפי המיקום…</p>
          ) : day ? (
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 xl:grid-cols-9">
              {day.zmanim.map((zman) => (
                <div
                  key={zman.key}
                  title={ZMAN_HINTS[zman.key] || zman.label}
                  className={
                    "min-w-0 rounded-lg px-2 py-2 text-center " +
                    (zman.key === nextZman
                      ? "bg-(--progress-fill)/12 ring-1 ring-(--progress-fill)"
                      : "bg-(--surface-secondary)/55")
                  }
                >
                  <div className="flex min-w-0 items-center justify-center gap-1 text-[10.5px] text-(--muted)">
                    <span className="truncate">{zman.label}</span>
                    {zman.key === nextZman && <Sun size={10} className="shrink-0 text-(--progress-fill)" aria-label="הזמן הבא" />}
                  </div>
                  <div className="mt-0.5 font-display text-[17px] font-semibold tabular-nums">{zman.time || "—"}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-(--danger)">לא ניתן לחשב כרגע את זמני היום.</p>
          )}
          <p className="mt-2 text-[10px] leading-relaxed text-(--muted)">
            Hebcal לפי מיקום, ללא גובה · עלות 16.1° · צאת 8.5° · למעשה לפי המנהג והלוח המקומי.
            {location.mode === "device" && " המיקום המעוגל נשמר רק בדפדפן הזה."}
          </p>
        </section>
      </div>
    </header>
  );
}
