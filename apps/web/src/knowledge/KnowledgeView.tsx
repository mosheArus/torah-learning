import { onLearningChange } from '../lib/learningEvents';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Network, Plus, Link2, Layers, HelpCircle, Brain, RotateCcw, Download, Pencil, Trash2, ArrowRight, ExternalLink, ChartNoAxesColumn, Copy, Check } from 'lucide-react';
import { apiJson, postJson } from '../api';
import { confirmModal } from '../ui/dialogs';
import { go } from '../useRoute';
import { CardEditor, EdgeEditor, NodeEditor, Options } from './Editors';
import { BookPicker, BookSourceInfo } from './BookPicker';
import { COLORS, KIND, STAGE, UNDERSTANDING, RELATION, PROVENANCE, filterNodes, type KnowledgeNode, type KnowledgeEdge, type KnowledgeCard, type KnowledgeSnapshot } from './types';
import './knowledge.css';
import { MyVoiceHomeCard } from '../myVoice/MyVoiceHomeCard';

const KnowledgeGraph = lazy(() => import('./KnowledgeGraph'));
type Tab = 'map' | 'library' | 'review' | 'progress';
type Modal = { type: 'node'; node?: KnowledgeNode; kind?: KnowledgeNode['kind'] }
  | { type: 'book'; node?: KnowledgeNode }
  | { type: 'edge'; edge?: KnowledgeEdge; from?: number }
  | { type: 'card'; card?: KnowledgeCard; node?: KnowledgeNode } | null;
const dateLabel = (time: number) => new Date(time).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });

function Progress({ node }: { node: KnowledgeNode }) {
  const sessions = !!node.learningSessions && <p className="k-muted k-small">{node.learningSessions} מפגשי לימוד סומנו בכרטיס האישי</p>;
  if (!node.progress) return <div><p className="k-muted k-small">{node.position || 'טרם צוין מקום בלימוד'}</p>{sessions}</div>;
  const p = node.progress;
  return <div className="knowledge-progress">
    <progress value={p.done} max={p.total || 1} aria-label={`התקדמות ${node.title}`} />
    <p>{p.done} מתוך {p.total} {p.unit} · {p.percent}%</p>
    {sessions}
    <p>מתעדכן מהמסלול: {p.title}</p>
    {p.nextLabel && <p>הבא במסלול: {p.nextLabel}</p>}
    {node.position && <p>המקום שציינתי: {node.position}</p>}
  </div>;
}

export function KnowledgeView({ initialNodeId }: { initialNodeId?: number }) {
  const [data, setData] = useState<KnowledgeSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('map');
  const [selected, setSelected] = useState<number | null>(initialNodeId ?? null);
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('');
  const [stage, setStage] = useState('');
  const [kind, setKind] = useState('');
  const [understanding, setUnderstanding] = useState('');
  const [neighbors, setNeighbors] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = ++request.current;
    try {
      const next = await apiJson<KnowledgeSnapshot>('/api/knowledge');
      if (version === request.current) { setData(next); setError(''); }
    } catch (e) {
      if (version === request.current) setError(e instanceof Error ? e.message : 'לא ניתן לטעון את המפה');
    } finally { if (version === request.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void reload();
    const refresh = () => { void reload(); };
    window.addEventListener('focus', refresh);
    const unsubscribe = onLearningChange(refresh);
    return () => { unsubscribe(); request.current++; window.removeEventListener('focus', refresh); };
  }, [reload]);
  useEffect(() => { if (initialNodeId) { setSelected(initialNodeId); setTab('map'); } }, [initialNodeId]);
  const clearFilters = () => { setQuery(''); setDomain(''); setStage(''); setKind(''); setUnderstanding(''); setNeighbors(false); };
  const openNode = (id: number) => { clearFilters(); setSelected(id); setTab('map'); };
  const save = async (resource: string, input: unknown, id?: number) => {
    const result = await postJson<{ id: number }>(`/api/knowledge/${resource}${id ? `/${id}` : ''}`, input, id ? 'PATCH' : 'POST');
    await reload();
    if (resource === 'nodes') openNode(result.id);
  };
  const perform = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'הפעולה לא הצליחה'); }
    finally { setBusy(false); }
  };
  const remove = async (resource: string, id: number, title: string) => {
    const ok = await confirmModal({ title: 'מחיקה מהמפה', body: <p>{title}{resource === 'nodes' ? ' — גם הקשרים והכרטיסיות של הפריט יימחקו. מסלולי הלימוד והערות המקור נשארים.' : ''}</p>, confirmLabel: 'מחק', danger: true });
    if (ok) await perform(async () => {
      await apiJson(`/api/knowledge/${resource}/${id}`, { method: 'DELETE' });
      if (resource === 'nodes' && selected === id) setSelected(null);
    });
  };
  const filtered = useMemo(() => {
    if (!data) return [];
    let list = filterNodes(data.nodes, query, domain, stage, kind, understanding);
    if (neighbors && selected) {
      const ids = new Set([selected]);
      data.edges.forEach(e => { if (e.fromId === selected) ids.add(e.toId); if (e.toId === selected) ids.add(e.fromId); });
      list = list.filter(n => ids.has(n.id));
    }
    return list;
  }, [data, query, domain, stage, kind, understanding, neighbors, selected]);
  const visibleEdges = useMemo(() => {
    const ids = new Set(filtered.map(n => n.id));
    return data?.edges.filter(e => ids.has(e.fromId) && ids.has(e.toId)) ?? [];
  }, [data, filtered]);
  if (!data) return <div className="knowledge-page"><h1>מפת הידע שלי</h1>{loading ? <p role="status">טוען את הספרייה והמפה…</p> : <><p role="alert" className="k-error">{error}</p><button className="k-button" onClick={() => { setLoading(true); void reload(); }}>נסה שוב</button></>}</div>;
  const selectedNode = data.nodes.find(n => n.id === selected);
  const nodeEdges = data.edges.filter(e => e.fromId === selected || e.toId === selected);
  const due = data.nodes.filter(n => n.reviewDueAt !== null && n.reviewDueAt <= Date.now());
  const explained = data.nodes.filter(n => n.kind !== 'book' && ['explain', 'recalled'].includes(n.understanding));
  const hasFilters = !!(query || domain || stage || kind || understanding || neighbors);

  return <div className="knowledge-page" dir="rtl">
    <header className="knowledge-heading">
      <div><div className="knowledge-eyebrow">בית המדרש האישי / התמונה הרחבה</div><h1>מפת הידע שלי</h1><p>מה למדתי, מה הבנתי, ואיך הדברים מתחברים.</p></div>
      <div className="k-actions"><button className="k-button primary" onClick={() => setModal({ type: 'book' })}><BookOpen size={16} />הוסף ספר</button><button className="k-button" onClick={() => setModal({ type: 'node' })}><Plus size={16} />פריט חדש</button><button className="k-button" disabled={data.nodes.length < 2} onClick={() => setModal({ type: 'edge', from: selected ?? undefined })}><Link2 size={15} />קשר חדש</button><a className="k-button" href="/api/knowledge/export.json" download aria-label="ייצוא מפת הידע כקובץ JSON"><Download size={15} />ייצוא המפה</a></div>
    </header>
    {error && <div className="k-error" role="alert">{error} <button className="k-button" onClick={() => void reload()}>רענן</button></div>}
    <div className="knowledge-stats">
      <button className="knowledge-stat" onClick={() => { clearFilters(); setTab('library'); }}><BookOpen size={24} /><div><strong>{data.nodes.filter(n => n.kind === 'book' && n.stage === 'active').length}</strong><span>ספרים ומסלולים בלימוד</span></div></button>
      <button className="knowledge-stat" onClick={() => setTab('progress')}><Brain size={24} /><div><strong>{explained.length}</strong><span>רעיונות ושאלות שהסברתי</span></div></button>
      <button className="knowledge-stat" onClick={() => { clearFilters(); setKind('open-question'); setTab('map'); setSelected(null); }}><HelpCircle size={24} /><div><strong>{data.nodes.filter(n => n.kind === 'question' && n.questionStatus === 'open').length}</strong><span>שאלות פתוחות</span></div></button>
      <button className="knowledge-stat" onClick={() => setTab('review')}><RotateCcw size={24} /><div><strong>{due.length}</strong><span>פריטים שהגיע זמן לחזור אליהם</span></div></button>
    </div>
    <div className="knowledge-tabs" role="tablist" aria-label="תצוגת הידע">
      {([['map', Network, 'המפה'], ['library', Layers, 'ספריית הליבה'], ['progress', ChartNoAxesColumn, 'ההתקדמות שלי'], ['review', RotateCcw, 'חזרה ו־Quizlet']] as const).map(([key, Icon, label]) => <button key={key} id={`knowledge-tab-${key}`} role="tab" aria-selected={tab === key} aria-controls={`knowledge-panel-${key}`} onClick={() => setTab(key)}><Icon size={16} />{label}</button>)}
    </div>

    <section role="tabpanel" id={`knowledge-panel-${tab}`} aria-labelledby={`knowledge-tab-${tab}`}>
    {tab === 'map' && <>
      <div className="knowledge-filters">
        <input aria-label="חיפוש במפת הידע" value={query} onChange={e => setQuery(e.target.value)} placeholder="חפש ספר, רעיון, שאלה או מקור…" />
        <select aria-label="סינון לפי תחום" value={domain} onChange={e => setDomain(e.target.value)}><option value="">כל התחומים</option>{data.domains.map(d => <option key={d}>{d}</option>)}</select>
        <select aria-label="סינון לפי שלב" value={stage} onChange={e => setStage(e.target.value)}><option value="">כל שלבי הלימוד</option><Options values={STAGE} /></select>
        <select aria-label="סינון לפי סוג" value={kind} onChange={e => setKind(e.target.value)}><option value="">ספרים, רעיונות ושאלות</option><Options values={KIND} /><option value="open-question">שאלות פתוחות בלבד</option></select>
        <select aria-label="סינון לפי הבנה" value={understanding} onChange={e => setUnderstanding(e.target.value)}><option value="">כל מצבי ההבנה</option><Options values={UNDERSTANDING} /></select>
        {hasFilters && <button className="k-button" onClick={clearFilters}>נקה סינון</button>}
      </div>
      <div className="knowledge-map-layout">
        <div className="knowledge-map-center">
          <Suspense fallback={<div className="knowledge-graph" role="status">טוען מפה…</div>}><KnowledgeGraph nodes={filtered} edges={visibleEdges} selected={selected} select={setSelected} selectEdge={id => { const edge = data.edges.find(e => e.id === id); if (edge) setModal({ type: 'edge', edge }); }} /></Suspense>
          <div className="knowledge-legend">{data.domains.map(d => <span key={d}><i className="k-dot" style={{ background: COLORS[d] }} />{d}</span>)}<span>◇ שאלה</span><span>קו מקווקו: הצעה לבדיקה</span></div>
        </div>
        <aside className="knowledge-side" aria-label="פריטי המפה ופרטיהם">
          {selectedNode ? <div className="knowledge-details">
            <button className="k-button" onClick={() => { setSelected(null); setNeighbors(false); }}><ArrowRight size={14} />לרשימת הפריטים</button>
            <h2>{selectedNode.title}</h2>
            <div className="knowledge-badges"><span className="k-badge">{selectedNode.domain}</span><span className="k-badge">{KIND[selectedNode.kind]}</span><span className="k-badge">{STAGE[selectedNode.stage]}</span>{selectedNode.kind === 'question' && <span className="k-badge">{selectedNode.questionStatus === 'open' ? 'שאלה פתוחה' : 'התבררה'}</span>}</div>
            <h3>ההתקדמות בלימוד</h3><Progress node={selectedNode} />
            {selectedNode.book && <BookSourceInfo book={selectedNode.book} />}
            {selectedNode.kind === 'book' && <button className="k-button" onClick={() => setModal({ type: 'book', node: selectedNode })}>{selectedNode.book ? 'מבנה ספר ומסלול יומי' : 'חבר למבנה בספריא'}</button>}
            <div className="knowledge-understanding"><label htmlFor="node-understanding">ההבנה שלי — לפי הדיווח שלי</label><select id="node-understanding" disabled={busy} value={selectedNode.understanding} onChange={e => void perform(() => postJson(`/api/knowledge/nodes/${selectedNode.id}`, { understanding: e.target.value }, 'PATCH'))}><Options values={UNDERSTANDING} /></select></div>
            <h3>{selectedNode.kind === 'question' ? 'מה אני רוצה לברר' : 'מה הבנתי'}</h3><p>{selectedNode.summary || 'אפשר לעדכן הבנה בלחיצה, ולהוסיף הסבר קצר כשתרצה.'}</p>
            {(selectedNode.sourceRef || selectedNode.sourceUrl) && <><h3>המקור</h3><p>{selectedNode.sourceRef}</p>{selectedNode.sourceUrl && <a className="k-button" href={selectedNode.sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} />פתח מקור</a>}</>}
            <div className="k-actions" style={{ marginTop: 18 }}>
              <button className="k-button" onClick={() => setModal({ type: 'node', node: selectedNode })}><Pencil size={13} />עריכה</button>
              <button className="k-button" onClick={() => setModal({ type: 'card', node: selectedNode })}>כרטיסייה</button>
              <button className="k-button" disabled={busy} onClick={() => void perform(() => postJson(`/api/knowledge/nodes/${selectedNode.id}/schedule-review`, {}))}>קבע חזרה</button>
              <button className="k-icon" aria-label="מחק פריט מהמפה" disabled={busy} onClick={() => void remove('nodes', selectedNode.id, selectedNode.title)}><Trash2 size={14} /></button>
            </div>
            {selectedNode.reviewDueAt && <p className="k-muted k-small">חזרה: {dateLabel(selectedNode.reviewDueAt)}</p>}
            <h3>הקשרים של הפריט ({nodeEdges.length})</h3>
            <div className="k-actions"><button className="k-button" onClick={() => setModal({ type: 'edge', from: selectedNode.id })}>הוסף קשר</button><button className="k-button" aria-pressed={neighbors} onClick={() => setNeighbors(v => !v)}>{neighbors ? 'הרחב מפה' : 'מקד בקשרים'}</button></div>
            {!nodeEdges.length && <p className="knowledge-empty">עוד אין קשרים מתועדים. אפשר להוסיף מקבילה, שאלה או קשר אישי מתוך הלימוד.</p>}
            {nodeEdges.map(edge => { const other = data.nodes.find(n => n.id === (edge.fromId === selected ? edge.toId : edge.fromId)); return <div key={edge.id} className="knowledge-link">
              <button onClick={() => other && openNode(other.id)}>{other?.title}</button><div className="knowledge-badges"><span className="k-badge">{RELATION[edge.relation]}</span><span className={`k-badge ${edge.provenance}`}>{PROVENANCE[edge.provenance]}</span></div>
              <p>{edge.explanation}</p>{edge.sourceRef && <p className="k-muted">{edge.sourceRef}</p>}
              <p className="k-muted k-small">מ־{data.nodes.find(n => n.id === edge.fromId)?.title} אל {data.nodes.find(n => n.id === edge.toId)?.title}</p>
              <div className="k-actions"><button className="k-icon" aria-label="ערוך קשר" onClick={() => setModal({ type: 'edge', edge })}><Pencil size={13} /></button><button className="k-icon" aria-label="מחק קשר" disabled={busy} onClick={() => void remove('edges', edge.id, 'הקשר שנבחר')}><Trash2 size={13} /></button></div>
            </div>; })}
          </div> : <><div className="knowledge-side-top"><strong>הפריטים במפה</strong><span className="k-muted">{filtered.length}</span></div>{filtered.map(n => <button key={n.id} className="knowledge-list-item" onClick={() => setSelected(n.id)}><span className="k-dot" style={{ background: COLORS[n.domain], marginInlineEnd: 8 }} />{n.title}<small>{STAGE[n.stage]} · {UNDERSTANDING[n.understanding]}</small></button>)}{!filtered.length && <p className="knowledge-empty" style={{ padding: 20 }}>אין תוצאות לסינון הזה.</p>}</>}
        </aside>
      </div>
      <p className="k-muted k-small" style={{ marginTop: 12 }}>הספרייה נפתחה לפי מה שסיכמנו. קשרי תוכן והבנה מצטרפים מתוך הלימוד שלך.</p>
    </>}

    {tab === 'library' && <><p className="k-muted" style={{ marginBottom: 18 }}>הוסף ספר מספריא כדי לקבל היקף ויחידות לימוד מדויקים לפי מבנה המקור. אפשר גם לחבר ספר קיים או להוסיף ידנית.</p><div className="knowledge-shelves">{Object.entries(STAGE).map(([key, title]) => <section className="knowledge-shelf" key={key}><h2>{title}</h2>{data.nodes.filter(n => n.kind === 'book' && n.stage === key).map(n => <div className="knowledge-book" key={n.id}><button onClick={() => openNode(n.id)}><span className="k-dot" style={{ background: COLORS[n.domain], marginInlineEnd: 8 }} />{n.title}</button><Progress node={n} />{n.book && <BookSourceInfo book={n.book} />}<p>הבנה: {UNDERSTANDING[n.understanding]}</p><div className="k-actions"><button className="k-button" onClick={() => setModal({ type: 'book', node: n })}>{n.book ? 'מבנה ומסלול' : 'חבר לספריא'}</button><button className="k-icon" aria-label={`הסר את ${n.title} מהמפה`} disabled={busy} onClick={() => void remove('nodes', n.id, n.title)}><Trash2 size={14} /></button></div></div>)}{!data.nodes.some(n => n.kind === 'book' && n.stage === key) && <p className="knowledge-empty">אפשר להעביר לכאן ספר דרך עריכת הפריט.</p>}</section>)}</div></>}
    {tab === 'progress' && <ProgressView data={data} openNode={openNode} />}
    {tab === 'review' && <ReviewView data={data} busy={busy} perform={perform} create={() => setModal({ type: 'card' })} edit={card => setModal({ type: 'card', card })} remove={card => void remove('cards', card.id, card.question)} openNode={openNode} />}
    </section>
    {modal?.type === 'node' && <NodeEditor node={modal.node} initialKind={modal.kind} data={data} close={() => setModal(null)} save={(value, id) => save('nodes', value, id)} />}
    {modal?.type === 'book' && <BookPicker node={modal.node} data={data} close={() => setModal(null)} manual={() => setModal({ type: 'node', kind: 'book', node: modal.node })} saved={async id => { await reload(); openNode(id); }} />}
    {modal?.type === 'edge' && <EdgeEditor edge={modal.edge} from={modal.from} data={data} close={() => setModal(null)} save={(value, id) => save('edges', value, id)} />}
    {modal?.type === 'card' && <CardEditor card={modal.card} node={modal.node} data={data} close={() => setModal(null)} save={(value, id) => save('cards', value, id)} />}
  </div>;
}

function ProgressView({ data, openNode }: { data: KnowledgeSnapshot; openNode: (id: number) => void }) {
  const minutes = data.history.reduce((s, d) => s + d.minutes, 0);
  const portions = data.history.reduce((s, d) => s + d.portions, 0);
  const routines = data.history.reduce((s, d) => s + (d.routines ?? 0), 0);
  const lessons = data.history.reduce((s, d) => s + d.lessons, 0);
  const max = Math.max(1, ...data.history.map(d => d.minutes));
  return <div className="knowledge-two-cols">
    <div style={{ gridColumn: '1 / -1' }}><MyVoiceHomeCard /></div>
    <section className="knowledge-panel"><h2>השבועיים האחרונים</h2><p className="k-muted k-small">{minutes} דקות מתועדות בנגן · {lessons} שיעורים שהושלמו · {portions} ימי השלמה בספרים · {routines} מפגשים בכרטיסים האישיים</p><div className="knowledge-chart" role="img" aria-label={`זמן לימוד מתועד ב־14 הימים האחרונים: ${minutes} דקות`}>{data.history.map(d => <div className="knowledge-bar" key={d.date} title={`${d.date}: ${d.minutes} דקות, ${d.portions} מנות בספרים`}><div style={{ height: `${Math.max(1, d.minutes / max * 135)}px` }} /><small>{d.date.slice(8)}</small></div>)}</div><p className="k-muted k-small">הנתונים מגיעים מסדר היום ומהנגן. זמן לימוד בספר שלא תועד אינו נכלל בגרף.</p>
      <details style={{ marginTop: 12 }}><summary className="k-small">נתונים לפי יום</summary><table style={{ width: '100%', fontSize: 12, marginTop: 10 }}><thead><tr><th>תאריך</th><th>דקות</th><th>שיעורים</th><th>ימי ספרים</th><th>מפגשים אישיים</th></tr></thead><tbody>{data.history.map(d => <tr key={d.date}><td>{d.date}</td><td>{d.minutes}</td><td>{d.lessons}</td><td>{d.portions}</td><td>{d.routines ?? 0}</td></tr>)}</tbody></table></details>
    </section>
    <section className="knowledge-panel"><h2>מה התבהר לי</h2><p className="k-muted k-small">מצבי הבנה שדיווחת עליהם בפריטים שבמפה. אין כאן ציון כולל לידיעת התורה.</p>{Object.entries(UNDERSTANDING).map(([key, title]) => {
      const count = data.nodes.filter(n => n.understanding === key).length;
      return <div className="knowledge-progress" key={key}><p>{title} · {count} פריטים</p><progress aria-label={title} value={count} max={data.nodes.length || 1} /></div>;
    })}</section>
    <section className="knowledge-panel"><h2>התקדמות במסלולים המקושרים</h2>{data.nodes.filter(n => n.progress).map(n => <div className="knowledge-book" key={n.id}><button onClick={() => openNode(n.id)}>{n.title}</button><Progress node={n} /></div>)}{!data.nodes.some(n => n.progress) && <p className="knowledge-empty">בעריכת ספר אפשר לבחור מסלול קיים, וההתקדמות שלו תופיע כאן אוטומטית. <button className="k-button" onClick={() => go({ view: 'tracks' })}>למסלולי הלימוד</button></p>}</section>
    <section className="knowledge-panel"><h2>מה השתנה במפה</h2><ol className="knowledge-timeline">{data.recent.map(e => <li key={e.id}><button onClick={() => e.nodeId && openNode(e.nodeId)} disabled={!e.nodeId}>{e.title}</button><small>{e.action} · {dateLabel(e.createdAt)}</small></li>)}</ol>{!data.recent.length && <p className="knowledge-empty">כאן יופיעו רעיונות שהוספת, קשרים שביררת וחזרות שעשית.</p>}</section>
  </div>;
}

function ReviewView({ data, busy, perform, create, edit, remove, openNode }: { data: KnowledgeSnapshot; busy: boolean; perform: (action: () => Promise<unknown>) => Promise<void>; create: () => void; edit: (card: KnowledgeCard) => void; remove: (card: KnowledgeCard) => void; openNode: (id: number) => void }) {
  const [revealed, setRevealed] = useState<number | null>(null);
  const [copyState, setCopyState] = useState('');
  const [exportText, setExportText] = useState('');
  const due = data.nodes.filter(n => n.reviewDueAt !== null && n.reviewDueAt <= Date.now());
  const next = data.nodes.filter(n => n.reviewDueAt !== null && n.reviewDueAt > Date.now()).sort((a, b) => a.reviewDueAt! - b.reviewDueAt!)[0];
  const approved = data.cards.filter(c => c.approved).length;
  const copy = async () => {
    try {
      const res = await fetch('/api/knowledge/quizlet.tsv');
      if (!res.ok) throw new Error('הייצוא לא הצליח');
      const text = await res.text();
      setExportText(text);
      try { await navigator.clipboard.writeText(text); setCopyState('הועתק. אפשר להדביק בשדה Import ב־Quizlet.'); }
      catch { setCopyState('אפשר להעתיק מהתיבה ולהדביק בשדה Import ב־Quizlet.'); }
    } catch { setCopyState('הייצוא לא הצליח. אפשר לנסות שוב.'); }
  };
  return <div className="knowledge-two-cols">
    <section className="knowledge-panel"><h2>לחזור ולהסביר</h2><p className="k-muted k-small">נסה להסביר בעל פה לפני פתיחת הפריט. אין צורך לכתוב תשובה.</p>
      {!due.length && <p className="knowledge-empty">אין חזרות שממתינות עכשיו. אפשר לקבוע חזרה מתוך כל פריט במפה.{next && ` החזרה הבאה: ${dateLabel(next.reviewDueAt!)}.`}</p>}
      {due.slice(0, 5).map(n => <div className="knowledge-card" key={n.id}><h3>{n.title}</h3><p className="k-muted">מה הרעיון המרכזי, ועל איזה מקור הוא נשען?</p>{revealed === n.id ? <><p>{n.summary || 'לא נשמר סיכום. בדוק את ההסבר שלך מול המקור.'}</p><p className="k-muted">{n.sourceRef || n.position}</p><div className="k-actions"><button className="k-button primary" disabled={busy} onClick={() => void perform(() => postJson(`/api/knowledge/nodes/${n.id}/review`, { remembered: true }))}>הצלחתי לשחזר</button><button className="k-button" disabled={busy} onClick={() => void perform(() => postJson(`/api/knowledge/nodes/${n.id}/review`, { remembered: false }))}>נחזור על זה שוב</button></div></> : <button className="k-button" onClick={() => setRevealed(n.id)}>הצג את ההסבר והמקור</button>}<button className="k-button" style={{ marginTop: 10 }} onClick={() => openNode(n.id)}>פתח במפה</button></div>)}
      {due.length > 5 && <p className="k-muted k-small">עוד {due.length - 5} פריטים ממתינים אחרי החזרות האלה.</p>}
    </section>
    <section className="knowledge-panel"><h2>כרטיסיות ל־Quizlet</h2><p className="k-muted k-small">ארמית, מהלך סוגיה, הלכה, תנ״ך ומושגים — עם שאלה ממוקדת ומראה מקום. {approved} כרטיסיות מוכנות לייצוא.</p><div className="k-actions" style={{ marginTop: 15 }}><button className="k-button primary" disabled={!data.nodes.length} onClick={create}><Plus size={14} />כרטיסייה חדשה</button><button className="k-button" disabled={!approved} onClick={() => void copy()}><Copy size={14} />העתק ל־Quizlet</button>{approved > 0 && <a className="k-button" href="/api/knowledge/quizlet.tsv" download><Download size={14} />הורד קובץ</a>}</div>
      <p className="k-muted k-small" style={{ marginTop: 12 }}>מייצאים רק כרטיסיות שסימנת כבדוקות. באתר Quizlet בוחרים יצירת סט ← Import, ומדביקים את הטקסט.</p>
      {copyState && <p role="status" className="k-small">{copyState}</p>}{exportText && <textarea readOnly aria-label="טקסט לייבוא ל־Quizlet" value={exportText} dir="auto" style={{ width: '100%', minHeight: 100, border: '1px solid var(--border)', marginTop: 10, padding: 10 }} />}
      {!data.cards.length && <p className="knowledge-empty">הכרטיסייה הראשונה יכולה לצאת מהרעיון או מהסוגיה שלמדת היום.</p>}
      {data.cards.map(c => <article className="knowledge-card" key={c.id}><div className="knowledge-badges"><span className="k-badge">{data.nodes.find(n => n.id === c.nodeId)?.title}</span><span className="k-badge">{c.approved ? 'נבדקה' : 'טיוטה'}</span></div><h3 style={{ marginTop: 8 }}>{c.question}</h3><p>{c.answer}</p><small>{c.sourceRef}</small><div className="k-actions"><button className="k-icon" aria-label="ערוך כרטיסייה" onClick={() => edit(c)}><Pencil size={14} /></button>{!c.approved && <button className="k-button" disabled={busy} onClick={() => void perform(() => postJson(`/api/knowledge/cards/${c.id}`, { ...c, approved: true }, 'PATCH'))}><Check size={13} />בדקתי מול המקור</button>}<button className="k-icon" aria-label="מחק כרטיסייה" disabled={busy} onClick={() => remove(c)}><Trash2 size={14} /></button></div></article>)}
    </section>
  </div>;
}
