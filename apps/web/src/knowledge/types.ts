export const KIND = { book: 'ספר / מסלול', concept: 'רעיון / סוגיה', question: 'שאלה' };
export const STAGE = { active: 'לימוד עכשיו', reference: 'עיון והשלמה', later: 'בהמשך הדרך', completed: 'נלמד בעבר' };
export const UNDERSTANDING = { unknown: 'טרם הערכתי', encountered: 'היכרות ראשונית', explain: 'יכול להסביר', recalled: 'שחזרתי מהזיכרון' };
export const RELATION = { contains: 'כולל / חלק מתוך', parallel: 'מקבילה', supports: 'מסייע להבנה', disagrees: 'מחלוקת / הבדל', question: 'שאלה על', personal: 'קשר אישי' };
export const PROVENANCE = { source: 'מבוסס על מקור', personal: 'הבנה אישית', suggestion: 'הצעה לבדיקה' };
export const COLORS: Record<string, string> = {
  'מקרא': '#6589a6', 'משנה ותלמוד': '#c39346', 'הלכה': '#639478', 'מדרש': '#bc8269',
  'מחשבה ופנימיות': '#9382b0', 'כלי לימוד': '#729ca1', 'עבודת ה׳': '#b77994',
};
export interface BookUnit { ref: string; label: string; index?: number }
export interface BookOption { key: string; label: string; unitSingular: string; unitPlural: string; count: number; first: BookUnit; last: BookUnit }
export interface SefariaBook {
  categories?: string[];
  title: string; heTitle: string; sourceUrl: string; fetchedAt: number; defaultOption: string; optionKey?: string;
  options: BookOption[]; sections: { ref: string; title: string; counts: { label: string; count: number }[] }[];
  notes: string[]; basis: string;
}
export interface KnowledgeNode {
  id: number; title: string; kind: keyof typeof KIND; domain: string; stage: keyof typeof STAGE;
  understanding: keyof typeof UNDERSTANDING; summary: string; sourceRef: string; sourceUrl: string;
  position: string; questionStatus: 'open' | 'resolved'; textPlanId: number | null;
  trackId: number | null; lessonUid: string | null; noteId: number | null;
  reviewDueAt: number | null; reviewCount: number; createdAt: number; updatedAt: number;
  learningSessions?: number;
  book?: SefariaBook | null;
  progress: { kind: 'text' | 'track'; title: string; done: number; total: number; percent: number; unit: string; nextLabel?: string } | null;
}
export interface KnowledgeEdge {
  id: number; fromId: number; toId: number; relation: keyof typeof RELATION;
  provenance: keyof typeof PROVENANCE; explanation: string; sourceRef: string; createdAt: number;
}
export interface KnowledgeCard {
  id: number; nodeId: number; question: string; answer: string; sourceRef: string; approved: boolean;
}
export interface KnowledgeSnapshot {
  nodes: KnowledgeNode[]; edges: KnowledgeEdge[]; cards: KnowledgeCard[]; domains: string[];
  plans: { planId: number; title: string }[]; tracks: { trackId: number; title: string }[];
  history: { date: string; minutes: number; lessons: number; portions: number; routines?: number }[];
  recent: { id: number; nodeId: number | null; title: string; action: string; createdAt: number }[];
}
export function normalized(text: string) {
  return text.normalize('NFD').replace(/[\u0591-\u05c7]/g, '').replace(/[״׳"']/g, '').toLowerCase();
}
export function filterNodes(nodes: KnowledgeNode[], query: string, domain: string, stage: string, kind: string, understanding: string) {
  const q = normalized(query.trim());
  return nodes.filter(n => (!q || normalized([n.title, n.summary, n.sourceRef, n.position].join(' ')).includes(q))
    && (!domain || n.domain === domain) && (!stage || n.stage === stage)
    && (!kind || (kind === 'open-question' ? n.kind === 'question' && n.questionStatus === 'open' : n.kind === kind))
    && (!understanding || n.understanding === understanding));
}
