import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { catalogActions } from './CatalogViews';
import { PlayerDock } from '../player/PlayerDock';
import { playCatalogLesson, closePlayer } from '../player/playerStore';
import { marks, visited, clearAllMediaProgress } from '../lib/progressStore';
import { promptModal } from '../ui/dialogs';

vi.mock('../ui/dialogs', async original => ({ ...await original<typeof import('../ui/dialogs')>(), promptModal: vi.fn() }));
const lesson = { title: 'שיעור', uid: 'cat:test', url: 'https://example.com/catalog-progress', media: 'https://example.com/lesson.mp3' };
function setup() {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ notes: [], lessons: {}, catalog: {} })));
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
  HTMLMediaElement.prototype.pause = vi.fn();
}
afterEach(async () => { cleanup(); closePlayer(); await clearAllMediaProgress(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('saving a manual resume point does not complete the catalog lesson', async () => {
  setup();
  vi.mocked(promptModal).mockResolvedValue('12:34');
  await catalogActions(lesson, () => {}).find(a => a.icon === 'clock')!.run();
  expect(marks[lesson.url].seconds).toBe(754);
  expect(visited[lesson.url]).toBeUndefined();
});

test('opening remote media leaves it unfinished; reaching its end completes it', async () => {
  setup();
  render(<PlayerDock />);
  await act(async () => { playCatalogLesson(lesson, 'סדרה'); });
  expect(visited[lesson.url]).toBeUndefined();
  fireEvent.ended(document.querySelector('video')!);
  expect(visited[lesson.url]).toBe(true);
});
