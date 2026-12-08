// הגדרות — every maintenance operation of the library in one place. A faithful
// port of the vanilla renderManage: stats, files on disk, personal data (with
// the legacy-browser-backup row), and the recycle bin.

import { useState } from "react";
import { apiJson, refreshLibrary, type TrashEntry } from "../api";
import { useLibrary } from "../useLibrary";
import { formatBytes, formatDate } from "../lib/format";
import {
  progress,
  marks,
  visited,
  clearAllProgress,
  clearAllMediaProgress,
  clearAllMarks,
  clearAllVisited,
  hasLegacyBackup,
  dropLegacyBackup,
  refreshProgress,
  flushNow,
  isOnline,
} from "../lib/progressStore";
import { confirmModal } from "../ui/dialogs";
import { attempt, notify } from "../ui/notify";
import { ViewHeader, EmptyState } from "../ui/rows";
import { IconButton, type RowAction } from "../ui/icons";
import { TranscriptionSettings } from "../settings/TranscriptionSettings";
import { closePlayerIfCurrent } from '../player/playerStore';

function SectionLabel({ children }: { children: string }) {
  return <h2 className="mt-7 mb-1 text-[15px] font-bold">{children}</h2>;
}

function SectionNote({ children }: { children: string }) {
  return <p className="mt-0 mb-3 max-w-2xl text-[13px] leading-relaxed text-(--muted)">{children}</p>;
}

function MaintenanceRow({
  title,
  note,
  meta,
  action,
  disabled,
}: {
  title: string;
  note: string;
  meta: string;
  action: RowAction;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-(--surface-secondary)">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{title}</div>
        <div className="text-[12.5px] text-(--muted)">{note}</div>
      </div>
      <span className="shrink-0 text-[12.5px] text-(--muted)">{meta}</span>
      <IconButton action={{ ...action, disabled, disabledTitle: `${action.label} — אין מה לנקות` }} />
    </div>
  );
}

interface PersonalEntry {
  label: string;
  note: string;
  count: number;
  clear: () => Promise<void>;
}

function personalData(): PersonalEntry[] {
  return [
    {
      label: "התקדמות בשיעורים מקומיים",
      note: "מקום העצירה וסימוני ההשלמה בשיעורים שהורדו לספרייה",
      count: Object.keys(progress).length,
      clear: clearAllProgress,
    },
    {
      label: "סימוני דקה",
      note: "הדקה שבה עצרת בשיעורים שנלמדים באתר מכון מניטו",
      count: Object.keys(marks).length,
      clear: clearAllMarks,
    },
    {
      label: "השלמות בארכיון",
      note: "אילו שיעורים בארכיון סומנו כהושלמו; סימוני הדקה נשמרים",
      count: Object.keys(visited).length,
      clear: clearAllVisited,
    },
  ];
}

export function ManageView() {
  const library = useLibrary();
  const [, bump] = useState(0);
  const rerender = () => bump((n) => n + 1);

  const done = library.videos.filter((v) => progress[v.id]?.done).length;
  const started = library.videos.filter((v) => {
    const p = progress[v.id];
    return p && !p.done && (p.time ?? 0) > 5;
  }).length;
  const bytes = library.videos.reduce((n, v) => n + (v.size || 0), 0);
  const catalogUrls = new Set(
    library.catalog.flatMap((s) => s.series.flatMap((sr) => sr.lessons.map((l) => l.url)))
  );
  const markedCount = Object.keys(marks).filter((url) => catalogUrls.has(url)).length;

  const clearLocalVideos = async () => {
    if (!library.videos.length) return notify("אין קבצים מקומיים לפינוי");
    const ok = await confirmModal({
      title: "פינוי הקבצים המקומיים",
      body: (
        <>
          <p>
            {library.videos.length} שיעורים מקומיים ({"\u2066"}{formatBytes(bytes)}{"\u2069"}) יועברו לסל המיחזור.
          </p>
          <ul className="list-disc ps-5">
            <li>
              <strong>ההתקדמות והסטטיסטיקות יישמרו</strong> — הן נשמרות במסד הנתונים ולא בקבצים, ויחזרו מאליהן
              בשחזור מסל המיחזור.
            </li>
            <li>אפשר לשחזר מסל המיחזור; רק ריקון הסל מפנה בפועל את השטח בדיסק.</li>
          </ul>
        </>
      ),
      confirmLabel: "פנה קבצים",
      danger: true,
    });
    if (!ok) return;
    await attempt(async () => {
      for (const v of library.videos) closePlayerIfCurrent(v.id);
      await flushNow();
      if (!isOnline()) throw new Error('יש התקדמות שעדיין לא נשמרה. נסה שוב אחרי חידוש החיבור.');
      const res = await apiJson<{ trashed: number; bytes: number }>("/api/videos/clear", { method: "POST" });
      await refreshProgress();
      await refreshLibrary();
      notify(`${res.trashed} שיעורים הועברו לסל המיחזור · ${formatBytes(res.bytes)}`);
    });
  };

  const clearOnePersonal = async (entry: PersonalEntry) => {
    if (!entry.count) return notify(`אין ${entry.label} לניקוי`);
    const ok = await confirmModal({
      title: `ניקוי ${entry.label}`,
      body: (
        <>
          <p>
            {entry.count} {entry.label} יימחקו — {entry.note}.
          </p>
          <p>קבצי הווידאו והתמלולים לא ייפגעו.</p>
        </>
      ),
      confirmLabel: "נקה",
      danger: true,
    });
    if (!ok) return;
    await attempt(async () => {
      await entry.clear();
      rerender();
    }, `${entry.label} נוקו`);
  };

  const clearAllPersonal = async () => {
    const entries = personalData();
    const total = entries.reduce((n, e) => n + e.count, 0);
    if (!total) return notify("אין התקדמות שיעורים לאיפוס");
    const ok = await confirmModal({
      title: "איפוס התקדמות השיעורים",
      body: (
        <>
          <p>מקומות העצירה וסימוני ההשלמה של השיעורים המקומיים ושל הארכיון יימחקו:</p>
          <ul className="list-disc ps-5">
            {entries
              .filter((e) => e.count)
              .map((e) => (
                <li key={e.label}>
                  {e.label} ({e.count}) — {e.note}
                </li>
              ))}
          </ul>
          <p>
            ההערות, מפת הידע, מסלולי הספרים, המפגשים החופשיים וזמן הנגן המתועד יישמרו. המסלולים המקושרים לשיעורים יחושבו מחדש. הקבצים יישמרו. לא ניתן לבטל את האיפוס.
          </p>
        </>
      ),
      confirmLabel: "אפס התקדמות שיעורים",
      danger: true,
    });
    if (!ok) return;
    await attempt(async () => {
      await clearAllMediaProgress();
      rerender();
    }, "התקדמות השיעורים אופסה");
  };

  const emptyTrash = async () => {
    const ok = await confirmModal({
      title: "ריקון סל המיחזור",
      body: (
        <p>
          {library.trash.length} פריטים יימחקו מהדיסק לצמיתות. <strong>לא ניתן לשחזר.</strong>
        </p>
      ),
      confirmLabel: "רוקן את הסל",
      danger: true,
    });
    if (!ok) return;
    await attempt(async () => {
      await apiJson("/api/trash", { method: "DELETE" });
      await refreshLibrary();
    }, "הסל רוקן");
  };

  const restoreEntry = (entry: TrashEntry) =>
    attempt(async () => {
      await apiJson(`/api/trash/${encodeURIComponent(entry.entryId)}/restore`, { method: "POST" });
      // The lesson can come back under a different filename when its old one
      // was taken, so its progress is re-read rather than assumed.
      await refreshProgress();
      await refreshLibrary();
    }, "השיעור שוחזר לספרייה");

  const deleteEntry = async (entry: TrashEntry) => {
    const name = entry.title || entry.media || "פריט";
    const ok = await confirmModal({
      title: "מחיקה לצמיתות",
      body: (
        <p>
          ״{name}״ יימחק מהדיסק. <strong>לא ניתן לשחזר.</strong>
        </p>
      ),
      confirmLabel: "מחק לצמיתות",
      danger: true,
    });
    if (!ok) return;
    await attempt(async () => {
      await apiJson(`/api/trash/${encodeURIComponent(entry.entryId)}`, { method: "DELETE" });
      await refreshLibrary();
    }, "הפריט נמחק לצמיתות");
  };

  const stats: [string, string][] = [
    ["שיעורים בספרייה", String(library.videos.length)],
    ["הושלמו", String(done)],
    ["בלימוד", String(started)],
    ["נפח בדיסק", formatBytes(bytes)],
    ["סימוני דקה באתר", String(markedCount)],
  ];

  return (
    <div className="p-8">
      <ViewHeader title="הגדרות" sub="כל פעולות התחזוקה של הספרייה, במקום אחד" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-(--radius) border border-(--border) bg-(--surface) p-4 text-center">
            {/* dir=ltr keeps mixed values like "2.7 GB" from flipping under RTL */}
            <div className="text-xl font-bold" dir="ltr">{value}</div>
            <div className="mt-0.5 text-[12.5px] text-(--muted)">{label}</div>
          </div>
        ))}
      </div>

      <SectionLabel>תמלול</SectionLabel>
      <SectionNote>
        המודל שבו נוצרים התמלולים של השיעורים. האפליקציה בודקת את המחשב ובוחרת את המודל שמתאים לו.
      </SectionNote>
      <TranscriptionSettings />

      <SectionLabel>קבצים בדיסק</SectionLabel>
      <SectionNote>
        השיעורים שהורדת יושבים בתיקייה downloaded_videos. פינוי מעביר אותם לסל המיחזור — רק ריקון הסל מפנה
        בפועל את השטח.
      </SectionNote>
      <MaintenanceRow
        title="שיעורים מקומיים"
        note="כל קובצי הווידאו והאודיו שהורדו למחשב"
        meta={library.videos.length ? `${library.videos.length} שיעורים · \u2066${formatBytes(bytes)}\u2069` : "אין קבצים"}
        action={{ label: "פנה את כל הקבצים", icon: "trash", danger: true, run: clearLocalVideos }}
        disabled={!library.videos.length}
      />

      <SectionLabel>התקדמות השיעורים</SectionLabel>
      <SectionNote>
        נשמרים ב-data/torah.db שבתיקיית הפרויקט — לא בדפדפן, כך שהם שורדים מעבר לדפדפן אחר ושינוי שם או מחיקה
        לסל. מחיקתם לא נוגעת בווידאו, בתמלולים או בסל המיחזור.
      </SectionNote>
      <div>
        {personalData().map((entry) => (
          <MaintenanceRow
            key={entry.label}
            title={entry.label}
            note={entry.note}
            meta={entry.count ? `${entry.count} פריטים` : "ריק"}
            action={{ label: `נקה ${entry.label}`, icon: "trash", danger: true, run: () => clearOnePersonal(entry) }}
            disabled={!entry.count}
          />
        ))}
        {hasLegacyBackup() && (
          <MaintenanceRow
            title="גיבוי ישן בדפדפן"
            note="ההתקדמות כפי שהייתה לפני המעבר למסד הנתונים — נשמרה כרשת ביטחון"
            meta="אפשר למחוק"
            action={{
              label: "מחק את הגיבוי",
              icon: "trash",
              danger: true,
              run: async () => {
                const ok = await confirmModal({
                  title: "מחיקת הגיבוי הישן",
                  body: (
                    <>
                      <p>ההתקדמות כבר נמצאת במסד הנתונים, וזהו העותק הישן שנשאר בדפדפן.</p>
                      <p>מחיקתו לא משנה דבר במה שרואים באפליקציה.</p>
                    </>
                  ),
                  confirmLabel: "מחק",
                  danger: true,
                });
                if (!ok) return;
                dropLegacyBackup();
                notify("הגיבוי הישן נמחק");
                rerender();
              },
            }}
          />
        )}
      </div>
      <button
        type="button"
        onClick={clearAllPersonal}
        className="mt-2 rounded-lg border border-(--danger) px-3 py-1.5 text-[13px] text-(--danger) transition-colors hover:bg-(--danger) hover:text-(--danger-foreground)"
      >
        אפס את התקדמות השיעורים
      </button>

      <SectionLabel>{`סל המיחזור · ${library.trash.length} פריטים`}</SectionLabel>
      <SectionNote>
        כל מחיקה בספרייה נוחתת כאן קודם. שחזור מחזיר את השיעור למקומו; מחיקה מכאן היא סופית.
      </SectionNote>
      {!library.trash.length ? (
        <EmptyState>הסל ריק. שיעורים שתמחק יישמרו כאן עד שתרוקן אותם.</EmptyState>
      ) : (
        <>
          <button
            type="button"
            onClick={emptyTrash}
            className="mb-3 rounded-lg border border-(--danger) px-3 py-1.5 text-[13px] text-(--danger) transition-colors hover:bg-(--danger) hover:text-(--danger-foreground)"
          >
            רוקן את הסל
          </button>
          <div>
            {library.trash.map((entry) => (
              <div key={entry.entryId} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-(--surface-secondary)">
                <div className="min-w-0 flex-1 truncate text-[14px]">{entry.title || entry.media || "פריט"}</div>
                <span className="shrink-0 text-[12.5px] text-(--muted)">
                  {"\u2066"}{formatBytes(entry.size || 0)}{"\u2069"} · נמחק {formatDate(entry.deletedAt)}
                </span>
                <IconButton action={{ label: "שחזר לספרייה", icon: "restore", run: () => restoreEntry(entry) }} />
                <IconButton
                  action={{ label: "מחק לצמיתות", icon: "trash", danger: true, run: () => deleteEntry(entry) }}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
