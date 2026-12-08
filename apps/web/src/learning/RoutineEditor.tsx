import { useEffect, useState } from 'react';
import { apiJson, postJson } from '../api';
import { Editor } from '../knowledge/Editors';
import type { Routine } from './PersonalLearning';
import '../knowledge/knowledge.css';

type Options = {
  nodes: { id: number; title: string; position: string; trackId: number | null; textPlanId: number | null }[];
  tracks: { trackId: number; title: string; active: boolean; archived: boolean }[];
  plans: { planId: number; title: string; active: boolean }[];
};
export function RoutineEditor({ item, close, saved }: { item: Routine | null; close: () => void; saved: () => Promise<void> }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [loadError, setLoadError] = useState('');
  const [value, setValue] = useState({ title: item?.title ?? '', instruction: item?.instruction ?? '', minutes: item?.minutes ?? 15,
    nodeId: String(item?.nodeId ?? ''), position: item?.position ?? '', cadence: item?.cadence ?? 'daily', active: item?.active ?? true,
    link: item?.trackId ? `track:${item.trackId}` : item?.textPlanId ? `text:${item.textPlanId}` : '' });
  const load = async () => { try { setOptions(await apiJson<Options>('/api/knowledge')); setLoadError(''); } catch { setLoadError('לא הצלחנו לטעון את המסלולים. נסה שוב.'); } };
  useEffect(() => { void load(); }, []);
  const bindNode = (nodeId: string) => {
    const node = options?.nodes.find(n => String(n.id) === nodeId);
    setValue(v => ({ ...v, nodeId, ...(node ? { position: node.position, link: node.trackId ? `track:${node.trackId}` : node.textPlanId ? `text:${node.textPlanId}` : '' } : {}) }));
  };
  return <Editor title={item ? 'עריכת כרטיס לימוד' : 'כרטיס לימוד אישי חדש'} close={close} submit={async () => {
    if (!options) throw new Error('יש להמתין לטעינת המסלולים לפני השמירה');
    const [kind, id] = value.link.split(':');
    await postJson(item ? `/api/daily-routines/${item.id}` : '/api/daily-routines', { ...value, nodeId: value.nodeId ? Number(value.nodeId) : null,
      trackId: kind === 'track' ? Number(id) : null, textPlanId: kind === 'text' ? Number(id) : null,
      position: value.position !== (item?.position ?? '') ? value.position : undefined }, item ? 'PATCH' : 'POST');
    await saved();
  }}>
    <label>שם הלימוד<input autoFocus required maxLength={200} value={value.title} onChange={e => setValue(v => ({ ...v, title: e.target.value }))} /></label>
    <label>מה ללמוד בכל מפגש<textarea aria-label="מה ללמוד בכל מפגש" required maxLength={2000} rows={3} value={value.instruction} onChange={e => setValue(v => ({ ...v, instruction: e.target.value }))} /></label>
    <label>דקות מתוכננות<input type="number" required min={1} max={600} value={value.minutes} onChange={e => setValue(v => ({ ...v, minutes: Number(e.target.value) }))} /></label>
    {loadError && <p role="alert" className="k-error">{loadError} <button type="button" className="k-button" onClick={() => void load()}>נסה שוב</button></p>}
    {!options && !loadError && <p role="status">טוען מסלולים ופריטי ידע…</p>}
    <label>קישור למפת הידע<select disabled={!options} value={value.nodeId} onChange={e => bindNode(e.target.value)}><option value="">ללא פריט במפה</option>{options?.nodes.map(n => <option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
    <label>מסלול קיים לסנכרון<select disabled={!options} value={value.link} onChange={e => setValue(v => ({ ...v, link: e.target.value }))}>
      <option value="">לימוד חופשי — ללא מסלול</option>
      <optgroup label="מסלולי שיעורים">{options?.tracks.map(t => <option key={t.trackId} value={`track:${t.trackId}`}>{t.title}{t.archived ? ' (בארכיון)' : !t.active ? ' (מושהה)' : ''}</option>)}</optgroup>
      <optgroup label="מסלולי ספרים">{options?.plans.map(p => <option key={p.planId} value={`text:${p.planId}`}>{p.title}{!p.active ? ' (מושהה)' : ''}</option>)}</optgroup>
    </select></label>
    <p className="k-muted k-small">{value.link ? 'יוצג השיעור או החלק הבא. סימון כאן או במסלול מעדכן את אותה התקדמות, בלי לספור לימוד פעמיים.' : 'לימוד חופשי מתעד מפגשים ואת המקום שציינת.'} {value.nodeId && 'המסלול משותף עם פריט הידע במפה; שינוי הקישור כאן או במפה מתעדכן בשניהם.'}</p>
    {!value.link && <label>המקום הנוכחי בלימוד<input maxLength={1000} value={value.position} onChange={e => setValue(v => ({ ...v, position: e.target.value }))} /></label>}
    <label>באילו ימים<select value={value.cadence} onChange={e => setValue(v => ({ ...v, cadence: e.target.value as 'daily' | 'study_days' }))}><option value="daily">כל יום</option><option value="study_days">ללא שבת וחג</option></select></label>
    <label className="k-check"><input type="checkbox" checked={value.active} onChange={e => setValue(v => ({ ...v, active: e.target.checked }))} />כרטיס פעיל</label>
    <p className="k-muted k-small">אפשר להשהות כרטיס בלי למחוק את ההתקדמות. במסלול ספר נשמרים גם ימי הלימוד שנקבעו במסלול.</p>
  </Editor>;
}
