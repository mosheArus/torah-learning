import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { KnowledgeView } from './KnowledgeView';
import { CardEditor } from './Editors';
import { type KnowledgeSnapshot, type KnowledgeNode, filterNodes } from './types';

vi.mock('./KnowledgeGraph', () => ({ default: () => <div aria-label="מפת בדיקה" /> }));
const makeNode = (id: number, title: string, extra: Partial<KnowledgeNode> = {}): KnowledgeNode => ({
  id, title, kind: 'book', domain: 'מקרא', stage: 'active', understanding: 'unknown', summary: '',
  sourceRef: '', sourceUrl: '', position: 'פרק יב', questionStatus: 'open', textPlanId: null, trackId: null,
  lessonUid: null, noteId: null, reviewDueAt: null, reviewCount: 0, createdAt: 1, updatedAt: 1, progress: null, ...extra,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let data: KnowledgeSnapshot;
beforeEach(() => {
  data = { nodes: [makeNode(1, 'מלכים א'), makeNode(2, 'דרך תבונות', { domain: 'כלי לימוד' })], edges: [], cards: [], domains: ['מקרא', 'כלי לימוד'], plans: [], tracks: [], history: [], recent: [] };
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('filters Hebrew with niqqud and quotes, without losing the distinction between reading and understanding', () => {
  const n = makeNode(3, 'נ״ך — מְלָכִים');
  expect(filterNodes([n], 'נך — מלכים', '', '', '', '')).toHaveLength(1);
  expect(filterNodes([n], '', '', '', '', 'explain')).toHaveLength(0);
});

test('shows saved positions, filters the map, and keeps failed edits intact', async () => {
  let fail = true;
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      if (fail) return json({ error: 'אין חיבור' }, 503);
      const patch = JSON.parse(String(init.body));
      data.nodes[0] = { ...data.nodes[0], ...patch };
      return json(data.nodes[0]);
    }
    return json(data);
  }));
  render(<KnowledgeView />);
  await screen.findByRole('button', { name: /מלכים א/ });
  fireEvent.change(screen.getByLabelText('חיפוש במפת הידע'), { target: { value: 'מלכים' } });
  expect(screen.queryByRole('button', { name: /דרך תבונות/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /מלכים א/ }));
  expect(screen.getByText('פרק יב')).toBeDefined();
  expect(screen.getByLabelText('ההבנה שלי — לפי הדיווח שלי')).toHaveProperty('value', 'unknown');
  fireEvent.click(screen.getByRole('button', { name: 'עריכה' }));
  fireEvent.change(screen.getByLabelText('איפה אני בלימוד'), { target: { value: 'פרק יג' } });
  fireEvent.click(screen.getByRole('button', { name: 'שמור' }));
  await screen.findByText('אין חיבור');
  expect(screen.getByLabelText('איפה אני בלימוד')).toHaveProperty('value', 'פרק יג');
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'שמור' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('פרק יג')).toBeDefined();
});

test('recall hides the explanation until requested; errors preserve the review', async () => {
  data.nodes = [makeNode(1, 'סוגיה לחזרה', { kind: 'concept', summary: 'ההסבר הסודי', reviewDueAt: 1 })];
  let fail = true;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/review')) {
      expect(JSON.parse(String(init?.body))).toEqual({ remembered: true });
      if (fail) return json({ error: 'החזרה לא נשמרה' }, 503);
      data.nodes[0].reviewDueAt = Date.now() + 86400000;
      return json(data.nodes[0]);
    }
    return json(data);
  }));
  render(<KnowledgeView />);
  await screen.findByRole('tab', { name: 'חזרה ו־Quizlet' });
  fireEvent.click(screen.getByRole('tab', { name: 'חזרה ו־Quizlet' }));
  expect(screen.queryByText('ההסבר הסודי')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'הצג את ההסבר והמקור' }));
  expect(screen.getByText('ההסבר הסודי')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'הצלחתי לשחזר' }));
  await screen.findByText('החזרה לא נשמרה');
  expect(screen.getByText('ההסבר הסודי')).toBeDefined();
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'הצלחתי לשחזר' }));
  await screen.findByText(/אין חזרות שממתינות עכשיו/);
});

test('an unavailable clipboard leaves import text accessible, and draft-only decks cannot export', async () => {
  data.cards = [{ id: 1, nodeId: 1, question: 'מה למדתי?', answer: 'תשובה', sourceRef: 'מלכים א יב', approved: false }];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('.tsv') ? new Response('שאלה\tתשובה — מקור: מלכים א יב') : json(data)));
  const { unmount } = render(<KnowledgeView />);
  await screen.findByRole('tab', { name: 'חזרה ו־Quizlet' });
  fireEvent.click(screen.getByRole('tab', { name: 'חזרה ו־Quizlet' }));
  expect(screen.getByRole('button', { name: 'העתק ל־Quizlet' })).toHaveProperty('disabled', true);
  unmount();
  data.cards[0].approved = true;
  render(<KnowledgeView />);
  await screen.findByRole('tab', { name: 'חזרה ו־Quizlet' });
  fireEvent.click(screen.getByRole('tab', { name: 'חזרה ו־Quizlet' }));
  fireEvent.click(screen.getByRole('button', { name: 'העתק ל־Quizlet' }));
  expect(await screen.findByLabelText('טקסט לייבוא ל־Quizlet')).toHaveProperty('value', 'שאלה\tתשובה — מקור: מלכים א יב');
});

test('editing an approved card keeps its prefilled answer accessible and requires a new source check', async () => {
  const save = vi.fn(async () => {});
  const close = vi.fn();
  const card = { id: 3, nodeId: 1, question: 'שאלה', answer: 'תשובה קיימת', sourceRef: 'מלכים א יב', approved: true };
  render(<CardEditor card={card} data={data} save={save} close={close} />);
  expect(screen.getByLabelText('תשובה')).toHaveProperty('value', 'תשובה קיימת');
  fireEvent.change(screen.getByLabelText('תשובה'), { target: { value: 'תשובה מתוקנת' } });
  expect(screen.getByLabelText('בדקתי את הכרטיסייה מול המקור והיא מוכנה לייצוא')).toHaveProperty('checked', false);
  fireEvent.click(screen.getByRole('button', { name: 'שמור' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith({ nodeId: 1, question: 'שאלה', answer: 'תשובה מתוקנת', sourceRef: 'מלכים א יב', approved: false }, 3);
});
