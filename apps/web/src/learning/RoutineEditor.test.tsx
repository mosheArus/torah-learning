import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RoutineEditor } from './RoutineEditor';
import { PersonalLearning } from './PersonalLearning';
import { notifyLearningChange } from '../lib/learningEvents';
vi.mock('../ui/notify', () => ({ notify: vi.fn(), notifyError: vi.fn() }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const options = { nodes: [{ id: 1, title: 'חולין', position: 'דף קכד', trackId: 7, textPlanId: null }], tracks: [{ trackId: 7, title: 'מסלול חולין', active: true }], plans: [{ planId: 4, title: 'מלכים', active: true }] };

test('selecting a map node inherits its existing track, and failed edits remain reviewable', async () => {
  const close = vi.fn(); let payload: Record<string, unknown> = {};
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init?.method === 'POST') { payload = JSON.parse(init.body); return json({ error: 'המסלול השתנה' }, 400); }
    return json(options);
  }));
  render(<RoutineEditor item={null} close={close} saved={async () => {}} />);
  await screen.findByRole('option', { name: 'מסלול חולין' });
  fireEvent.change(screen.getByLabelText('שם הלימוד'), { target: { value: 'לימוד יומי' } });
  fireEvent.change(screen.getByLabelText('מה ללמוד בכל מפגש'), { target: { value: 'השיעור הבא' } });
  fireEvent.change(screen.getByLabelText('קישור למפת הידע'), { target: { value: '1' } });
  expect(screen.getByLabelText('מסלול קיים לסנכרון')).toHaveProperty('value', 'track:7');
  fireEvent.change(screen.getByLabelText('מסלול קיים לסנכרון'), { target: { value: 'text:4' } });
  fireEvent.click(screen.getByRole('button', { name: 'שמור' }));
  await screen.findByText('המסלול השתנה');
  expect(payload).toMatchObject({ nodeId: 1, textPlanId: 4, trackId: null });
  expect(screen.getByLabelText('שם הלימוד')).toHaveProperty('value', 'לימוד יומי');
  expect(close).not.toHaveBeenCalled();
});

test('a change elsewhere refreshes the mounted daily card immediately', async () => {
  let count = 0;
  vi.stubGlobal('fetch', vi.fn(async () => json({ date: '2026-09-28', routines: [{ id: 1, nodeId: null, title: 'ספר', instruction: 'לימוד', minutes: 15, active: true, eligible: true, cadence: 'daily', position: '', todayCount: count, totalCount: count, weekCount: count, lastCompletionId: null }] })));
  render(<PersonalLearning />);
  await screen.findByText('מוכן ללימוד היום · 0 בסך הכול');
  count = 1; notifyLearningChange();
  await screen.findByText('✓ 1 מפגשים סומנו היום · 1 בסך הכול');
});
