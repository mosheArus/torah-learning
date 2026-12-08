import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Download, ExternalLink, FileText, Pencil, Pin, Plus, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { apiJson, postJson } from '../api';
import { useContentRefresh } from '../lib/contentEvents';
import { go } from '../useRoute';
import { confirmModal } from '../ui/dialogs';
import { Editor } from '../knowledge/Editors';
import { normalized } from '../knowledge/types';
import { AiSkillsSection } from './AiSkillsSection';
import '../knowledge/knowledge.css';
import './studyAids.css';

export interface StudyAid {
  id: number; title: string; description: string; tags: string; body: string;
  fileUrl: string | null; originalName: string | null; mime: string | null; size: number;
  pinned: boolean; createdAt: number; updatedAt: number;
}
export function AidEditor({ aid, close, saved }: { aid?: StudyAid; close: () => void; saved: (aid: StudyAid) => Promise<void> }) {
  const [value, setValue] = useState({ title: aid?.title ?? '', description: aid?.description ?? '', tags: aid?.tags ?? '', body: aid?.body ?? '' });
  return <Editor title={aid ? 'עריכת עזר לימוד' : 'סיכום למבט מהיר'} close={close} submit={async () => {
    const result = await postJson<StudyAid>(aid ? `/api/study-aids/${aid.id}` : '/api/study-aids', value, aid ? 'PATCH' : 'POST');
    await saved(result);
  }}>
    <label>שם העזר<input autoFocus required maxLength={250} value={value.title} onChange={e => setValue(v => ({ ...v, title: e.target.value }))} placeholder="למשל: מבנה הסוגיה — דרך תבונות" /></label>
    <label>תיאור קצר<input maxLength={2000} value={value.description} onChange={e => setValue(v => ({ ...v, description: e.target.value }))} placeholder="מתי כדאי לפתוח את העזר?" /></label>
    <label>תגיות<input maxLength={1000} value={value.tags} onChange={e => setValue(v => ({ ...v, tags: e.target.value }))} placeholder="גמרא, לוגיקה, ארמית" /></label>
    {!aid?.fileUrl && <label>תוכן הסיכום<textarea aria-label="תוכן הסיכום" required rows={12} maxLength={100000} value={value.body} onChange={e => setValue(v => ({ ...v, body: e.target.value }))} placeholder="הדבק כאן סיכום, טבלה כטקסט או כללי עזר. כדאי לציין גם מקור." /></label>}
    {aid?.fileUrl && <p className="k-muted k-small">הקובץ המקורי נשמר כפי שהועלה. לעדכון התוכן אפשר להעלות גרסה נוספת.</p>}
  </Editor>;
}

export function StudyAidsView({ initialAidId }: { initialAidId?: number }) {
  const [section, setSection] = useState<'aids' | 'ai'>('aids');
  const [aids, setAids] = useState<StudyAid[]>([]);
  const [selected, setSelected] = useState<number | null>(initialAidId ?? null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<StudyAid | 'new' | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = ++request.current;
    try { const data = await apiJson<{ aids: StudyAid[] }>('/api/study-aids'); if (version === request.current) { setAids(data.aids); setError(''); } }
    catch (e) { if (version === request.current) setError(e instanceof Error ? e.message : 'טעינת העזרים נכשלה'); }
    finally { if (version === request.current) setLoading(false); }
  }, []);
  useEffect(() => { void reload(); return () => { request.current++; }; }, [reload]);
  useContentRefresh('study-aids', reload);
  useEffect(() => { if (initialAidId) setSelected(initialAidId); }, [initialAidId]);
  const update = async (aid: StudyAid, patch: Partial<StudyAid>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await postJson(`/api/study-aids/${aid.id}`, patch, 'PATCH'); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'השמירה נכשלה'); }
    finally { setBusy(false); }
  };
  const remove = async (aid: StudyAid) => {
    if (busy) return;
    const ok = await confirmModal({
      title: 'מחיקת עזר לימוד',
      body: <><p>״{aid.title}״ יימחק לצמיתות.</p><p>{aid.fileUrl ? 'גם הקובץ שהועלה יימחק. ' : ''}לא ניתן לשחזר את העזר לאחר המחיקה.</p></>,
      confirmLabel: 'מחק לצמיתות',
      danger: true,
    });
    if (!ok) return;
    setBusy(true); setError('');
    try {
      await apiJson(`/api/study-aids/${aid.id}`, { method: 'DELETE' });
      setSelected(current => current === aid.id ? null : current);
      await reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'המחיקה נכשלה'); }
    finally { setBusy(false); }
  };
  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || busy) return;
    setBusy(true); setError('');
    const failures: string[] = [];
    for (const file of Array.from(files)) {
      try {
        if (file.size > 20 * 1024 * 1024) throw new Error('הקובץ גדול מ־20 MB');
        const result = await apiJson<StudyAid>(`/api/study-aids/upload?${new URLSearchParams({ name: file.name })}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
        setSelected(result.id); setFilter('all'); setQuery('');
      } catch (e) { failures.push(`${file.name}: ${e instanceof Error ? e.message : 'ההעלאה נכשלה'}`); }
    }
    await reload(); if (failures.length) setError(failures.join('\n'));
    setBusy(false); if (upload.current) upload.current.value = '';
  };
  const visible = aids.filter(a => filter !== 'pinned' || a.pinned).filter(a => normalized([a.title, a.description, a.tags, a.body].join(' ')).includes(normalized(query.trim())));
  const aid = aids.find(a => a.id === selected);
  return <div className="knowledge-page aids-page">
    <header className="knowledge-heading"><div><p className="knowledge-eyebrow">ליד הספר הפתוח</p><h1>עזרי לימוד</h1><p>סיכומים, קבצים ותבניות שימושיות שחוזרים אליהם במהלך הלימוד.</p></div><div className="k-actions">{section === 'aids' && <><button className="k-button primary" disabled={busy} onClick={() => upload.current?.click()}><Upload size={16} />{busy ? 'שומר…' : 'העלה קבצים'}</button><button className="k-button" onClick={() => setEditor('new')}><Plus size={16} />סיכום חדש</button></>}<button className="k-button" onClick={() => go({ view: 'help', topic: 'aids' })}>איך משתמשים?</button></div></header>
    <div className="knowledge-tabs" role="tablist" aria-label="סוג עזרי הלימוד"><button role="tab" aria-selected={section === 'aids'} onClick={() => setSection('aids')}><BookOpen size={16} />קבצים וסיכומים</button><button role="tab" aria-selected={section === 'ai'} onClick={() => setSection('ai')}><Sparkles size={16} />תבניות עבודה עם AI</button></div>
    {section === 'aids' ? <>
    <input ref={upload} type="file" className="sr-only" aria-label="בחירת קבצי עזר" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.html,.htm,.docx" multiple disabled={busy} onChange={e => void uploadFiles(e.target.files)} />
    <p className="k-muted k-small aids-formats">PDF · תמונות · TXT / Markdown · HTML בתצוגה בטוחה · DOCX להורדה · עד 20 MB לקובץ</p>
    <div className="knowledge-filters"><Search size={17} aria-hidden="true" /><input aria-label="חיפוש בעזרי לימוד" placeholder="חפש לפי שם, תגית או טקסט בסיכום…" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="סינון עזרי לימוד" value={filter} onChange={e => { setFilter(e.target.value); setSelected(null); }}><option value="all">כל העזרים</option><option value="pinned">נעוצים</option></select></div>
    {error && <div className="k-error" role="alert" style={{ whiteSpace: 'pre-wrap' }}>{error} <button className="k-button" onClick={() => void reload()}>רענן רשימה</button></div>}
    {loading ? <p role="status">טוען עזרי לימוד…</p> : <div className="aids-layout"><section className="aids-list" aria-label="רשימת עזרי הלימוד">
      {!visible.length && <div className="knowledge-panel"><BookOpen size={26} /><p className="knowledge-empty">{aids.length ? 'אין עזרים שמתאימים לסינון.' : 'העלה את דף העזר הראשון או הדבק סיכום קצר. נעץ את השימושיים כדי לפתוח אותם גם מדף הבית.'}</p></div>}
      {visible.map(a => <article key={a.id} className={`aid-card ${a.id === selected ? 'selected' : ''}`}><button className="aid-open" aria-pressed={a.id === selected} onClick={() => setSelected(a.id)}><span className="aid-type"><FileText size={15} />{a.fileUrl ? a.originalName?.split('.').pop()?.toUpperCase() : 'סיכום'}{a.pinned && <Pin size={13} />}</span><h2>{a.title}</h2><p>{a.description || (a.body ? a.body.slice(0, 100) : a.originalName)}</p>{a.tags && <small>{a.tags}</small>}</button><button className="k-icon aid-pin" disabled={busy} title={a.pinned ? 'בטל נעיצה' : 'נעץ לגישה מהירה'} aria-label={`${a.pinned ? 'בטל נעיצה' : 'נעץ'} — ${a.title}`} onClick={() => void update(a, { pinned: !a.pinned })}><Pin size={16} fill={a.pinned ? 'currentColor' : 'none'} /></button></article>)}
    </section><section className="aid-preview knowledge-panel" aria-label="תצוגה מהירה">
      {!aid ? <div className="aid-placeholder"><BookOpen size={34} /><h2>העזר שלך, במבט מהיר</h2><p>בחר פריט מהרשימה כדי לקרוא אותו כאן.</p><p>חיפוש בתוכן זמין בסיכומי טקסט. קובצי PDF ותמונות נמצאים לפי השם, התיאור והתגיות.</p></div> : <>
        <h2>{aid.title}</h2>{aid.description && <p className="k-muted aid-description">{aid.description}</p>}
        <div className="k-actions aid-tools"><button className="k-button" onClick={() => setEditor(aid)}><Pencil size={14} />עריכה</button><button className="k-button" disabled={busy} onClick={() => void update(aid, { pinned: !aid.pinned })}><Pin size={14} />{aid.pinned ? 'בטל נעיצה' : 'נעץ'}</button><button className="k-button aid-delete" disabled={busy} onClick={() => void remove(aid)}><Trash2 size={14} />מחיקה</button>{aid.fileUrl && <><a className="k-button" href={aid.mime === 'text/html' ? `${aid.fileUrl}?preview=1` : aid.fileUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} />פתח קובץ</a><a className="k-button" href={`${aid.fileUrl}?download=1`}><Download size={14} />הורדה</a></>}</div>
        {aid.body ? <pre className="aid-text">{aid.body}</pre> : aid.mime === 'application/pdf' ? <><iframe className="aid-document" src={aid.fileUrl!} title={`PDF — ${aid.title}`} /><p className="k-muted k-small">אם התצוגה אינה זמינה בדפדפן שלך, בחר ״פתח קובץ״ או ״הורדה״.</p></> : aid.mime === 'text/html' ? <><iframe className="aid-document" src={`${aid.fileUrl!}?preview=1`} sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads" referrerPolicy="no-referrer" title={`HTML — ${aid.title}`} /><p className="k-muted k-small">האתר פעיל בתוך תצוגה מבודדת: סקריפטים, טפסים ומשאבים חיצוניים נתמכים, ללא גישה ליישום עצמו.</p></> : aid.mime?.startsWith('image/') ? <img className="aid-image" src={aid.fileUrl!} alt={aid.title} /> : <p className="knowledge-empty">הקובץ נשמר. בחר ״הורדה״ כדי לפתוח אותו ביישום המתאים.</p>}
      </>}
    </section></div>}
    {editor && <AidEditor key={editor === 'new' ? 'new' : editor.id} aid={editor === 'new' ? undefined : editor} close={() => setEditor(null)} saved={async a => { await reload(); setSelected(a.id); setFilter('all'); setQuery(''); }} />}
    </> : <AiSkillsSection />}
  </div>;
}
