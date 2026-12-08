import { useCallback, useEffect, useRef, useState } from "react";
import { useContentRefresh } from '../lib/contentEvents';
import { RotateCcw, ArrowLeft } from "lucide-react";
import { apiJson, getLibrary, postJson, type Note } from "../api";
import { playVideo, playCatalogLesson, usePlaying } from "../player/playerStore";
import { notifyError } from "../ui/notify";
import { formatMark } from "../lib/progressStore";
import { go } from "../useRoute";

interface Reviews { notes: Note[]; total: number; nextDueAt: number | null }

function openNote(note: Note) {
  const library = getLibrary();
  const local = library.videos.find((v) => v.uid === note.uid);
  if (local) return playVideo(local, { seekTo: note.atSec ?? 0 });
  for (const section of library.catalog) for (const series of section.series) {
    const lesson = series.lessons.find((l) => l.uid === note.uid);
    if (lesson?.media) return playCatalogLesson(lesson, series.title, { seekTo: note.atSec ?? 0 });
    if (lesson) { window.open(lesson.url, "_blank", "noopener"); return; }
  }
  notifyError("השיעור אינו זמין כרגע בספרייה");
}

export function ReviewBlock() {
  const [data, setData] = useState<Reviews | null>(null);
  const [error, setError] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const playing = usePlaying();
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = ++request.current;
    try {
      const res = await apiJson<Reviews>("/api/reviews");
      if (version !== request.current) return;
      setData({ notes: res.notes ?? [], total: res.total ?? 0, nextDueAt: res.nextDueAt ?? null });
      setError(false);
    } catch { if (version === request.current) setError(true); }
  }, []);
  useContentRefresh('notes', reload);
  useEffect(() => { void reload(); }, [reload, playing?.nonce]);
  useEffect(() => {
    const refresh = () => { void reload(); };
    window.addEventListener("torah-notes-changed", refresh);
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => { window.removeEventListener("torah-notes-changed", refresh); window.removeEventListener("focus", refresh); window.clearInterval(timer); };
  }, [reload]);
  const note = data?.notes[0];
  useEffect(() => { setRevealed(false); }, [note?.noteId]);
  const review = async (remembered: boolean) => {
    if (!note || saving) return;
    setSaving(true);
    try {
      await postJson(`/api/notes/${note.noteId}/review`, { remembered });
      // Remove the answered card even if fetching the next batch fails.
      setData((d) => d ? { ...d, notes: d.notes.filter((n) => n.noteId !== note.noteId), total: Math.max(0, d.total - 1) } : d);
      await reload();
    } catch (e) { notifyError(e instanceof Error ? e.message : "שמירת החזרה נכשלה"); }
    finally { setSaving(false); }
  };
  return (
    <section className="review-block mb-8 rounded-xl border border-(--border) bg-(--surface) p-6" aria-label="זמן לחזרה">
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2"><RotateCcw size={18} className="text-(--accent)" /><h2 className="text-xl font-semibold">זמן לחזרה</h2></div>
        <span className="text-[13px] text-(--muted)">{data?.total ? `${data.total} הערות לחזרה` : "רעיון אחד שנשאר איתך"}</span>
      </div>
      {error ? <div role="alert" className="text-[14px]">לא הצלחנו לטעון את החזרות. <button className="underline" onClick={() => void reload()}>נסה שוב</button></div>
        : !data ? <p className="text-[14px] text-(--muted)">טוען חזרות…</p>
        : note ? <div key={note.noteId}>
          <p className="font-semibold">{note.lesson?.title}</p>
          <p className="mt-1 text-[13px] text-(--muted)">{note.lesson?.series}{note.atSec != null ? ` · בדקה ${formatMark(note.atSec)}` : ""}</p>
          <p className="my-4 text-[14px]">מה אתה זוכר מהרעיון שרשמת בשיעור הזה? נסה להסביר אותו בקול לפני שתפתח את ההערה.</p>
          {!revealed ? <button className="learning-primary" onClick={() => setRevealed(true)}>הצג את ההערה שלי</button> : <>
            <p className="mb-4 max-h-64 overflow-y-auto rounded-lg bg-(--background) p-4 text-[14px] leading-relaxed whitespace-pre-wrap">{note.text}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button disabled={saving} className="learning-primary" onClick={() => void review(true)}>זכרתי · נמשיך לחזרה הבאה</button>
              <button disabled={saving} className="learning-secondary" onClick={() => void review(false)}>נחזור על זה מחר</button>
              <button className="text-[13px] text-(--link) underline" onClick={() => openNote(note)}>חזור לשיעור</button>
            </div>
          </>}
        </div> : <>
          <p className="text-[14px] leading-relaxed text-(--muted)">{data.nextDueAt ? `כל החזרות להיום הושלמו. החזרה הבאה ב־${new Date(data.nextDueAt).toLocaleDateString("he-IL")}.` : "רעיון חדש מתחיל בשיעור ונשאר בזכות החזרה. רשום חידוש או סיכום בנגן, והוא יחכה לך כאן מחר."}</p>
          <button className="mt-3 inline-flex items-center gap-2 text-[13px] font-medium text-(--link)" onClick={() => go({ view: "notes" })}>פתח את המחברת <ArrowLeft size={14} /></button>
        </>}
    </section>
  );
}
