import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { apiJson, postJson } from '../api';
import { Editor } from '../knowledge/Editors';
import { normalized } from '../knowledge/types';
import { useContentRefresh } from '../lib/contentEvents';
import { confirmModal } from '../ui/dialogs';
import { notify, notifyError } from '../ui/notify';

export interface AiSkill {
  id: number;
  title: string;
  category: string;
  description: string;
  prompt: string;
  createdAt: number;
  updatedAt: number;
}

export function AiSkillEditor({ skill, close, saved }: { skill?: AiSkill; close: () => void; saved: (skill: AiSkill) => Promise<void> }) {
  const [value, setValue] = useState({
    title: skill?.title ?? '',
    category: skill?.category ?? '',
    description: skill?.description ?? '',
    prompt: skill?.prompt ?? '',
  });
  return <Editor title={skill ? 'עריכת תבנית AI' : 'תבנית חדשה לעבודה עם AI'} close={close} submit={async () => {
    const result = await postJson<AiSkill>(skill ? `/api/study-aids/ai-skills/${skill.id}` : '/api/study-aids/ai-skills', value, skill ? 'PATCH' : 'POST');
    await saved(result);
  }}>
    <label>שם התבנית<input autoFocus required maxLength={200} value={value.title} onChange={e => setValue(v => ({ ...v, title: e.target.value }))} placeholder="למשל: סיכום מהלך הסוגיה" /></label>
    <label>קטגוריה<input maxLength={80} value={value.category} onChange={e => setValue(v => ({ ...v, category: e.target.value }))} placeholder="סיכום, חיפוש מקורות, חזרה, הלכה…" /></label>
    <label>תיאור קצר<input maxLength={1000} value={value.description} onChange={e => setValue(v => ({ ...v, description: e.target.value }))} placeholder="מתי כדאי להשתמש בתבנית?" /></label>
    <label>ההנחיה להעתקה<textarea aria-label="ההנחיה להעתקה" required rows={16} maxLength={50000} dir="auto" value={value.prompt} onChange={e => setValue(v => ({ ...v, prompt: e.target.value }))} placeholder={'פעל כשותף ללימוד תורה. אצרף קטע מן הסוגיה…\n\nבקש ממני את הטקסט החסר לפני שתתחיל, הפרד בין לשון המקור להסבר, וציין מה דורש בדיקה.'} /></label>
    <p className="k-muted k-small">כדאי להשאיר סוגריים מרובעים למידע שמשתנה, למשל: [הדבק כאן את הסוגיה] או [ציין את הספר והפרק].</p>
  </Editor>;
}

async function copyPrompt(prompt: string) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(prompt);
    else {
      const area = document.createElement('textarea');
      area.value = prompt; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.appendChild(area); area.select();
      const copied = document.execCommand?.('copy'); area.remove();
      if (!copied) throw new Error();
    }
    notify('התבנית הועתקה — אפשר להדביק אותה בשיחה עם ה־AI');
  } catch { notifyError('ההעתקה נכשלה. אפשר לפתוח עריכה ולהעתיק את הטקסט ידנית'); }
}

export function AiSkillsSection() {
  const [skills, setSkills] = useState<AiSkill[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [editor, setEditor] = useState<AiSkill | 'new' | null>(null);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = ++request.current;
    try {
      const data = await apiJson<{ skills: AiSkill[] }>('/api/study-aids/ai-skills');
      if (version === request.current) { setSkills(data.skills); setError(''); }
    } catch (e) { if (version === request.current) setError(e instanceof Error ? e.message : 'טעינת התבניות נכשלה'); }
    finally { if (version === request.current) setLoading(false); }
  }, []);
  useEffect(() => { void reload(); return () => { request.current++; }; }, [reload]);
  useContentRefresh('study-aids', reload);
  const remove = async (skill: AiSkill) => {
    if (busyId !== null) return;
    const ok = await confirmModal({ title: 'מחיקת תבנית AI', body: <p>התבנית ״{skill.title}״ תימחק לצמיתות.</p>, confirmLabel: 'מחק תבנית', danger: true });
    if (!ok) return;
    setBusyId(skill.id); setError('');
    try { await apiJson(`/api/study-aids/ai-skills/${skill.id}`, { method: 'DELETE' }); await reload(); notify('התבנית נמחקה'); }
    catch (e) { setError(e instanceof Error ? e.message : 'מחיקת התבנית נכשלה'); }
    finally { setBusyId(null); }
  };
  const visible = skills.filter(skill => normalized([skill.title, skill.category, skill.description, skill.prompt].join(' ')).includes(normalized(query.trim())));
  return <section className="ai-skills-section" aria-labelledby="ai-skills-title">
    <div className="ai-skills-heading"><div><p className="knowledge-eyebrow"><Sparkles size={14} /> עבודה חוזרת מול AI</p><h2 id="ai-skills-title">תבניות העבודה האהובות שלי</h2><p>שומרים פעם אחת הנחיות לסיכום סוגיה, איתור מקורות, הכנת שאלות וחזרה — ומעתיקים לשיחה בלחיצה.</p></div><button className="k-button primary" onClick={() => setEditor('new')}><Plus size={15} />תבנית חדשה</button></div>
    <div className="knowledge-filters ai-skill-search"><Search size={17} aria-hidden="true" /><input aria-label="חיפוש בתבניות AI" placeholder="חפש לפי שם, קטגוריה או תוכן ההנחיה…" value={query} onChange={e => setQuery(e.target.value)} /></div>
    {error && <div className="k-error" role="alert">{error} <button className="k-button" onClick={() => void reload()}>נסה שוב</button></div>}
    {loading ? <p role="status">טוען תבניות AI…</p> : !visible.length ? <div className="knowledge-panel ai-skills-empty"><Sparkles size={28} /><h3>{skills.length || query.trim() ? 'לא נמצאו תבניות מתאימות' : 'התבנית הראשונה תחסוך ניסוח חוזר'}</h3><p>{skills.length || query.trim() ? 'נסה ביטוי חיפוש אחר.' : 'אפשר להתחיל מתבנית לסיכום מהלך סוגיה, חיפוש מקורות מדויק או יצירת שאלות חזרה.'}</p>{!skills.length && !query.trim() && <button className="k-button primary" onClick={() => setEditor('new')}><Plus size={14} />צור תבנית</button>}</div> : <div className="ai-skill-grid">
      {visible.map(skill => <article className="knowledge-panel ai-skill-card" key={skill.id}>
        <div className="ai-skill-card-top"><span className="k-badge"><Sparkles size={11} />{skill.category || 'כללי'}</span><div className="k-actions"><button className="k-icon" aria-label={`ערוך ${skill.title}`} onClick={() => setEditor(skill)}><Pencil size={14} /></button><button className="k-icon ai-skill-delete" aria-label={`מחק ${skill.title}`} disabled={busyId !== null} onClick={() => void remove(skill)}><Trash2 size={14} /></button></div></div>
        <h3>{skill.title}</h3>{skill.description && <p className="ai-skill-description">{skill.description}</p>}
        <pre className="ai-skill-prompt" dir="auto">{skill.prompt}</pre>
        <details className="ai-skill-full"><summary>הצג את כל ההנחיה</summary><pre dir="auto">{skill.prompt}</pre></details>
        <button className="k-button primary ai-skill-copy" onClick={() => void copyPrompt(skill.prompt)}><Copy size={14} />העתק הנחיה</button>
      </article>)}
    </div>}
    {editor && <AiSkillEditor key={editor === 'new' ? 'new' : editor.id} skill={editor === 'new' ? undefined : editor} close={() => setEditor(null)} saved={async () => { await reload(); setQuery(''); }} />}
  </section>;
}
