import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RoutineCard, type Routine } from './PersonalLearning';
import { HelpView } from '../help/HelpView';
import { getRoute } from '../useRoute';
import { DialogHost } from '../ui/dialogs';
vi.mock('../ui/notify', () => ({ notify: vi.fn(), notifyError: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const item: Routine = { id: 1, nodeId: 4, title: 'לימוד נ״ך', instruction: 'קטע אחד', minutes: 15, position: 'פרק יב', cadence: 'daily', active: true, eligible: true, todayCount: 0, totalCount: 0, weekCount: 0, lastCompletionId: null };

test('failed completion keeps the entered position and allows retry without claiming success', async () => {
  const refresh = vi.fn(async () => {});
  const fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'אין חיבור' }), { status: 503 }));
  vi.stubGlobal('fetch', fetch);
  render(<RoutineCard item={item} date="2026-09-28" refresh={refresh} />);
  fireEvent.change(screen.getByLabelText('מקום ההמשך — לימוד נ״ך'), { target: { value: 'פרק יג' } });
  fireEvent.click(screen.getByRole('button', { name: 'למדתי' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('מקום ההמשך — לימוד נ״ך')).toHaveProperty('value', 'פרק יג');
  expect(screen.queryByText(/1 מפגשים סומנו היום/)).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'למדתי' })).toHaveProperty('disabled', false));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('double-click completion sends only one request and extra study uses the current count', async () => {
  let resolve!: (r: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(r => { resolve = r; }));
  vi.stubGlobal('fetch', fetch);
  render(<RoutineCard item={{ ...item, todayCount: 2, totalCount: 2, lastCompletionId: 5 }} date="2026-09-28" refresh={async () => {}} />);
  const button = screen.getByRole('button', { name: 'למדתי עוד' });
  fireEvent.click(button); fireEvent.click(button);
  expect(fetch).toHaveBeenCalledTimes(1);
  const args = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(args[1].body))).toMatchObject({ extra: true, expectedCount: 2, date: '2026-09-28' });
  resolve(new Response('{}'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'למדתי עוד' })).toHaveProperty('disabled', false));
});

test('a daily card can be permanently deleted after confirmation', async () => {
  const refresh = vi.fn(async () => {});
  const fetchMock = vi.fn(async () => Response.json({ deleted: true }));
  vi.stubGlobal('fetch', fetchMock);
  render(<><RoutineCard item={{ ...item, pastSessions: 2 }} date="2026-09-28" refresh={refresh} /><DialogHost /></>);
  fireEvent.click(screen.getByRole('button', { name: 'מחק לימוד נ״ך' }));
  expect(await screen.findByText('גם 2 המפגשים שנשמרו בכרטיס יימחקו מההיסטוריה.')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'מחק כרטיס' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/daily-routines/1', { method: 'DELETE' }));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('help finds Quizlet and aid upload instructions and its action navigates to the feature', () => {
  render(<HelpView initialTopic="aids" />);
  expect(screen.getByRole('heading', { name: 'עזרי לימוד ותבניות עבודה עם AI' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'פתח עזרי לימוד' }));
  expect(getRoute()).toEqual({ view: 'aids' });
  fireEvent.change(screen.getByLabelText('חיפוש במדריך העזרה'), { target: { value: 'TSV' } });
  expect(screen.getByRole('heading', { name: 'Quizlet וחזרה בלי להעמיס' })).toBeDefined();
  fireEvent.change(screen.getByLabelText('חיפוש במדריך העזרה'), { target: { value: 'unfindable-123' } });
  expect(screen.getByRole('status').textContent).toContain('לא נמצא');
});
