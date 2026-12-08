import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AidEditor, StudyAidsView, type StudyAid } from './StudyAidsView';
import { PinnedAids } from './PinnedAids';
import { postJson } from '../api';
import { DialogHost } from '../ui/dialogs';
import { AiSkillsSection, type AiSkill } from './AiSkillsSection';
vi.mock('../ui/notify', () => ({ notify: vi.fn(), notifyError: vi.fn() }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const aid: StudyAid = { id: 1, title: 'כלל בלימוד', description: '', body: '<script>not code</script>\nטענה והוכחה', tags: 'לוגיקה', fileUrl: null, originalName: null, mime: null, size: 0, pinned: true, createdAt: 1, updatedAt: 1 };

test('a failed summary save keeps the draft open for correction or retry', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'אין חיבור לשרת' }), { status: 503 })));
  const close = vi.fn();
  render(<AidEditor close={close} saved={async () => {}} />);
  fireEvent.change(screen.getByLabelText('שם העזר'), { target: { value: 'הסיכום שלי' } });
  fireEvent.change(screen.getByLabelText('תוכן הסיכום'), { target: { value: 'טקסט שלא ייעלם' } });
  fireEvent.click(screen.getByRole('button', { name: 'שמור' }));
  await screen.findByText('אין חיבור לשרת');
  expect(screen.getByLabelText('תוכן הסיכום')).toHaveProperty('value', 'טקסט שלא ייעלם');
  expect(close).not.toHaveBeenCalled();
});

test('quick preview renders literal text safely and finds text summaries by their content', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ aids: [aid] }))));
  const { container } = render(<StudyAidsView initialAidId={1} />);
  await waitFor(() => expect(container.querySelector('pre')?.textContent).toContain('<script>not code</script>'));
  expect(container.querySelector('script')).toBeNull();
  fireEvent.change(screen.getByLabelText('חיפוש בעזרי לימוד'), { target: { value: 'טענה' } });
  expect(screen.getAllByText('כלל בלימוד').length).toBe(2);
  fireEvent.change(screen.getByLabelText('חיפוש בעזרי לימוד'), { target: { value: 'חסר ברשימה' } });
  await waitFor(() => expect(screen.getByText('אין עזרים שמתאימים לסינון.')).toBeDefined());
});

test('pinned home aids refresh after writes, sibling-tab signals and focus', async () => {
  let aids: StudyAid[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
    if (options?.method === 'POST') { aids = [aid]; return Response.json(aid); }
    return Response.json({ aids });
  }));
  render(<PinnedAids />);
  await postJson('/api/study-aids', aid);
  await screen.findByRole('button', { name: aid.title });
  aids = [];
  fireEvent(window, new StorageEvent('storage', { key: 'torah.content.changed', newValue: JSON.stringify({ topic: 'study-aids' }) }));
  await waitFor(() => expect(screen.queryByRole('button', { name: aid.title })).toBeNull());
  aids = [aid];
  fireEvent.focus(window);
  await screen.findByRole('button', { name: aid.title });
});

test('archive controls are gone and deletion requires confirmation', async () => {
  let aids = [aid];
  const fetchMock = vi.fn(async (_url: string | URL | Request, options?: RequestInit) => {
    if (options?.method === 'DELETE') { aids = []; return Response.json({ deleted: true }); }
    return Response.json({ aids });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<><StudyAidsView initialAidId={aid.id} /><DialogHost /></>);
  await screen.findByRole('button', { name: 'מחיקה' });
  expect(screen.queryByRole('option', { name: 'ארכיון' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'מחיקה' }));
  fireEvent.click(await screen.findByRole('button', { name: 'מחק לצמיתות' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/study-aids/1', { method: 'DELETE' }));
  await screen.findByText('העזר שלך, במבט מהיר');
});

test('HTML aids use the full-width sandboxed document viewer', async () => {
  const htmlAid: StudyAid = { ...aid, body: '', fileUrl: '/api/study-aids/1/file', originalName: 'review.html', mime: 'text/html' };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ aids: [htmlAid] })));
  const { container } = render(<StudyAidsView initialAidId={htmlAid.id} />);
  await waitFor(() => expect(container.querySelector('iframe[title="HTML — כלל בלימוד"]')).not.toBeNull());
  const frame = container.querySelector('iframe[title="HTML — כלל בלימוד"]')!;
  expect(frame.getAttribute('src')).toBe('/api/study-aids/1/file?preview=1');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-modals allow-popups allow-downloads');
  expect(container.querySelector('.aids-layout')).not.toBeNull();
});

test('AI skill cards can be searched, copied and deleted', async () => {
  const skill: AiSkill = { id: 7, title: 'חיפוש מקורות', category: 'מקורות', description: 'לבדיקת מראי מקום', prompt: 'מצא מקורות והפרד בין מקור מפורש להצעה.', createdAt: 1, updatedAt: 1 };
  let skills = [skill];
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const fetchMock = vi.fn(async (_url: string | URL | Request, options?: RequestInit) => {
    if (options?.method === 'DELETE') { skills = []; return Response.json({ deleted: true }); }
    return Response.json({ skills });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<><AiSkillsSection /><DialogHost /></>);
  await screen.findByText('חיפוש מקורות');
  fireEvent.change(screen.getByLabelText('חיפוש בתבניות AI'), { target: { value: 'מראי מקום' } });
  fireEvent.click(screen.getByRole('button', { name: 'העתק הנחיה' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(skill.prompt));
  fireEvent.click(screen.getByRole('button', { name: 'מחק חיפוש מקורות' }));
  fireEvent.click(await screen.findByRole('button', { name: 'מחק תבנית' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/study-aids/ai-skills/7', { method: 'DELETE' }));
  await screen.findByText('לא נמצאו תבניות מתאימות');
});
