import { useEffect, useRef, useState } from 'react';
import { useContentRefresh } from '../lib/contentEvents';
import { Pin, ArrowUpLeft } from 'lucide-react';
import { apiJson } from '../api';
import { go } from '../useRoute';
import type { StudyAid } from './StudyAidsView';

export function PinnedAids() {
  const [aids, setAids] = useState<StudyAid[]>([]);
  const request = useRef(0);
  const reload = async () => {
    const version = ++request.current;
    try { const data = await apiJson<{ aids: StudyAid[] }>('/api/study-aids'); if (version === request.current) setAids(data.aids.filter(a => a.pinned).slice(0, 4)); } catch { /* retain last loaded aids */ }
  };
  useEffect(() => { void reload(); return () => { request.current++; }; }, []);
  useContentRefresh('study-aids', reload);
  return <section className="mb-7 rounded-xl border border-(--border) bg-(--surface) p-4" aria-label="עזרי לימוד למבט מהיר"><div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-sm font-semibold"><Pin size={16} /> עזרים למבט מהיר</h2><button className="text-xs text-(--link)" onClick={() => go({ view: 'aids' })}>לכל העזרים</button></div>{aids.length ? <div className="mt-3 flex flex-wrap gap-2">{aids.map(a => <button className="learning-secondary flex items-center gap-2" key={a.id} onClick={() => go({ view: 'aids', aidId: a.id })}>{a.title}<ArrowUpLeft size={14} /></button>)}</div> : <p className="mt-2 text-xs leading-relaxed text-(--muted)">העלה סיכום או דף עזר ב״עזרי לימוד״ ונעץ אותו — הוא יופיע כאן.</p>}</section>;
}
