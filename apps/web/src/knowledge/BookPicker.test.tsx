import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BookPicker } from './BookPicker';
import { type KnowledgeSnapshot, type SefariaBook, type KnowledgeNode } from './types';

const first = { ref: 'Mishnah Berakhot 1:1', label: 'משנה ברכות 1:1', index: 0 };
const second = { ref: 'Mishnah Berakhot 2:1', label: 'משנה ברכות 2:1', index: 5 };
const book: SefariaBook = { title: 'Mishnah Berakhot', heTitle: 'משנה ברכות', sourceUrl: 'https://www.sefaria.org/Mishnah_Berakhot', fetchedAt: 1790700000000,
  defaultOption: 'mishnayot', options: [{ key: 'mishnayot', label: 'לפי משניות', unitSingular: 'משנה', unitPlural: 'משניות', count: 57, first, last: { ref: 'Mishnah Berakhot 9:5', label: 'משנה ברכות 9:5' } }], sections: [], notes: [], basis: 'לפי מבנה ספריא, לא עימוד דפוס' };
const data: KnowledgeSnapshot = { nodes: [], edges: [], cards: [], domains: ['משנה ותלמוד'], plans: [], tracks: [], history: [], recent: [] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const search = async () => {
  fireEvent.change(screen.getByLabelText('חיפוש ספר בעברית או באנגלית'), { target: { value: 'משנה ברכות' } });
  fireEvent.click(screen.getByRole('button', { name: 'חפש בספריא' }));
  fireEvent.click(await screen.findByRole('button', { name: /משנה ברכות Mishnah Berakhot/ }));
  await screen.findByRole('heading', { name: book.heTitle });
};

test('selects source refs, preserves draft after failure and retries with same import identity', async () => {
  const saved = vi.fn(async () => {}), close = vi.fn();
  const payloads: Record<string, unknown>[] = [];
  let fail = true;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/search')) return json({ results: [{ title: book.heTitle, key: book.title }] });
    if (url.includes('/book?')) return json({ book, unchangedPlans: [] });
    if (url.includes('/units?')) return json({ units: [first, second], total: 2 });
    if (url.endsWith('/import')) {
      payloads.push(JSON.parse(String(init?.body)));
      return fail ? json({ error: 'השמירה נכשלה' }, 503) : json({ id: 42 });
    }
    throw new Error(url);
  }));
  render(<BookPicker data={data} close={close} saved={saved} manual={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'הוסף ספר' })).toHaveProperty('disabled', true);
  await search();
  await screen.findByRole('option', { name: second.label });
  fireEvent.change(screen.getByLabelText('המקום הבא ללמוד'), { target: { value: second.ref } });
  fireEvent.change(screen.getByLabelText('יחידות ביום'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'הוסף ספר' }));
  await screen.findByText('השמירה נכשלה');
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText('המקום הבא ללמוד')).toHaveProperty('value', second.ref);
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'הוסף ספר' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(42));
  expect(payloads[1]).toEqual(payloads[0]);
  expect(payloads[0]).toMatchObject({ nextRef: second.ref, unitsPerDay: 2, createPlan: true });
  expect(payloads[0]).not.toHaveProperty('totalUnits');
});

test('an existing linked book defaults to metadata only and requires explicit replacement for a new plan', async () => {
  const node = { id: 7, title: 'הספר שלי', kind: 'book', domain: 'משנה ותלמוד', stage: 'active', trackId: 3, book: { ...book, optionKey: 'mishnayot' } } as KnowledgeNode;
  let payload: Record<string, unknown> = {};
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/book?')) return json({ book, unchangedPlans: [] });
    if (String(input).includes('/units?')) return json({ units: [first, second], total: 2 });
    payload = JSON.parse(String(init?.body)); return json({ id: 7 });
  }));
  render(<BookPicker node={node} data={{ ...data, nodes: [node] }} close={vi.fn()} saved={vi.fn(async () => {})} manual={vi.fn()} />);
  const checkbox = screen.getByLabelText('צור מסלול ספר עם כרטיס לימוד יומי');
  expect(checkbox).toHaveProperty('checked', false);
  fireEvent.click(checkbox);
  expect(screen.getByRole('button', { name: 'עדכן ספר' })).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByLabelText(/החלף את הקישור של הספר/));
  await waitFor(() => expect(screen.getByRole('button', { name: 'עדכן ספר' })).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByRole('button', { name: 'עדכן ספר' }));
  await waitFor(() => expect(payload).toMatchObject({ nodeId: 7, replaceLink: true, createPlan: true }));
});

test('a duplicate opens its existing map node without creating another plan', async () => {
  const saved = vi.fn(async () => {});
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/search')) return json({ results: [{ title: book.heTitle, key: book.title }] });
    if (url.includes('/book?')) return json({ book, unchangedPlans: [] });
    if (url.includes('/units?')) return json({ units: [first], total: 1 });
    throw new Error('Unexpected mutation');
  }));
  const node = { id: 8, title: 'קיים', kind: 'book', book } as KnowledgeNode;
  render(<BookPicker data={{ ...data, nodes: [node] }} saved={saved} close={vi.fn()} manual={vi.fn()} />);
  await search();
  fireEvent.click(screen.getByRole('button', { name: 'פתח את הספר הקיים' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(8));
});

test('unavailable search shows an error and leaves manual entry accessible', async () => {
  const manual = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'ספריא אינה זמינה' }, 503)));
  render(<BookPicker data={data} saved={vi.fn(async () => {})} close={vi.fn()} manual={manual} />);
  fireEvent.change(screen.getByLabelText('חיפוש ספר בעברית או באנגלית'), { target: { value: 'ברכות' } });
  fireEvent.click(screen.getByRole('button', { name: 'חפש בספריא' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'הוספה ידנית' }));
  expect(manual).toHaveBeenCalledOnce();
});
