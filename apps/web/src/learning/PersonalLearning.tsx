import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, CircleHelp, Clock3, Network, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { apiJson, postJson } from '../api';
import { go } from '../useRoute';
import { RoutineEditor } from './RoutineEditor';
import { flushNow, isOnline } from '../lib/progressStore';
import { openPlanItem } from '../plan/PlanBlocks';
import { onLearningChange } from '../lib/learningEvents';
import { confirmModal } from '../ui/dialogs';
import { notify, notifyError } from '../ui/notify';
import './personalLearning.css';

export interface LinkedRoutine {
  kind: 'track' | 'text'; id: number; key: string; title: string; done: number; total: number;
  percent: number; unit: string; active: boolean; eligible: boolean; finished: boolean; missingSource: boolean;
  target: string | null; nextLabel: string; undoTarget: string | null; undoLabel: string;
  next: { uid: string; title: string; kind: 'local' | 'catalog'; filename: string | null; url: string | null; done: boolean } | null;
}
export interface Routine {
  trackId?: number | null; textPlanId?: number | null; linked?: LinkedRoutine | null; pastSessions?: number;
  id: number; nodeId: number | null; title: string; instruction: string; minutes: number;
  position: string; cadence: 'daily' | 'study_days'; active: boolean; eligible: boolean;
  todayCount: number; totalCount: number; weekCount: number; lastCompletionId: number | null;
}
interface Snapshot { date: string; routines: Routine[]; weekCount?: number }

async function removeRoutine(item: Routine) {
  const ok = await confirmModal({
    title: 'מחיקת כרטיס לימוד',
    body: (
      <>
        <p>הכרטיס ״{item.title}״ יימחק לצמיתות מ״מה לומדים היום״.</p>
        {!!item.pastSessions && <p>גם {item.pastSessions} המפגשים שנשמרו בכרטיס יימחקו מההיסטוריה.</p>}
        {(item.linked || item.nodeId) && <p>המסלול ופריט הידע המקושרים יישארו ללא שינוי.</p>}
      </>
    ),
    confirmLabel: 'מחק כרטיס',
    danger: true,
  });
  if (!ok) return false;
  await apiJson(`/api/daily-routines/${item.id}`, { method: 'DELETE' });
  notify('כרטיס הלימוד נמחק');
  return true;
}

function RoutineDeleteButton({ item, refresh, disabled = false }: { item: Routine; refresh: () => Promise<void>; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy || disabled) return;
    setBusy(true);
    try { if (await removeRoutine(item)) await refresh(); }
    catch (e) { notifyError(e instanceof Error ? e.message : 'לא הצלחנו למחוק את הכרטיס'); }
    finally { setBusy(false); }
  };
  return <button type="button" className="routine-icon routine-delete" aria-label={`מחק ${item.title}`} title="מחק כרטיס" disabled={busy || disabled} onClick={() => void run()}><Trash2 size={15} aria-hidden="true" /></button>;
}

export function RoutineCard({ item, date, refresh }: { item: Routine; date: string; refresh: () => Promise<void> }) {
  const [nextPosition, setNextPosition] = useState('');
  const [editing, setEditing] = useState(false);
  const linked = item.linked;
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const perform = async (action: 'complete' | 'undo') => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (linked?.kind === 'track') { await flushNow(); if (!isOnline()) throw new Error('ההתקדמות בנגן עדיין לא נשמרה. נסה שוב כשהחיבור יחזור'); }
      await postJson(`/api/daily-routines/${item.id}/${action}`, action === 'undo'
        ? { date, completionId: item.lastCompletionId, requestId: crypto.randomUUID(), target: linked?.undoTarget }
        : { date, requestId: crypto.randomUUID(), extra: item.todayCount > 0, expectedCount: item.todayCount, nextPosition, target: linked?.target });
      if (action === 'complete') setNextPosition('');
      await refresh();
      notify(linked ? 'ההתקדמות במסלול עודכנה בכל התצוגות' : action === 'undo' ? 'המפגש האחרון בוטל' : 'הלימוד נשמר במעקב ובמפת הידע');
    } catch (e) { setError(e instanceof Error ? e.message : 'השמירה לא הצליחה'); await refresh(); }
    finally { lock.current = false; setBusy(false); }
  };
  return <article className={`routine-card ${item.todayCount ? 'is-done' : ''}`} aria-label={item.title}>
    <div className="routine-card-top"><span><Clock3 size={14} /> {item.minutes} דקות מתוכננות</span><div className="routine-card-top-actions"><button className="routine-icon" aria-label={`ערוך ${item.title}`} disabled={busy} onClick={() => setEditing(true)}><Pencil size={15} /></button><RoutineDeleteButton item={item} refresh={refresh} disabled={busy} /></div></div>
    <h3>{item.title}</h3><p className="routine-instruction">{item.instruction}</p>
    {linked && <div className="routine-link"><small>מסונכרן עם {linked.kind === 'track' ? 'מסלול שיעורים' : 'מסלול ספר'}</small><strong>{linked.title}</strong><progress value={linked.done} max={linked.total || 1} aria-label={`התקדמות במסלול ${linked.title}`} /><small>{linked.done} מתוך {linked.total} {linked.unit} · {linked.percent}%</small></div>}
    <div className="routine-position"><small>{linked ? 'החלק הבא ללימוד היום' : 'ממשיכים מכאן'}</small><p>{linked ? linked.finished ? 'המסלול הושלם' : linked.missingSource ? 'אין שיעורים זמינים במקור המסלול' : linked.nextLabel || 'אין כרגע חלק זמין' : item.position || 'בחר את המקום הנוכחי בספר או בשיעור'}</p></div>
    <p className="routine-count" aria-live="polite">{linked ? !linked.active ? 'המסלול מושהה או בארכיון' : item.todayCount > 0 ? `✓ ${item.todayCount} ${linked.unit} הושלמו היום במסלול` : linked.finished ? 'אפשר לבחור מסלול חדש בעריכה' : item.eligible ? 'מוכן להמשך במסלול' : 'היום מנוחה בכרטיס הזה' : <>{item.todayCount > 0 ? `✓ ${item.todayCount} מפגשים סומנו היום` : item.eligible ? 'מוכן ללימוד היום' : 'היום מנוחה בכרטיס הזה'} · {item.totalCount} בסך הכול</>}</p>
    {item.eligible && !linked && <details className="routine-next"><summary>שמירת מקום ההמשך (רשות)</summary><label>מאיפה להמשיך בפעם הבאה<input aria-label={`מקום ההמשך — ${item.title}`} value={nextPosition} maxLength={1000} onChange={e => setNextPosition(e.target.value)} placeholder="לדוגמה: מלכים א יג, פסוק ג" /></label><small>יישמר יחד עם סימון הלימוד, גם במפת הידע.</small></details>}
    {error && <p role="alert" className="routine-error">{error}</p>}
    <div className="routine-actions">
      {item.eligible && (!linked || !!linked.target) && <button disabled={busy} className={item.todayCount ? 'learning-secondary' : 'learning-primary'} onClick={() => void perform('complete')}>{item.todayCount ? <Plus size={15} /> : <Check size={15} />}{busy ? 'שומר…' : linked ? linked.kind === 'track' ? 'סיימתי את השיעור' : 'סיימתי את החלק' : item.todayCount ? 'למדתי עוד' : 'למדתי'}</button>}
      {(item.lastCompletionId || linked?.undoTarget) && <button disabled={busy} className="routine-icon" title={linked?.undoLabel || "ביטול המפגש האחרון"} aria-label={linked ? linked.undoLabel : `בטל מפגש אחרון — ${item.title}`} onClick={() => void perform('undo')}><RotateCcw size={16} /></button>}
      {linked?.next && <button className="learning-secondary" disabled={busy} onClick={() => openPlanItem({ ...linked.next!, trackId: linked.id })}>פתח שיעור</button>}
      {item.nodeId && <button className="routine-icon" aria-label={`פתח במפה — ${item.title}`} title="הספר וההבנה שלי במפה" onClick={() => go({ view: 'knowledge', nodeId: item.nodeId! })}><Network size={17} /></button>}
    </div>
    {editing && <RoutineEditor item={item} close={() => setEditing(false)} saved={refresh} />}
  </article>;
}

export function PersonalLearning() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<Routine | 'new' | null>(null);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    try { const result = await apiJson<Snapshot>('/api/daily-routines'); if (current === request.current) { setData(result); setError(''); } }
    catch (e) { if (current === request.current) setError(e instanceof Error ? e.message : 'לא הצלחנו לטעון את הלימוד האישי'); }
  }, []);
  useEffect(() => {
    const update = () => { void refresh(); };
    update(); window.addEventListener('focus', update);
    const unsubscribe = onLearningChange(update);
    const timer = window.setInterval(() => { if (!document.hidden) update(); }, 60_000);
    return () => { unsubscribe(); request.current++; window.removeEventListener('focus', update); window.clearInterval(timer); };
  }, [refresh]);
  const active = data?.routines.filter(r => r.active) ?? [];
  const today = active.filter(r => r.eligible);
  const done = today.filter(r => r.todayCount > 0).length;
  const minutes = today.reduce((sum, r) => sum + r.minutes, 0);
  const week = data?.weekCount ?? data?.routines.reduce((sum, r) => sum + r.weekCount, 0) ?? 0;
  const hasLinked = data?.routines.some(r => r.linked);
  return <section className="personal-learning" aria-labelledby="personal-learning-title">
    <header className="personal-heading"><div><p className="personal-eyebrow"><BookOpen size={15} /> סדר הלימוד האישי</p><h2 id="personal-learning-title">מה לומדים היום?</h2><p>{minutes} דקות מתוכננות · אפשר לפצל לאורך היום</p></div><div className="routine-actions"><button className="learning-secondary" onClick={() => setEditor('new')}><Plus size={16} /> הוסף לימוד</button><button className="routine-icon" aria-label="מדריך ללימוד היומי" title="איך משתמשים?" onClick={() => go({ view: 'help', topic: 'daily' })}><CircleHelp size={20} /></button></div></header>
    {error && <div role="alert" className="routine-error">{error} <button className="learning-secondary" onClick={() => void refresh()}>נסה שוב</button></div>}
    {!data ? <p role="status">טוען את סדר הלימוד…</p> : <>
      <div className="personal-progress"><div><strong>{done} מתוך {today.length}</strong><span>לימודים סומנו היום</span></div><progress value={done} max={today.length || 1} aria-label="השלמת סדר הלימוד היום" /><small>{week} {hasLinked ? 'השלמות ומפגשים' : 'מפגשים'} בשבעת הימים האחרונים</small></div>
      <div className="routine-grid">{active.map(item => <RoutineCard key={`${data.date}:${item.id}`} item={item} date={data.date} refresh={refresh} />)}</div>
      {!active.length && <p className="routine-empty">אין כרטיסים פעילים. אפשר להוסיף לימוד או להחזיר כרטיס מושהה.</p>}
      <p className="personal-note">בכרטיס מקושר, הסימון משלים את השיעור או החלק המוצג ומקדם את המסלול. אפשר להמשיך לחלק הבא באותו יום. בכרטיס חופשי ״למדתי״ שומר מפגש. לקישור מסלול קיים לחץ על העיפרון.</p>
      {data.routines.some(r => !r.active) && <details className="routine-paused"><summary>כרטיסים מושהים</summary><div className="routine-paused-list">{data.routines.filter(r => !r.active).map(r => <div className="routine-paused-item" key={r.id}><button className="learning-secondary" onClick={() => setEditor(r)}>{r.title} · עריכה והפעלה</button><RoutineDeleteButton item={r} refresh={refresh} /></div>)}</div></details>}
    </>}
    {editor && <RoutineEditor item={editor === 'new' ? null : editor} close={() => setEditor(null)} saved={refresh} />}
  </section>;
}
