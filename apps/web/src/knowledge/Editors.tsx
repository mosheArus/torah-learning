import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { KIND, STAGE, UNDERSTANDING, RELATION, PROVENANCE, type KnowledgeSnapshot, type KnowledgeNode, type KnowledgeEdge, type KnowledgeCard } from './types';

export function Options({ values }: { values: Record<string, string> }) {
  return <>{Object.entries(values).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</>;
}

export function Editor({ title, children, close, submit, submitLabel = 'שמור', disabled = false }: { title: string; children: ReactNode; close: () => void; submit: () => Promise<void>; submitLabel?: string; disabled?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const el = dialog.current;
    el?.showModal();
    return () => { el?.close(); previous?.focus(); };
  }, []);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || disabled) return;
    setBusy(true); setError('');
    try { await submit(); close(); }
    catch (e) { setError(e instanceof Error ? e.message : 'השמירה לא הצליחה'); }
    finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="knowledge-dialog" aria-labelledby={heading} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={save}>
      <div className="knowledge-dialog-title"><h2 id={heading}>{title}</h2><button type="button" className="k-icon" aria-label="סגור" onClick={close} disabled={busy}><X size={19} /></button></div>
      <fieldset disabled={busy} className="knowledge-fields">{children}</fieldset>
      {error && <p role="alert" className="k-error">{error}</p>}
      <div className="knowledge-dialog-actions"><button className="k-button primary" disabled={busy || disabled}>{busy ? 'שומר…' : submitLabel}</button><button type="button" className="k-button" onClick={close} disabled={busy}>ביטול</button></div>
    </form>
  </dialog>;
}

export function NodeEditor({ node, data, close, save, initialKind = 'concept' }: {
  node?: KnowledgeNode; data: KnowledgeSnapshot; close: () => void;
  save: (input: unknown, id?: number) => Promise<void>; initialKind?: KnowledgeNode['kind'];
}) {
  const [value, setValue] = useState({ title: node?.title ?? '', kind: node?.kind ?? initialKind,
    domain: node?.domain ?? data.domains[0], stage: node?.stage ?? 'active',
    understanding: node?.understanding ?? 'unknown', summary: node?.summary ?? '',
    sourceRef: node?.sourceRef ?? '', sourceUrl: node?.sourceUrl ?? '', position: node?.position ?? '',
    questionStatus: node?.questionStatus ?? 'open',
    link: node?.textPlanId ? `text:${node.textPlanId}` : node?.trackId ? `track:${node.trackId}` : '',
  });
  const field = (key: keyof typeof value, next: string) => setValue(v => ({ ...v, [key]: next }));
  return <Editor title={node ? 'עריכת פריט במפה' : 'פריט חדש במפה'} close={close} submit={async () => {
    const [type, key] = value.link.split(':');
    await save({ ...value, textPlanId: type === 'text' ? Number(key) : null, trackId: type === 'track' ? Number(key) : null }, node?.id);
  }}>
    <label>שם הפריט<input required maxLength={250} autoFocus value={value.title} onChange={e => field('title', e.target.value)} placeholder="ספר, רעיון, סוגיה או שאלה…" /></label>
    <div className="k-form-row"><label>סוג<select value={value.kind} onChange={e => field('kind', e.target.value)}><Options values={KIND} /></select></label><label>תחום<select value={value.domain} onChange={e => field('domain', e.target.value)}>{data.domains.map(d => <option key={d}>{d}</option>)}</select></label></div>
    <div className="k-form-row"><label>מקום בתוכנית<select value={value.stage} onChange={e => field('stage', e.target.value)}><Options values={STAGE} /></select></label><label>ההבנה שלי<select value={value.understanding} onChange={e => field('understanding', e.target.value)}><Options values={UNDERSTANDING} /></select></label></div>
    {value.kind === 'question' && <label>מצב השאלה<select value={value.questionStatus} onChange={e => field('questionStatus', e.target.value)}><option value="open">פתוחה</option><option value="resolved">התבררה</option></select></label>}
    <label>איפה אני בלימוד<input maxLength={1000} value={value.position} onChange={e => field('position', e.target.value)} placeholder="למשל: חולין קכד ע״א, או שיעור 7" /></label>
    <label>מה הבנתי / מה אני רוצה לברר <span className="k-muted">— אפשר להשאיר ריק</span><textarea aria-label="מה הבנתי / מה אני רוצה לברר" rows={4} maxLength={12000} value={value.summary} onChange={e => field('summary', e.target.value)} placeholder="גם משפט או שאלה מספיקים" /></label>
    <label>מראה מקום<input maxLength={2000} value={value.sourceRef} onChange={e => field('sourceRef', e.target.value)} placeholder="ספר, פרק, דף / שיעור ודקה" /></label>
    <label>קישור למקור<input type="url" maxLength={2000} dir="auto" value={value.sourceUrl} onChange={e => field('sourceUrl', e.target.value)} placeholder="https://…" /></label>
    <label>קישור להתקדמות במסלול קיים<select value={value.link} onChange={e => field('link', e.target.value)}><option value="">ללא מסלול מקושר</option><optgroup label="מסלולי ספר">{data.plans.map(p => <option key={p.planId} value={`text:${p.planId}`}>{p.title}</option>)}</optgroup><optgroup label="מסלולי שיעורים">{data.tracks.map(t => <option key={t.trackId} value={`track:${t.trackId}`}>{t.title}</option>)}</optgroup></select></label>
    <p className="k-muted k-small">ההתקדמות תתעדכן מהמסלול. את ההבנה שלך אפשר לעדכן בנפרד, גם בלי לכתוב סיכום.</p>
  </Editor>;
}

export function EdgeEditor({ edge, from, data, close, save }: { edge?: KnowledgeEdge; from?: number; data: KnowledgeSnapshot; close: () => void; save: (input: unknown, id?: number) => Promise<void> }) {
  const [value, setValue] = useState({ fromId: edge?.fromId ?? from ?? data.nodes[0]?.id ?? 0,
    toId: edge?.toId ?? 0, relation: edge?.relation ?? 'parallel', provenance: edge?.provenance ?? 'suggestion',
    explanation: edge?.explanation ?? '', sourceRef: edge?.sourceRef ?? '' });
  return <Editor title={edge ? 'עריכת קשר' : 'קשר בין מקורות ורעיונות'} close={close} submit={() => save(value, edge?.id)}>
    <label>מהפריט<select value={value.fromId} onChange={e => setValue(v => ({ ...v, fromId: Number(e.target.value) }))}>{data.nodes.map(n => <option value={n.id} key={n.id}>{n.title}</option>)}</select></label>
    <label>אל הפריט<select required value={value.toId || ''} onChange={e => setValue(v => ({ ...v, toId: Number(e.target.value) }))}><option value="">בחר פריט לקישור</option>{data.nodes.filter(n => n.id !== value.fromId).map(n => <option value={n.id} key={n.id}>{n.title}</option>)}</select></label>
    <div className="k-form-row"><label>סוג הקשר<select value={value.relation} onChange={e => setValue(v => ({ ...v, relation: e.target.value as KnowledgeEdge['relation'] }))}><Options values={RELATION} /></select></label><label>על מה הוא מבוסס?<select value={value.provenance} onChange={e => setValue(v => ({ ...v, provenance: e.target.value as KnowledgeEdge['provenance'] }))}><Options values={PROVENANCE} /></select></label></div>
    <label>מה בדיוק הקשר?<textarea aria-label="מה בדיוק הקשר?" required rows={3} maxLength={6000} value={value.explanation} onChange={e => setValue(v => ({ ...v, explanation: e.target.value }))} placeholder="מה משותף, מה שונה, או מה הקטע האחד עוזר להבין בשני?" /></label>
    <label>מראה מקום<input required={value.provenance === 'source'} maxLength={2000} value={value.sourceRef} onChange={e => setValue(v => ({ ...v, sourceRef: e.target.value }))} placeholder="היכן אפשר לבדוק את הקשר?" /></label>
  </Editor>;
}

export function CardEditor({ card, node, data, close, save }: { card?: KnowledgeCard; node?: KnowledgeNode; data: KnowledgeSnapshot; close: () => void; save: (input: unknown, id?: number) => Promise<void> }) {
  const [value, setValue] = useState({ nodeId: card?.nodeId ?? node?.id ?? data.nodes[0]?.id ?? 0,
    question: card?.question ?? (node?.summary ? `מה הבנתי בנושא ${node.title}?` : ''), answer: card?.answer ?? node?.summary ?? '', sourceRef: card?.sourceRef ?? node?.sourceRef ?? '', approved: card?.approved ?? false });
  return <Editor title={card ? 'עריכת כרטיסייה' : 'כרטיסייה ל־Quizlet'} close={close} submit={() => save(value, card?.id)}>
    <label>קשורה לפריט<select required value={value.nodeId || ''} onChange={e => setValue(v => ({ ...v, nodeId: Number(e.target.value), approved: false }))}><option value="">בחר פריט</option>{data.nodes.map(n => <option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
    <label>שאלה<input required maxLength={2000} value={value.question} onChange={e => setValue(v => ({ ...v, question: e.target.value, approved: false }))} placeholder="שאלה אחת ממוקדת מתוך מה שלמדת" /></label>
    <label>תשובה<textarea aria-label="תשובה" required rows={4} maxLength={6000} value={value.answer} onChange={e => setValue(v => ({ ...v, answer: e.target.value, approved: false }))} /></label>
    <label>מראה מקום<input required maxLength={2000} value={value.sourceRef} onChange={e => setValue(v => ({ ...v, sourceRef: e.target.value, approved: false }))} /></label>
    <label className="k-check"><input type="checkbox" checked={value.approved} onChange={e => setValue(v => ({ ...v, approved: e.target.checked }))} />בדקתי את הכרטיסייה מול המקור והיא מוכנה לייצוא</label>
  </Editor>;
}
