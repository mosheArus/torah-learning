import { useEffect, useRef, useState } from 'react';
import { apiJson, postJson } from '../api';
import { notifyLearningChange } from '../lib/learningEvents';
import { Editor, Options } from './Editors';
import { STAGE, type BookUnit, type KnowledgeNode, type KnowledgeSnapshot, type SefariaBook } from './types';

type BookResponse = { book: SefariaBook; stale: boolean; warning?: string; unchangedPlans: number[] };
const message = (e: unknown) => e instanceof Error ? e.message : 'החיבור לספריא לא הצליח';

export function BookSourceInfo({ book }: { book: SefariaBook }) {
  const option = book.options.find(o => o.key === (book.optionKey || book.defaultOption));
  return <div className="book-source-info">
    <p><a href={book.sourceUrl} target="_blank" rel="noopener noreferrer">מבנה הספר · ספריא ↗</a>{option && <> · {option.count.toLocaleString('he-IL')} {option.unitPlural}</>}</p>
    <p className="k-muted k-small">נבדק ב־{new Date(book.fetchedAt).toLocaleDateString('he-IL')} · {book.basis}</p>
    <details><summary>היקף וחלוקת הספר</summary>{book.sections.map(s => <p key={s.ref}><strong>{s.title}</strong> — {s.counts.map(c => `${c.count.toLocaleString('he-IL')} ${c.label}`).join(' · ')}</p>)}</details>
    {book.notes.map(note => <p className="k-small" key={note}>{note}</p>)}
  </div>;
}

export function BookPicker({ node, data, close, saved, manual }: { node?: KnowledgeNode; data: KnowledgeSnapshot; close: () => void; saved: (id: number) => Promise<void>; manual: () => void }) {
  const [query, setQuery] = useState(node?.book?.title || '');
  const [results, setResults] = useState<{ title: string; key: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [book, setBook] = useState<SefariaBook | null>(node?.book || null);
  const [optionKey, setOptionKey] = useState(node?.book?.optionKey || node?.book?.defaultOption || '');
  const [nodeId, setNodeId] = useState(node?.id || 0);
  const [createPlan, setCreatePlan] = useState(!node?.textPlanId && !node?.trackId);
  const [replaceLink, setReplaceLink] = useState(false);
  const [next, setNext] = useState<BookUnit | null>(null);
  const [unitQuery, setUnitQuery] = useState('');
  const [unitOffset, setUnitOffset] = useState(0);
  const [units, setUnits] = useState<BookUnit[]>([]);
  const [unitsTotal, setUnitsTotal] = useState(0);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState('');
  const [pace, setPace] = useState(1);
  const [cadence, setCadence] = useState('daily');
  const [domain, setDomain] = useState(node?.domain || data.domains[0]);
  const [stage, setStage] = useState(node?.stage || 'active');
  const [requestId] = useState(() => crypto.randomUUID());
  const searchVersion = useRef(0), bookVersion = useRef(0);
  const target = data.nodes.find(n => n.id === nodeId);
  const duplicate = book && data.nodes.find(n => n.book?.title === book.title && n.id !== nodeId);
  const option = book?.options.find(o => o.key === optionKey);
  const linked = !!(target?.textPlanId || target?.trackId);
  useEffect(() => () => { searchVersion.current++; bookVersion.current++; }, []);
  useEffect(() => { setNext(option ? { ...option.first, index: 0 } : null); setUnitQuery(''); setUnitOffset(0); }, [optionKey, book?.title]);
  useEffect(() => {
    let active = true;
    setUnits([]); setUnitsError('');
    if (!book || !optionKey || !createPlan) { setUnitsLoading(false); return; }
    setUnitsLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ title: book.title, optionKey, q: unitQuery, offset: String(unitOffset) });
      void apiJson<{ units: BookUnit[]; total: number }>(`/api/sefaria/units?${params}`).then(r => {
        if (active) { setUnits(r.units); setUnitsTotal(r.total); }
      }).catch(e => { if (active) setUnitsError(message(e)); }).finally(() => { if (active) setUnitsLoading(false); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [book?.title, optionKey, createPlan, unitQuery, unitOffset]);

  const search = async () => {
    if (query.trim().length < 2) return;
    const version = ++searchVersion.current;
    setSearching(true); setError(''); setNotice(''); setResults([]); setSearched(false);
    try {
      const r = await apiJson<{ results: typeof results; warning?: string }>(`/api/sefaria/search?q=${encodeURIComponent(query.trim())}`);
      if (version === searchVersion.current) { setResults(r.results); setNotice(r.warning || ''); setSearched(true); }
    } catch (e) { if (version === searchVersion.current) setError(message(e)); }
    finally { if (version === searchVersion.current) setSearching(false); }
  };
  const choose = async (title: string, refresh = false) => {
    const version = ++bookVersion.current;
    setLoading(true); setError(''); setNotice('');
    try {
      const r = refresh ? await postJson<BookResponse>('/api/sefaria/refresh', { title }) : await apiJson<BookResponse>(`/api/sefaria/book?title=${encodeURIComponent(title)}`);
      if (version !== bookVersion.current) return;
      if (!nodeId && book?.title !== r.book.title) {
        const categories = r.book.categories || [];
        const suggested = categories.some(c => ['Talmud', 'Mishnah', 'Tosefta'].includes(c)) ? 'משנה ותלמוד'
          : categories.includes('Halakhah') ? 'הלכה' : categories.includes('Midrash') ? 'מדרש'
          : categories.some(c => ['Kabbalah', 'Chasidut', 'Jewish Thought', 'Musar'].includes(c)) ? 'מחשבה ופנימיות' : 'מקרא';
        setDomain(data.domains.includes(suggested) ? suggested : data.domains[0]);
      }
      setBook(r.book);
      setOptionKey(previous => title === book?.title && r.book.options.some(o => o.key === previous) ? previous : r.book.defaultOption);
      setResults([]); setSearched(false);
      setNotice([r.warning, r.unchangedPlans.length ? 'מבנה המקור השתנה. מסלולים שלא ניתן לעדכן בבטחה נשארו עם המבנה הקודם וההתקדמות שלהם.' : refresh && !r.stale ? 'הנתונים רועננו. המסלולים התואמים עודכנו.' : ''].filter(Boolean).join(' '));
      notifyLearningChange();
    } catch (e) { if (version === bookVersion.current) setError(message(e)); }
    finally { if (version === bookVersion.current) setLoading(false); }
  };
  const chooseTarget = (id: number) => {
    setNodeId(id); setReplaceLink(false);
    const n = data.nodes.find(n => n.id === id);
    setCreatePlan(!n?.textPlanId && !n?.trackId);
  };
  // Revalidate an already-linked book too. The server serves its local cache
  // immediately until the seven-day TTL expires.
  useEffect(() => { if (node?.book) void choose(node.book.title); }, [node?.id]);
  return <Editor title={node ? 'מבנה הספר ומסלול הלימוד' : 'הוספת ספר מספריא'} close={close}
    submitLabel={duplicate ? 'פתח את הספר הקיים' : nodeId ? 'עדכן ספר' : 'הוסף ספר'}
    disabled={loading || !book || !option || (!duplicate && createPlan && (!next || (linked && !replaceLink)))}
    submit={async () => {
      if (duplicate) { await saved(duplicate.id); return; }
      if (!book || !option) throw new Error('בחר ספר וחלוקת לימוד');
      const result = await postJson<{ id: number }>('/api/sefaria/import', { requestId, title: book.title, optionKey,
        nodeId: nodeId || undefined, domain, stage, createPlan, replaceLink, nextRef: next?.ref, unitsPerDay: pace, cadence });
      await saved(result.id);
    }}>
    {!node?.book && <>
      <label>חיפוש ספר בעברית או באנגלית<input autoFocus value={query} maxLength={300} placeholder="למשל: חולין, משנה ברכות, שערי אורה" onChange={e => { searchVersion.current++; setSearching(false); setQuery(e.target.value); setResults([]); setSearched(false); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} /></label>
      <div className="k-actions"><button type="button" className="k-button" disabled={searching || loading || query.trim().length < 2} onClick={() => void search()}>{searching ? 'מחפש…' : 'חפש בספריא'}</button><button type="button" className="k-button" onClick={manual}>הוספה ידנית</button></div>
      <p className="k-muted k-small">בחר חיבור מסוים, למשל ״משנה ברכות״. מהדורה או ספר שאינם בספריא אפשר להוסיף ידנית.</p>
      {!!results.length && <ul className="book-search-results" aria-label="תוצאות מספריא">{results.map(r => <li key={r.key}><button type="button" disabled={loading} onClick={() => void choose(r.key)}>{r.title}<small dir="auto">{r.key}</small></button></li>)}</ul>}
      {searched && !results.length && <p role="status">לא נמצאו ספרים. נסה שם אחר או הוספה ידנית.</p>}
    </>}
    {loading && <p role="status">טוען את מבנה הספר…</p>}
    {error && <p role="alert" className="k-error">{error}</p>}
    {notice && <p role="status" className="k-small">{notice}</p>}
    {book && <>
      <h3>{book.heTitle}</h3><BookSourceInfo book={{ ...book, optionKey }} />
      <button type="button" className="k-button" disabled={loading} onClick={() => void choose(book.title, true)}>רענן נתונים מספריא</button>
      {duplicate ? <p role="status">הספר כבר נמצא במפה בשם ״{duplicate.title}״. אפשר לפתוח אותו ולעדכן משם.</p> : <>
        {!node && <label>להוסיף או לחבר לספר שכבר במפה?<select value={nodeId} onChange={e => chooseTarget(Number(e.target.value))}><option value={0}>הוסף ספר חדש למפה</option>{data.nodes.filter(n => n.kind === 'book' && (!n.book || n.book.title === book.title)).map(n => <option key={n.id} value={n.id}>{n.title}</option>)}</select></label>}
        {!nodeId && <div className="k-form-row"><label>תחום<select value={domain} onChange={e => setDomain(e.target.value)}>{data.domains.map(d => <option key={d}>{d}</option>)}</select></label><label>מקום בתוכנית<select value={stage} onChange={e => setStage(e.target.value as typeof stage)}><Options values={STAGE} /></select></label></div>}
        <label>חלוקת הלימוד<select value={optionKey} onChange={e => setOptionKey(e.target.value)}>{book.options.map(o => <option key={o.key} value={o.key}>{o.label} ({o.count.toLocaleString('he-IL')})</option>)}</select></label>
        <label className="k-check"><input type="checkbox" checked={createPlan} onChange={e => { setCreatePlan(e.target.checked); setReplaceLink(false); }} />צור מסלול ספר עם כרטיס לימוד יומי</label>
        {linked && createPlan && <label className="k-check"><input type="checkbox" checked={replaceLink} onChange={e => setReplaceLink(e.target.checked)} />החלף את הקישור של הספר למסלול החדש. המסלול הקודם וההיסטוריה שלו יישארו במערכת.</label>}
        {createPlan && option && <>
          <label>חיפוש מקום בספר<input value={unitQuery} placeholder="למשל 124 או 2:3 — לפי המספור בספריא" onChange={e => { setUnitQuery(e.target.value); setUnitOffset(0); }} /></label>
          <label>המקום הבא ללמוד<select value={next?.ref || ''} onChange={e => setNext(e.target.value === '__finished__' ? { ref: '__finished__', label: 'סיימתי את כל היחידות', index: option.count } : units.find(u => u.ref === e.target.value) || next)}>
            {next && next.ref !== '__finished__' && !units.some(u => u.ref === next.ref) && <option value={next.ref}>{next.label}</option>}
            {units.map(u => <option key={u.ref} value={u.ref}>{u.label}</option>)}<option value="__finished__">סיימתי את כל היחידות</option>
          </select></label>
          {unitsLoading && <p role="status" className="k-small">טוען מקומות בספר…</p>}
          {unitsError && <p role="alert" className="k-error">{unitsError}</p>}
          {!unitsLoading && !unitsError && !units.length && <p className="k-small">אין מקומות התואמים לחיפוש. הבחירה הקודמת נשמרה.</p>}
          <div className="k-actions">{unitOffset > 0 && <button type="button" className="k-button" onClick={() => setUnitOffset(n => Math.max(0, n - 100))}>מקומות קודמים</button>}{unitOffset + 100 < unitsTotal && <button type="button" className="k-button" onClick={() => setUnitOffset(n => n + 100)}>מקומות נוספים</button>}</div>
          <p className="k-small">הבא ללימוד: <strong>{next?.label}</strong>. {next?.index || 0} יחידות שלפניו ייחשבו ככאלה שכבר למדת, לפי הבחירה שלך.</p>
          <div className="k-form-row"><label>יחידות ביום<input type="number" min={1} max={1000} required value={pace} onChange={e => setPace(Number(e.target.value))} /></label><label>ימים<select value={cadence} onChange={e => setCadence(e.target.value)}><option value="daily">כל יום</option><option value="study_days">ימי לימוד — ללא שבת וחג</option></select></label></div>
          <p className="k-muted k-small">סימון בכרטיס היומי יקדם את המסלול ואת המפה יחד. שינוי חלוקה בעתיד יוצר מסלול חדש; רענון נתונים שומר על מיקומים שכבר נלמדו.</p>
        </>}
      </>}
    </>}
  </Editor>;
}
