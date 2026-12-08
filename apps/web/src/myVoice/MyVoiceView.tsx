import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft, BookOpen, ChevronDown, Clock3, Download, Footprints, History, Lightbulb,
  MessageCircleQuestion, Pencil, PenLine, Plus, Quote, Sparkles, Trash2, UserRound, X,
} from "lucide-react";
import {
  apiJson, postJson, type VoiceCreation, type VoiceDirection, type VoiceDomain, type VoiceEntry,
  type VoiceEntryType, type VoicePractice, type VoiceQuestion, type VoiceQuestionStatus, type VoiceWeeklyReflection,
} from "../api";
import { confirmModal } from "../ui/dialogs";
import { attempt } from "../ui/notify";
import { getRoute } from "../useRoute";
import {
  CREATION_KINDS, CREATION_STAGES, DOMAINS, ENTRY_TYPES, formatVoiceDate, QUESTION_STATUSES,
  useVoiceData, WRITING_PROMPTS,
} from "./voiceData";

type Tab = "overview" | "entries" | "questions" | "work" | "timeline";
type ModalState =
  | { kind: "entry"; item?: VoiceEntry; questionId?: number; sourceUid?: string | null; sourceTitle?: string }
  | { kind: "question"; item?: VoiceQuestion }
  | { kind: "practice"; item?: VoicePractice; entryId?: number; questionId?: number }
  | { kind: "creation"; item?: VoiceCreation; entryId?: number; questionId?: number }
  | { kind: "direction"; item: VoiceDirection | null }
  | { kind: "weekly"; item?: VoiceWeeklyReflection }
  | null;

const INPUT = "w-full rounded-lg border border-(--border) bg-(--field-background) px-3 py-2.5 text-[14px] text-(--field-foreground) outline-none placeholder:text-(--field-placeholder) focus:border-(--focus)";
const LABEL = "flex flex-col gap-1.5 text-[13px] font-medium";
const SECONDARY = "rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-[13px] transition-colors hover:bg-(--surface-secondary) focus-visible:outline-2 focus-visible:outline-(--focus)";
const PRIMARY = "rounded-lg border border-(--accent) bg-(--accent) px-4 py-2 text-[13px] font-medium text-(--accent-foreground) transition-opacity hover:opacity-85 disabled:opacity-45";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className={LABEL}><span>{label}</span>{children}{hint && <span className="font-normal text-[11.5px] text-(--muted)">{hint}</span>}</label>;
}

function VoiceDialog({ title, intro, onClose, children }: { title: string; intro?: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="voice-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="voice-dialog-title" className="voice-dialog">
        <header className="flex items-start justify-between gap-4 border-b border-(--separator) px-5 py-4">
          <div><h2 id="voice-dialog-title" className="text-[23px] font-semibold">{title}</h2>{intro && <p className="mt-1 text-[13px] text-(--muted)">{intro}</p>}</div>
          <button type="button" onClick={onClose} aria-label="סגור" className="rounded-md p-1.5 text-(--muted) hover:bg-(--surface-secondary)"><X size={18} /></button>
        </header>
        <div className="max-h-[min(74vh,760px)] overflow-y-auto p-5">{children}</div>
      </section>
    </div>
  );
}

function FormFooter({ saving, onClose, label = "שמור" }: { saving: boolean; onClose: () => void; label?: string }) {
  return <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className={SECONDARY}>ביטול</button><button type="submit" disabled={saving} className={PRIMARY}>{saving ? "שומר…" : label}</button></div>;
}

function EntryForm({ modal, questions, creations, onClose, onSaved }: {
  modal: Extract<NonNullable<ModalState>, { kind: "entry" }>;
  questions: VoiceQuestion[];
  creations: VoiceCreation[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const item = modal.item;
  const [content, setContent] = useState(item?.content ?? "");
  const [entryType, setEntryType] = useState<VoiceEntryType | "">(item?.entryType ?? "");
  const [domains, setDomains] = useState<VoiceDomain[]>(item?.domains ?? []);
  const [questionId, setQuestionId] = useState(String(item?.questionId ?? modal.questionId ?? ""));
  const [creationId, setCreationId] = useState(String(item?.creationLinks[0]?.creationId ?? ""));
  const [sourceKind, setSourceKind] = useState(item?.sourceKind ?? (modal.sourceUid ? "lesson" : ""));
  const [sourceLabel, setSourceLabel] = useState(item?.sourceLabel ?? modal.sourceTitle ?? "");
  const [sourceRef, setSourceRef] = useState(item?.sourceRef ?? "");
  const [sourceExcerpt, setSourceExcerpt] = useState(item?.sourceExcerpt ?? "");
  const [sourceUnderstanding, setSourceUnderstanding] = useState(item?.sourceUnderstanding ?? "");
  const [personalIdea, setPersonalIdea] = useState(item?.personalIdea ?? "");
  const [expanded, setExpanded] = useState(Boolean(item || modal.sourceUid || modal.questionId));
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!content.trim() || saving) return;
    setSaving(true);
    await attempt(async () => {
      const payload = {
        content, entryType: entryType || null, domains, questionId: questionId ? Number(questionId) : null,
        creationIds: creationId ? [Number(creationId)] : [],
        sourceKind: sourceKind || null, lessonUid: item?.lessonUid ?? modal.sourceUid ?? null, sourceLabel,
        sourceRef, sourceExcerpt, sourceUnderstanding, personalIdea,
      };
      if (item) await postJson(`/api/my-voice/entries/${item.entryId}`, payload, "PATCH");
      else await postJson("/api/my-voice/entries", payload);
      await onSaved();
      onClose();
    }, item ? "הרשומה עודכנה, והניסוח הקודם נשמר" : "הרשומה נשמרה בקול שלי");
    setSaving(false);
  };
  return (
    <form onSubmit={(event) => void submit(event)}>
      <div className="mb-3 flex flex-wrap gap-1.5" aria-label="שאלות כתיבה לבחירה">
        {WRITING_PROMPTS.map((prompt) => <button key={prompt} type="button" onClick={() => { if (!content) setContent(`${prompt}\n`); }} className="voice-prompt-chip">{prompt}</button>)}
      </div>
      <Field label="מה פגש אותי כאן?" hint="זה השדה היחיד שחובה למלא. מותר למחשבה להיות חלקית.">
        <textarea autoFocus required rows={5} maxLength={20000} value={content} onChange={(event) => setContent(event.target.value)} className={INPUT} placeholder="שאלה, משפט, קושי או הבנה שאני רוצה לשמור…" />
      </Field>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="mt-4 flex items-center gap-2 text-[13px] font-medium text-(--link)">
        <ChevronDown size={16} className={expanded ? "rotate-180 transition-transform" : "transition-transform"} /> פרטים וקשרים — לא חובה
      </button>
      {expanded && <div className="mt-4 grid gap-4">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="סוג הרשומה"><select value={entryType} onChange={(event) => setEntryType(event.target.value as VoiceEntryType | "")} className={INPUT}><option value="">לא בחרתי</option>{Object.entries(ENTRY_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="שאלה חיה"><select value={questionId} onChange={(event) => setQuestionId(event.target.value)} className={INPUT}><option value="">בלי קישור לשאלה</option>{questions.map((q) => <option key={q.questionId} value={q.questionId}>{q.wording}</option>)}</select></Field>
          <Field label="פרויקט יצירה"><select value={creationId} onChange={(event) => setCreationId(event.target.value)} className={INPUT}><option value="">בלי קישור ליצירה</option>{creations.map((creation) => <option key={creation.creationId} value={creation.creationId}>{creation.title}</option>)}</select></Field>
        </div>
        <fieldset><legend className="mb-2 text-[13px] font-medium">תחומים — אפשר לבחור יותר מאחד</legend><div className="flex flex-wrap gap-2">{Object.entries(DOMAINS).map(([value, label]) => <label key={value} className="voice-check-chip"><input type="checkbox" checked={domains.includes(value as VoiceDomain)} onChange={() => setDomains((current) => current.includes(value as VoiceDomain) ? current.filter((d) => d !== value) : [...current, value as VoiceDomain])} /> {label}</label>)}</div></fieldset>
        {modal.sourceUid && <div className="rounded-lg border border-(--border) bg-(--surface-secondary) p-3 text-[13px]"><BookOpen size={16} className="me-2 inline text-(--progress-fill)" />מקושר לפריט הלימוד: <strong>{modal.sourceTitle}</strong>. הקישור נשמר למקור הקיים, בלי להעתיק אותו.</div>}
        {!modal.sourceUid && !item?.lessonUid && <div className="grid gap-4 md:grid-cols-2"><Field label="מאיפה הרשומה נולדה?"><select value={sourceKind} onChange={(event) => setSourceKind(event.target.value as typeof sourceKind)} className={INPUT}><option value="">לא צוין</option><option value="work">עבודה</option><option value="conversation">שיחה</option><option value="prayer">תפילה</option><option value="relationship">מערכת יחסים</option><option value="life_event">אירוע בחיים</option><option value="other">אחר</option></select></Field><Field label="תיאור קצר של המקור או האירוע"><input value={sourceLabel} onChange={(event) => setSourceLabel(event.target.value)} className={INPUT} /></Field></div>}
        <Field label="מראה מקום או קישור"><input value={sourceRef} onChange={(event) => setSourceRef(event.target.value)} className={INPUT} placeholder="למשל: פרק, דף, זמן בשיעור או קישור" /></Field>
        <div className="voice-source-separation">
          <p className="col-span-full flex items-center gap-2 text-[13px] font-semibold"><Quote size={16} /> להבחין בין המקור לבין מה שהתעורר בי</p>
          <Field label="דברי המקור" hint="רק נוסח שסופק או ציטוט שבדקת"><textarea rows={2} value={sourceExcerpt} onChange={(event) => setSourceExcerpt(event.target.value)} className={INPUT} /></Field>
          <Field label="ההבנה שלי"><textarea rows={2} value={sourceUnderstanding} onChange={(event) => setSourceUnderstanding(event.target.value)} className={INPUT} /></Field>
          <Field label="הרעיון האישי שהתעורר בי"><textarea rows={2} value={personalIdea} onChange={(event) => setPersonalIdea(event.target.value)} className={INPUT} /></Field>
        </div>
      </div>}
      <FormFooter saving={saving} onClose={onClose} label={item ? "שמור ניסוח חדש" : "שמור רשומה"} />
    </form>
  );
}

function QuestionForm({ item, onClose, onSaved }: { item?: VoiceQuestion; onClose: () => void; onSaved: () => Promise<void> }) {
  const [wording, setWording] = useState(item?.wording ?? "");
  const [status, setStatus] = useState<VoiceQuestionStatus>(item?.status ?? "open");
  const [initialThought, setInitialThought] = useState(item?.initialThought ?? "");
  const [encountered, setEncountered] = useState(item?.encountered ?? "");
  const [currentUnderstanding, setCurrentUnderstanding] = useState(item?.currentUnderstanding ?? "");
  const [stillUnclear, setStillUnclear] = useState(item?.stillUnclear ?? "");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!wording.trim() || saving) return; setSaving(true);
    await attempt(async () => {
      const payload = { wording, status, initialThought, encountered, currentUnderstanding, stillUnclear };
      if (item) await postJson(`/api/my-voice/questions/${item.questionId}`, payload, "PATCH"); else await postJson("/api/my-voice/questions", payload);
      await onSaved(); onClose();
    }, item ? "השאלה עודכנה בלי לאבד את הניסוח הקודם" : "השאלה נשמרה כבירור חי");
    setSaving(false);
  };
  return <form onSubmit={(event) => void submit(event)} className="grid gap-4">
    <Field label="השאלה"><textarea autoFocus required rows={3} value={wording} onChange={(event) => setWording(event.target.value)} className={INPUT} placeholder="מה באמת מעסיק אותי כאן?" /></Field>
    <Field label="מצב"><select value={status} onChange={(event) => setStatus(event.target.value as VoiceQuestionStatus)} className={INPUT}>{Object.entries(QUESTION_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <Field label="כך חשבתי בתחילה"><textarea rows={2} value={initialThought} onChange={(event) => setInitialThought(event.target.value)} className={INPUT} /></Field>
    <Field label="זה מה שפגשתי בדרך"><textarea rows={2} value={encountered} onChange={(event) => setEncountered(event.target.value)} className={INPUT} /></Field>
    <Field label="כך אני מבין כרגע"><textarea rows={2} value={currentUnderstanding} onChange={(event) => setCurrentUnderstanding(event.target.value)} className={INPUT} /></Field>
    <Field label="זה מה שעוד לא ברור לי"><textarea rows={2} value={stillUnclear} onChange={(event) => setStillUnclear(event.target.value)} className={INPUT} /></Field>
    <FormFooter saving={saving} onClose={onClose} label={item ? "עדכן ושמור היסטוריה" : "צור שאלה חיה"} />
  </form>;
}

function PracticeForm({ modal, questions, onClose, onSaved }: {
  modal: Extract<NonNullable<ModalState>, { kind: "practice" }>; questions: VoiceQuestion[]; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const item = modal.item;
  const [title, setTitle] = useState(item?.title ?? "");
  const [reason, setReason] = useState(item?.reason ?? "");
  const [reviewOn, setReviewOn] = useState(item?.reviewOn ?? "");
  const [reflection, setReflection] = useState(item?.reflection ?? "");
  const [questionId, setQuestionId] = useState(String(item?.questionId ?? modal.questionId ?? ""));
  const [status, setStatus] = useState(item?.status ?? "trying");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!title.trim() || saving) return; setSaving(true);
    await attempt(async () => {
      const payload = { title, reason, reviewOn: reviewOn || null, reflection, status, entryId: item?.entryId ?? modal.entryId ?? null, questionId: questionId ? Number(questionId) : null };
      if (item) await postJson(`/api/my-voice/practices/${item.practiceId}`, payload, "PATCH"); else await postJson("/api/my-voice/practices", payload);
      await onSaved(); onClose();
    }, item ? "הצעד והלמידה ממנו נשמרו" : "הצעד המעשי נשמר"); setSaving(false);
  };
  return <form onSubmit={(event) => void submit(event)} className="grid gap-4">
    <Field label="פעולה קטנה שבחרתי לנסות"><input autoFocus required value={title} onChange={(event) => setTitle(event.target.value)} className={INPUT} /></Field>
    <Field label="מדוע בחרתי בה?"><textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} className={INPUT} /></Field>
    <div className="grid gap-4 md:grid-cols-2"><Field label="מתי ארצה לחזור ולבדוק?"><input type="date" value={reviewOn} onChange={(event) => setReviewOn(event.target.value)} className={INPUT} /></Field><Field label="שאלה קשורה"><select value={questionId} onChange={(event) => setQuestionId(event.target.value)} className={INPUT}><option value="">ללא</option>{questions.map((q) => <option value={q.questionId} key={q.questionId}>{q.wording}</option>)}</select></Field></div>
    {item && <><Field label="מה קרה ומה למדתי?" hint="לא ציון של הצלחה או כישלון — תיעוד של מה שהתרחש."><textarea rows={4} value={reflection} onChange={(event) => setReflection(event.target.value)} className={INPUT} /></Field><Field label="מצב"><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className={INPUT}><option value="trying">מנסה</option><option value="reflected">חזרתי והתבוננתי</option><option value="paused">מונח לעת עתה</option></select></Field></>}
    <FormFooter saving={saving} onClose={onClose} label={item ? "שמור את מה שלמדתי" : "שמור צעד"} />
  </form>;
}

function CreationForm({ modal, questions, onClose, onSaved }: {
  modal: Extract<NonNullable<ModalState>, { kind: "creation" }>; questions: VoiceQuestion[]; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const item = modal.item;
  const [title, setTitle] = useState(item?.title ?? "");
  const [kind, setKind] = useState(item?.kind ?? "paragraph");
  const [stage, setStage] = useState(item?.stage ?? "seed");
  const [body, setBody] = useState(item?.body ?? "");
  const [questionId, setQuestionId] = useState(String(item?.questionId ?? modal.questionId ?? ""));
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!title.trim() || saving) return; setSaving(true);
    await attempt(async () => {
      const payload = { title, kind, stage, body, entryId: item?.entryId ?? modal.entryId ?? null, questionId: questionId ? Number(questionId) : null };
      if (item) await postJson(`/api/my-voice/creations/${item.creationId}`, payload, "PATCH"); else await postJson("/api/my-voice/creations", payload);
      await onSaved(); onClose();
    }, item ? "הטיוטה עודכנה" : "נפתח מקום ליצירה"); setSaving(false);
  };
  return <form onSubmit={(event) => void submit(event)} className="grid gap-4">
    <Field label="שם זמני"><input autoFocus required value={title} onChange={(event) => setTitle(event.target.value)} className={INPUT} placeholder="גם שם חלקי מספיק" /></Field>
    <div className="grid gap-4 md:grid-cols-2"><Field label="מה מתהווה כאן?"><select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)} className={INPUT}>{Object.entries(CREATION_KINDS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field><Field label="שלב"><select value={stage} onChange={(event) => setStage(event.target.value as typeof stage)} className={INPUT}>{Object.entries(CREATION_STAGES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field></div>
    <Field label="תוכן"><textarea rows={8} value={body} onChange={(event) => setBody(event.target.value)} className={INPUT} placeholder="מחשבה ראשונית, ראשי פרקים או טיוטה…" /></Field>
    <Field label="שאלה שממנה צמחה"><select value={questionId} onChange={(event) => setQuestionId(event.target.value)} className={INPUT}><option value="">ללא</option>{questions.map((q) => <option value={q.questionId} key={q.questionId}>{q.wording}</option>)}</select></Field>
    <p className="text-[12px] text-(--muted)">״מוכן להוצאה״ הוא סימון שלך בלבד. בגרסה הזו אין פרסום או שיתוף ציבורי.</p>
    <FormFooter saving={saving} onClose={onClose} label={item ? "שמור טיוטה" : "פתח יצירה"} />
  </form>;
}

function DirectionForm({ item, onClose, onSaved }: { item: VoiceDirection | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [becomeText, setBecomeText] = useState(item?.becomeText ?? "");
  const [clarifyText, setClarifyText] = useState(item?.clarifyText ?? "");
  const [giveText, setGiveText] = useState(item?.giveText ?? "");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => { event.preventDefault(); setSaving(true); await attempt(async () => { await postJson("/api/my-voice/direction", { becomeText, clarifyText, giveText }, "PUT"); await onSaved(); onClose(); }, "הכיוון הנוכחי נשמר כגרסה חדשה"); setSaving(false); };
  return <form onSubmit={(event) => void submit(event)} className="grid gap-4">
    <p className="rounded-lg bg-(--surface-secondary) p-3 text-[13px] text-(--muted)">זהו ניסוח זמני ומתפתח, לא הגדרה סופית שלך. כל שינוי נשמר כדי שאפשר יהיה לראות את הדרך.</p>
    <Field label="איזה אדם אני מבקש להיות?"><textarea autoFocus rows={3} value={becomeText} onChange={(event) => setBecomeText(event.target.value)} className={INPUT} /></Field>
    <Field label="מה חשוב לי לברר?"><textarea rows={3} value={clarifyText} onChange={(event) => setClarifyText(event.target.value)} className={INPUT} /></Field>
    <Field label="מה הייתי רוצה לתת לאחרים?"><textarea rows={3} value={giveText} onChange={(event) => setGiveText(event.target.value)} className={INPUT} /></Field>
    <FormFooter saving={saving} onClose={onClose} label="שמור כיוון נוכחי" />
  </form>;
}

function sundayOf(date = new Date()) {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
}

function WeeklyForm({ item, onClose, onSaved }: { item?: VoiceWeeklyReflection; onClose: () => void; onSaved: () => Promise<void> }) {
  const [weekOf, setWeekOf] = useState(item?.weekOf ?? sundayOf());
  const [occupiedMe, setOccupiedMe] = useState(item?.occupiedMe ?? "");
  const [changedText, setChangedText] = useState(item?.changedText ?? "");
  const [metLife, setMetLife] = useState(item?.metLife ?? "");
  const [continueText, setContinueText] = useState(item?.continueText ?? "");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => { event.preventDefault(); setSaving(true); await attempt(async () => { await postJson("/api/my-voice/weekly", { weekOf, occupiedMe, changedText, metLife, continueText }, "PUT"); await onSaved(); onClose(); }, "ההתבוננות השבועית נשמרה"); setSaving(false); };
  return <form onSubmit={(event) => void submit(event)} className="grid gap-4">
    <Field label="השבוע שמתחיל ב־"><input type="date" required value={weekOf} onChange={(event) => setWeekOf(event.target.value)} className={INPUT} /></Field>
    <Field label="מה העסיק אותי?"><textarea autoFocus rows={2} value={occupiedMe} onChange={(event) => setOccupiedMe(event.target.value)} className={INPUT} /></Field>
    <Field label="מה התחדש או השתנה?"><textarea rows={2} value={changedText} onChange={(event) => setChangedText(event.target.value)} className={INPUT} /></Field>
    <Field label="מה פגש את החיים?"><textarea rows={2} value={metLife} onChange={(event) => setMetLife(event.target.value)} className={INPUT} /></Field>
    <Field label="מה אני מבקש להמשיך לברר?"><textarea rows={2} value={continueText} onChange={(event) => setContinueText(event.target.value)} className={INPUT} /></Field>
    <p className="text-[12px] text-(--muted)">אין רצף ימים ואין ציון. גם שבוע של הקשבה ולימוד בלי כתיבה הוא חלק מהדרך.</p>
    <FormFooter saving={saving} onClose={onClose} label="שמור התבוננות" />
  </form>;
}

function EmptyVoice({ children, action, onPress }: { children: ReactNode; action: string; onPress: () => void }) {
  return <div className="voice-empty"><Sparkles size={24} /><p>{children}</p><button type="button" onClick={onPress} className={PRIMARY}>{action}</button></div>;
}

function CardActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return <span className="flex gap-1"><button type="button" onClick={onEdit} aria-label="ערוך" title="ערוך" className="voice-icon-button"><Pencil size={15} /></button><button type="button" onClick={onDelete} aria-label="מחק" title="מחק" className="voice-icon-button hover:text-(--danger)"><Trash2 size={15} /></button></span>;
}

function DirectionCard({ direction, history, onEdit }: { direction: VoiceDirection | null; history: (VoiceDirection & { versionId: number })[]; onEdit: () => void }) {
  const [showHistory, setShowHistory] = useState(false);
  return <section className="voice-direction-card">
    <div className="mb-4 flex items-start justify-between gap-4"><div><p className="text-[12px] font-medium text-(--progress-fill)">ניסוח זמני ומתפתח</p><h2 className="mt-1 text-[22px] font-semibold">הכיוון שלי כרגע</h2></div><button type="button" onClick={onEdit} className={SECONDARY}>{direction ? "עריכה" : "ניסוח ראשון"}</button></div>
    {!direction ? <p className="text-[14px] leading-relaxed text-(--muted)">אפשר לכתוב במשפטים קצרים איזה אדם אני מבקש להיות, מה חשוב לי לברר ומה הייתי רוצה לתת.</p> : <div className="grid gap-3 md:grid-cols-3"><DirectionItem label="איזה אדם אני מבקש להיות?" text={direction.becomeText} /><DirectionItem label="מה חשוב לי לברר?" text={direction.clarifyText} /><DirectionItem label="מה הייתי רוצה לתת לאחרים?" text={direction.giveText} /></div>}
    {history.length > 1 && <><button type="button" onClick={() => setShowHistory(!showHistory)} className="mt-4 flex items-center gap-2 text-[12.5px] text-(--link)"><History size={15} />{showHistory ? "הסתר גרסאות" : `ראה ${history.length - 1} גרסאות קודמות`}</button>{showHistory && <div className="mt-3 space-y-2 border-t border-(--separator) pt-3">{history.slice(1).map((version) => <div key={version.versionId} className="rounded-lg bg-(--surface-secondary) p-3 text-[12.5px]"><span className="mb-1 block text-(--muted)">{formatVoiceDate(version.createdAt)}</span><span>{[version.becomeText, version.clarifyText, version.giveText].filter(Boolean).join(" · ") || "נשמרה גרסה ריקה"}</span></div>)}</div>}</>}
  </section>;
}

function DirectionItem({ label, text }: { label: string; text: string }) {
  return <div><span className="block text-[11.5px] font-medium text-(--muted)">{label}</span><p className="mt-1 text-[13.5px] leading-relaxed whitespace-pre-wrap">{text || "עדיין לא נוסח"}</p></div>;
}

function Overview({ data, setModal, setTab, selectQuestion }: {
  data: NonNullable<ReturnType<typeof useVoiceData>["data"]>;
  setModal: (modal: ModalState) => void;
  setTab: (tab: Tab) => void;
  selectQuestion: (id: number) => void;
}) {
  const featured = data.featured;
  return <div className="space-y-5">
    <DirectionCard direction={data.direction} history={data.directionHistory} onEdit={() => setModal({ kind: "direction", item: data.direction })} />
    <section><div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-[20px] font-semibold">תמונת הדרך שלי</h2><button type="button" onClick={() => setModal({ kind: "entry" })} className={PRIMARY}><Plus size={15} className="me-1 inline" />רשומה מהירה</button></div>
      <div className="grid gap-3 md:grid-cols-2">
        <PathCard icon={<MessageCircleQuestion size={19} />} title="שאלה שמעסיקה אותי עכשיו" text={featured.question?.wording} empty="אפשר להתחיל משאלה שלא צריך לפתור מיד" onClick={featured.question ? () => selectQuestion(featured.question!.questionId) : () => setModal({ kind: "question" })} />
        <PathCard icon={<Lightbulb size={19} />} title="הבנה שאני רוצה לזכור" text={featured.entry?.content} empty="משפט אחד מספיק" onClick={() => featured.entry ? setTab("entries") : setModal({ kind: "entry" })} />
        <PathCard icon={<Footprints size={19} />} title="צעד שבחרתי לנסות" text={featured.practice?.title} empty="אין חובה להפוך כל הבנה למשימה" onClick={() => featured.practice ? setTab("work") : setModal({ kind: "practice" })} />
        <PathCard icon={<PenLine size={19} />} title="יצירה שנמצאת בתהליך" text={featured.creation?.title} empty="רעיון יכול להישאר זרע" onClick={() => featured.creation ? setTab("work") : setModal({ kind: "creation" })} />
      </div>
    </section>
    <section className="voice-panel"><div className="mb-3 flex items-center justify-between gap-4"><div><h2 className="text-[19px] font-semibold">סימנים בדרך</h2><p className="mt-1 text-[12.5px] text-(--muted)">עובדות על מה שהתפתח — לא ציון לאישיות.</p></div></div><div className="grid grid-cols-2 gap-2 md:grid-cols-5"><Sign number={data.signs.sharpenedQuestions} label="שאלות שהתחדדו" /><Sign number={data.signs.revisedEntries} label="הבנות שקיבלו ניסוח חדש" /><Sign number={data.signs.reflectedPractices} label="צעדים שחזרתי לבדוק" /><Sign number={data.signs.shapedCreations} label="טיוטות שקיבלו צורה" /><Sign number={data.signs.linkedThreads} label="חיבורים בין לימוד לשאלה" /></div></section>
    <section className="voice-panel flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-[19px] font-semibold">התבוננות שבועית</h2><p className="mt-1 text-[13px] text-(--muted)">אפשרות קצרה לעצור ולראות מה העסיק, השתנה ופגש את החיים.</p></div><button type="button" onClick={() => setModal({ kind: "weekly", item: data.weeklyReflections.find((item) => item.weekOf === sundayOf()) })} className={SECONDARY}>{data.weeklyReflections.some((item) => item.weekOf === sundayOf()) ? "עדכן את השבוע" : "התבוננות לשבוע הזה"}</button></section>
  </div>;
}

function PathCard({ icon, title, text, empty, onClick }: { icon: ReactNode; title: string; text?: string | null; empty: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="voice-path-card"><span className="voice-path-card__icon">{icon}</span><span className="min-w-0 flex-1"><span className="block text-[12px] font-medium text-(--muted)">{title}</span><span className={`mt-1 block text-[14px] leading-relaxed ${text ? "" : "text-(--muted)"}`}>{text || empty}</span></span><ArrowLeft size={16} className="shrink-0 text-(--muted)" /></button>;
}

function Sign({ number, label }: { number: number; label: string }) {
  return <div className="rounded-lg bg-(--surface-secondary) p-3"><strong className="block text-[22px] font-semibold text-(--accent)">{number}</strong><span className="mt-1 block text-[11.5px] leading-snug text-(--muted)">{label}</span></div>;
}

function EntriesView({ entries, questions, setModal, remove }: { entries: VoiceEntry[]; questions: VoiceQuestion[]; setModal: (modal: ModalState) => void; remove: (kind: "entries", id: number, title: string) => void }) {
  return <section><div className="mb-4 flex items-start justify-between gap-4"><div><h2 className="text-[22px] font-semibold">רשומות אישיות</h2><p className="mt-1 text-[13px] text-(--muted)">מקום למחשבה לפני שהיא מושלמת.</p></div><button type="button" onClick={() => setModal({ kind: "entry" })} className={PRIMARY}><Plus size={15} className="me-1 inline" />רשומה</button></div>
    {!entries.length ? <EmptyVoice action="כתוב משפט ראשון" onPress={() => setModal({ kind: "entry" })}>אין כאן עדיין רשומות. אפשר להתחיל ממשפט אחד, בלי טופס ארוך.</EmptyVoice> : <div className="space-y-3">{entries.map((entry) => <article key={entry.entryId} className="voice-entry-card"><div className="flex items-start justify-between gap-3"><div className="flex flex-wrap gap-1.5">{entry.entryType && <span className="voice-tag">{ENTRY_TYPES[entry.entryType]}</span>}{entry.domains.map((domain) => <span key={domain} className="voice-tag voice-tag--soft">{DOMAINS[domain]}</span>)}</div><CardActions onEdit={() => setModal({ kind: "entry", item: entry })} onDelete={() => remove("entries", entry.entryId, entry.content)} /></div><p className="mt-3 text-[14.5px] leading-7 whitespace-pre-wrap">{entry.content}</p>
          {(entry.lessonTitle || entry.sourceLabel || entry.sourceRef) && <div className="mt-3 flex items-center gap-2 border-t border-(--separator) pt-3 text-[12px] text-(--muted)"><BookOpen size={14} /><span>{entry.lessonTitle || entry.sourceLabel || entry.sourceRef}</span></div>}
          {(entry.sourceExcerpt || entry.sourceUnderstanding || entry.personalIdea) && <div className="mt-3 grid gap-2 rounded-lg bg-(--surface-secondary) p-3 md:grid-cols-3"><SmallText label="דברי המקור" text={entry.sourceExcerpt} /><SmallText label="ההבנה שלי" text={entry.sourceUnderstanding} /><SmallText label="הרעיון שהתעורר בי" text={entry.personalIdea} /></div>}
          {entry.questionWording && <p className="mt-3 text-[12.5px] text-(--link)">קשור לשאלה: {entry.questionWording}</p>}
          {entry.creationLinks.length > 0 && <p className="mt-2 text-[12.5px] text-(--link)">קשור ליצירה: {entry.creationLinks.map((project) => project.title).join(" · ")}</p>}
          {entry.versions.length > 1 && <details className="mt-3 text-[12px] text-(--muted)"><summary className="cursor-pointer">{entry.versions.length - 1} ניסוחים קודמים</summary><div className="mt-2 space-y-2">{entry.versions.slice(0, -1).map((version) => <div key={version.versionId} className="rounded bg-(--surface-secondary) p-2"><span className="block text-[11px]">{formatVoiceDate(version.createdAt)}</span>{version.content}</div>)}</div></details>}
          <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => setModal({ kind: "practice", entryId: entry.entryId, questionId: entry.questionId ?? undefined })} className={SECONDARY}><Footprints size={14} className="me-1 inline" />פתח צעד מעשי</button><button type="button" onClick={() => setModal({ kind: "creation", entryId: entry.entryId, questionId: entry.questionId ?? undefined })} className={SECONDARY}><PenLine size={14} className="me-1 inline" />פתח טיוטת יצירה</button></div>
        </article>)}</div>}
    {questions.length === 0 && entries.length > 0 && <p className="mt-4 text-[12.5px] text-(--muted)">אפשר לשמור רשומות גם בלי להפוך אותן לשאלה מתמשכת.</p>}
  </section>;
}

function SmallText({ label, text }: { label: string; text: string }) { return <div><strong className="block text-[11px] text-(--muted)">{label}</strong><span className="mt-1 block text-[12.5px] whitespace-pre-wrap">{text || "—"}</span></div>; }

function QuestionsView({ questions, entries, practices, creations, selectedId, selectQuestion, setModal, remove }: { questions: VoiceQuestion[]; entries: VoiceEntry[]; practices: VoicePractice[]; creations: VoiceCreation[]; selectedId: number | null; selectQuestion: (id: number | null) => void; setModal: (modal: ModalState) => void; remove: (kind: "questions", id: number, title: string) => void }) {
  const selected = questions.find((item) => item.questionId === selectedId) ?? null;
  if (selected) {
    const related = entries.filter((entry) => entry.questionId === selected.questionId);
    const relatedPractices = practices.filter((item) => item.questionId === selected.questionId);
    const relatedCreations = creations.filter((item) => item.questionId === selected.questionId);
    return <section><button type="button" onClick={() => selectQuestion(null)} className="mb-4 text-[13px] text-(--link)">→ כל השאלות החיות</button><article className="voice-question-detail"><div className="flex items-start justify-between gap-4"><div><span className="voice-tag">{QUESTION_STATUSES[selected.status]}</span><h2 className="mt-3 text-[26px] font-semibold leading-snug">{selected.wording}</h2><p className="mt-2 text-[12px] text-(--muted)">הניסוח הראשון: {selected.initialWording}</p></div><CardActions onEdit={() => setModal({ kind: "question", item: selected })} onDelete={() => remove("questions", selected.questionId, selected.wording)} /></div>
      <div className="mt-6 grid gap-3 md:grid-cols-2"><QuestionPart label="כך חשבתי בתחילה" text={selected.initialThought} /><QuestionPart label="זה מה שפגשתי בדרך" text={selected.encountered} /><QuestionPart label="כך אני מבין כרגע" text={selected.currentUnderstanding} /><QuestionPart label="זה מה שעוד לא ברור לי" text={selected.stillUnclear} /></div>
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => setModal({ kind: "entry", questionId: selected.questionId })} className={PRIMARY}><Plus size={14} className="me-1 inline" />רשומה לשאלה</button><button type="button" onClick={() => setModal({ kind: "practice", questionId: selected.questionId })} className={SECONDARY}>צעד מעשי</button><button type="button" onClick={() => setModal({ kind: "creation", questionId: selected.questionId })} className={SECONDARY}>טיוטת יצירה</button></div>
      {selected.versions.length > 1 && <div className="mt-6 border-t border-(--separator) pt-4"><h3 className="text-[16px] font-semibold">כך ניסוח השאלה השתנה</h3><ol className="mt-3 space-y-2">{selected.versions.map((version, index) => <li key={version.versionId} className="flex gap-3 text-[13px]"><span className="voice-version-dot">{index + 1}</span><span><span className="block text-[11px] text-(--muted)">{formatVoiceDate(version.createdAt)}</span>{version.wording}</span></li>)}</ol></div>}
      <div className="mt-6 border-t border-(--separator) pt-4"><h3 className="text-[16px] font-semibold">מה נאסף סביב השאלה</h3>{related.length ? <div className="mt-3 space-y-2">{related.map((entry) => <div key={entry.entryId} className="rounded-lg bg-(--surface-secondary) p-3 text-[13px]"><span className="mb-1 block text-[11px] text-(--muted)">{formatVoiceDate(entry.createdAt)}{entry.lessonTitle ? ` · ${entry.lessonTitle}` : ""}</span>{entry.content}</div>)}</div> : <p className="mt-2 text-[13px] text-(--muted)">עדיין אין רשומות מקושרות. השאלה אינה משימה שנכשלה; אפשר לתת לה להיות פתוחה.</p>}
        {(relatedPractices.length > 0 || relatedCreations.length > 0) && <div className="mt-4 grid gap-3 md:grid-cols-2">{relatedPractices.length > 0 && <div><strong className="text-[12px] text-(--muted)">ניסיונות בחיים</strong>{relatedPractices.map((item) => <p key={item.practiceId} className="mt-2 rounded-lg bg-(--surface-secondary) p-3 text-[13px]">{item.title}{item.reflection ? ` — ${item.reflection}` : ""}</p>)}</div>}{relatedCreations.length > 0 && <div><strong className="text-[12px] text-(--muted)">טיוטות שצמחו מכאן</strong>{relatedCreations.map((item) => <p key={item.creationId} className="mt-2 rounded-lg bg-(--surface-secondary) p-3 text-[13px]">{item.title} · {CREATION_STAGES[item.stage]}</p>)}</div>}</div>}
      </div>
    </article></section>;
  }
  return <section><div className="mb-4 flex items-start justify-between gap-4"><div><h2 className="text-[22px] font-semibold">שאלות חיות</h2><p className="mt-1 text-[13px] text-(--muted)">בירור לאורך זמן, בלי לדרוש תשובה סופית.</p></div><button type="button" onClick={() => setModal({ kind: "question" })} className={PRIMARY}><Plus size={15} className="me-1 inline" />שאלה</button></div>
    {!questions.length ? <EmptyVoice action="צור שאלה חיה" onPress={() => setModal({ kind: "question" })}>שאלה שלא נפתרה אינה כישלון. אפשר להתחיל ממה שבאמת מעסיק אותך.</EmptyVoice> : <div className="grid gap-3 md:grid-cols-2">{questions.map((question) => <button key={question.questionId} type="button" onClick={() => selectQuestion(question.questionId)} className="voice-question-card"><span className="voice-tag">{QUESTION_STATUSES[question.status]}</span><strong className="mt-3 block text-[17px] leading-relaxed">{question.wording}</strong><span className="mt-4 flex gap-3 text-[11.5px] text-(--muted)"><span>{question.entryCount} רשומות</span><span>{question.practiceCount} צעדים</span><span>{question.creationCount} יצירות</span></span></button>)}</div>}
  </section>;
}

function QuestionPart({ label, text }: { label: string; text: string }) { return <div className="rounded-lg bg-(--surface-secondary) p-4"><strong className="block text-[12px] text-(--muted)">{label}</strong><p className="mt-2 text-[13.5px] leading-relaxed whitespace-pre-wrap">{text || "עדיין לא נכתב"}</p></div>; }

function WorkView({ practices, creations, setModal, remove }: { practices: VoicePractice[]; creations: VoiceCreation[]; setModal: (modal: ModalState) => void; remove: (kind: "practices" | "creations", id: number, title: string) => void }) {
  return <div className="grid gap-6 xl:grid-cols-2"><section><div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-[22px] font-semibold">צעדים בחיים</h2><p className="mt-1 text-[12.5px] text-(--muted)">לנסות, לחזור וללמוד — לא לעבור מבחן.</p></div><button type="button" onClick={() => setModal({ kind: "practice" })} className={SECONDARY}><Plus size={14} className="me-1 inline" />צעד</button></div>{!practices.length ? <EmptyVoice action="צעד ראשון" onPress={() => setModal({ kind: "practice" })}>אין חובה להפיק מעשה מכל לימוד.</EmptyVoice> : <div className="space-y-3">{practices.map((item) => <article key={item.practiceId} className="voice-entry-card"><div className="flex items-start justify-between gap-3"><span className="voice-tag">{item.status === "reflected" ? "חזרתי והתבוננתי" : item.status === "paused" ? "מונח לעת עתה" : "מנסה"}</span><CardActions onEdit={() => setModal({ kind: "practice", item })} onDelete={() => remove("practices", item.practiceId, item.title)} /></div><h3 className="mt-3 text-[17px] font-semibold">{item.title}</h3>{item.reason && <p className="mt-2 text-[13px] text-(--muted)">{item.reason}</p>}{item.reviewOn && <p className="mt-3 flex items-center gap-2 text-[12px] text-(--muted)"><Clock3 size={14} />אחזור לבדוק ב־{item.reviewOn}</p>}{item.reflection && <div className="mt-3 rounded-lg bg-(--surface-secondary) p-3 text-[13px]"><strong className="block text-[11.5px] text-(--muted)">מה קרה ומה למדתי?</strong><p className="mt-1 whitespace-pre-wrap">{item.reflection}</p></div>}</article>)}</div>}</section>
    <section><div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-[22px] font-semibold">יצירה ונתינה</h2><p className="mt-1 text-[12.5px] text-(--muted)">מזרע, דרך טיוטה, לדבר שבוחרים להוציא.</p></div><button type="button" onClick={() => setModal({ kind: "creation" })} className={SECONDARY}><Plus size={14} className="me-1 inline" />יצירה</button></div>{!creations.length ? <EmptyVoice action="פתח מקום לרעיון" onPress={() => setModal({ kind: "creation" })}>אפשר להתחיל מכותרת זמנית בלבד.</EmptyVoice> : <div className="space-y-3">{creations.map((item) => <article key={item.creationId} className="voice-entry-card"><div className="flex items-start justify-between gap-3"><div className="flex gap-2"><span className="voice-tag">{CREATION_STAGES[item.stage]}</span><span className="voice-tag voice-tag--soft">{CREATION_KINDS[item.kind]}</span></div><CardActions onEdit={() => setModal({ kind: "creation", item })} onDelete={() => remove("creations", item.creationId, item.title)} /></div><h3 className="mt-3 text-[17px] font-semibold">{item.title}</h3>{item.body && <p className="mt-2 line-clamp-5 text-[13.5px] leading-relaxed whitespace-pre-wrap">{item.body}</p>}</article>)}</div>}</section>
  </div>;
}

function TimelineView({ events, weekly, setModal, removeWeekly }: { events: NonNullable<ReturnType<typeof useVoiceData>["data"]>["events"]; weekly: VoiceWeeklyReflection[]; setModal: (modal: ModalState) => void; removeWeekly: (item: VoiceWeeklyReflection) => void }) {
  return <div className="grid gap-6 xl:grid-cols-[1.25fr_.75fr]"><section><h2 className="text-[22px] font-semibold">הדרך לאורך זמן</h2><p className="mt-1 text-[13px] text-(--muted)">ניסוחים, חיבורים ושינויים שנשמרו — בלי ציון או דירוג.</p>{!events.length ? <div className="mt-4"><EmptyVoice action="רשומה ראשונה" onPress={() => setModal({ kind: "entry" })}>כשתשמור משהו, הדרך תתחיל להופיע כאן.</EmptyVoice></div> : <ol className="voice-timeline mt-5">{events.map((event) => <li key={event.eventId}><span className="voice-timeline__dot" /><div className="pb-5"><span className="text-[11px] text-(--muted)">{formatVoiceDate(event.createdAt)}</span><strong className="mt-1 block text-[14px]">{event.title}</strong>{event.body && <p className="mt-1 line-clamp-3 text-[12.5px] leading-relaxed text-(--muted)">{event.body}</p>}</div></li>)}</ol>}</section>
    <section><div className="mb-3 flex items-center justify-between"><h2 className="text-[19px] font-semibold">התבוננויות שבועיות</h2><button type="button" onClick={() => setModal({ kind: "weekly" })} className={SECONDARY}><Plus size={14} /></button></div>{!weekly.length ? <p className="rounded-lg bg-(--surface-secondary) p-4 text-[13px] text-(--muted)">אין חובה לכתוב בכל שבוע.</p> : <div className="space-y-2">{weekly.map((item) => <article key={item.reflectionId} className="voice-entry-card"><div className="flex justify-between gap-3"><strong className="text-[13px]">השבוע של {item.weekOf}</strong><span className="flex gap-1"><button type="button" onClick={() => setModal({ kind: "weekly", item })} className="voice-icon-button"><Pencil size={14} /></button><button type="button" onClick={() => removeWeekly(item)} className="voice-icon-button hover:text-(--danger)"><Trash2 size={14} /></button></span></div><p className="mt-2 text-[12.5px] leading-relaxed">{[item.occupiedMe, item.changedText, item.metLife, item.continueText].filter(Boolean).join(" · ") || "נשמרה התבוננות שקטה"}</p></article>)}</div>}</section>
  </div>;
}

export function MyVoiceView() {
  const { data, loading, reload } = useVoiceData();
  const route = getRoute();
  const [tab, setTab] = useState<Tab>(route.view === "voice" && route.questionId ? "questions" : "overview");
  const [selectedQuestionId, setSelectedQuestionId] = useState<number | null>(route.view === "voice" ? route.questionId ?? null : null);
  const [modal, setModal] = useState<ModalState>(null);
  const openedContext = useRef(false);

  useEffect(() => {
    if (openedContext.current || route.view !== "voice") return;
    if (route.compose || route.sourceUid || route.sourceTitle) {
      openedContext.current = true;
      setModal({ kind: "entry", sourceUid: route.sourceUid, sourceTitle: route.sourceTitle });
    }
  }, [route]);

  const selectQuestion = (id: number | null) => { setSelectedQuestionId(id); setTab("questions"); };
  const remove = async (kind: "entries" | "questions" | "practices" | "creations", id: number, title: string) => {
    const ok = await confirmModal({ title: "מחיקה מהקול שלי", body: <p className="line-clamp-4">{title}</p>, confirmLabel: "מחק", danger: true });
    if (!ok) return;
    await attempt(async () => { await apiJson(`/api/my-voice/${kind}/${id}`, { method: "DELETE" }); if (kind === "questions" && selectedQuestionId === id) setSelectedQuestionId(null); await reload(); }, "הפריט נמחק");
  };
  const removeWeekly = async (item: VoiceWeeklyReflection) => {
    const ok = await confirmModal({ title: "מחיקת ההתבוננות השבועית", body: <p>השבוע של {item.weekOf}</p>, confirmLabel: "מחק", danger: true });
    if (!ok) return;
    await attempt(async () => { await apiJson(`/api/my-voice/weekly/${item.reflectionId}`, { method: "DELETE" }); await reload(); }, "ההתבוננות נמחקה");
  };
  const exportAll = async () => {
    await attempt(async () => {
      const exported = await apiJson<unknown>("/api/my-voice/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `my-voice-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    }, "הייצוא הוכן");
  };

  const tabs = useMemo(() => [
    ["overview", "תמונת הדרך"], ["entries", `רשומות${data?.entries.length ? ` · ${data.entries.length}` : ""}`],
    ["questions", `שאלות חיות${data?.questions.length ? ` · ${data.questions.length}` : ""}`], ["work", "חיים ויצירה"], ["timeline", "לאורך זמן"],
  ] as [Tab, string][], [data]);

  if (loading && !data) return <p className="p-8" role="status">טוען את הקול שלי…</p>;
  if (!data) return <div className="p-8"><EmptyVoice action="נסה שוב" onPress={() => void reload()}>לא הצלחתי לטעון את המרחב כרגע.</EmptyVoice></div>;

  return <div className="voice-view p-5 md:p-8">
    <header className="voice-hero">
      <div><p className="mb-2 flex items-center gap-2 text-[12px] font-medium text-(--progress-fill)"><UserRound size={21} /> בין הלימוד, החיים והיצירה</p><h1 className="text-[34px] font-bold">הקול שלי</h1><p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-(--muted)">לבנות כלים בתורה, ובו בזמן להקשיב למה שמתברר, משתנה ומבקש לקבל צורה. המקור נשאר מקור; הקול האישי מתפתח במפגש איתו ועם החיים.</p></div>
      <div className="flex shrink-0 flex-wrap gap-2"><button type="button" onClick={() => void exportAll()} className={SECONDARY}><Download size={15} className="me-1 inline" />ייצוא</button><button type="button" onClick={() => setModal({ kind: "entry" })} className={PRIMARY}><Plus size={15} className="me-1 inline" />מה פגש אותי?</button></div>
    </header>
    <nav className="voice-tabs" aria-label="חלקי הקול שלי">{tabs.map(([id, label]) => <button type="button" key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{label}</button>)}</nav>
    <main className="mt-6">
      {tab === "overview" && <Overview data={data} setModal={setModal} setTab={setTab} selectQuestion={(id) => selectQuestion(id)} />}
      {tab === "entries" && <EntriesView entries={data.entries} questions={data.questions} setModal={setModal} remove={remove} />}
      {tab === "questions" && <QuestionsView questions={data.questions} entries={data.entries} practices={data.practices} creations={data.creations} selectedId={selectedQuestionId} selectQuestion={selectQuestion} setModal={setModal} remove={remove} />}
      {tab === "work" && <WorkView practices={data.practices} creations={data.creations} setModal={setModal} remove={remove} />}
      {tab === "timeline" && <TimelineView events={data.events} weekly={data.weeklyReflections} setModal={setModal} removeWeekly={removeWeekly} />}
    </main>
    <footer className="mt-8 rounded-xl border border-(--border) bg-(--surface-secondary) p-4 text-[12.5px] leading-relaxed text-(--muted)">המרחב נשמר מקומית וידנית. אין כאן ניתוח אישיות, ציון רוחני או שליחה לספק AI. אם תתווסף בעתיד עזרת AI, היא תופעל רק בבקשה מפורשת ותישען על הרשומות שתבחר.</footer>

    {modal?.kind === "entry" && <VoiceDialog title={modal.item ? "עריכת רשומה" : "רשומה חדשה"} intro="רק התוכן חובה; כל השאר נועד לעזור לקשור, לא להכביד." onClose={() => setModal(null)}><EntryForm modal={modal} questions={data.questions} creations={data.creations} onClose={() => setModal(null)} onSaved={reload} /></VoiceDialog>}
    {modal?.kind === "question" && <VoiceDialog title={modal.item ? "עדכון שאלה חיה" : "שאלה חיה חדשה"} intro="אפשר לחדד את הניסוח לאורך זמן בלי למחוק את נקודת ההתחלה." onClose={() => setModal(null)}><QuestionForm item={modal.item} onClose={() => setModal(null)} onSaved={reload} /></VoiceDialog>}
    {modal?.kind === "practice" && <VoiceDialog title={modal.item ? "חזרה אל הצעד" : "צעד מעשי"} intro="פעולה קטנה שבחרת לנסות — לא מדד רוחני ולא משימת חובה." onClose={() => setModal(null)}><PracticeForm modal={modal} questions={data.questions} onClose={() => setModal(null)} onSaved={reload} /></VoiceDialog>}
    {modal?.kind === "creation" && <VoiceDialog title={modal.item ? "עריכת טיוטה" : "פתיחת יצירה"} intro="רעיון יכול לעבור בין מחשבה ראשונית, טיוטה ודבר שמוכן לצאת." onClose={() => setModal(null)}><CreationForm modal={modal} questions={data.questions} onClose={() => setModal(null)} onSaved={reload} /></VoiceDialog>}
    {modal?.kind === "direction" && <VoiceDialog title="הכיוון שלי כרגע" onClose={() => setModal(null)}><DirectionForm item={modal.item} onClose={() => setModal(null)} onSaved={reload} /></VoiceDialog>}
    {modal?.kind === "weekly" && <VoiceDialog title="התבוננות שבועית" intro="אפשר לענות רק על מה שחי עכשיו, ואפשר גם לדלג." onClose={() => setModal(null)}><WeeklyForm item={modal.item} onClose={() => setModal(null)} onSaved={reload} /></VoiceDialog>}
  </div>;
}
