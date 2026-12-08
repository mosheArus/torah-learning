import { afterEach, expect, test, vi } from 'vitest';
import { getLibrary, refreshLibrary } from './api';

afterEach(() => vi.unstubAllGlobals());
test('a failed library refresh retains the last loaded sections', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
    url === '/api/videos' ? [{ id: 'lesson.mp4', title: 'שיעור ששמור בספרייה' }]
      : url === '/api/favorites' ? { lessons: ['loc:1'], series: [] }
      : url === '/api/playlists' ? { playlists: [] } : []
  )));
  await refreshLibrary();
  const before = getLibrary();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  await refreshLibrary();
  expect(getLibrary()).toEqual(before);
  expect(getLibrary().videos).toHaveLength(1);
  expect(getLibrary().favorites.lessons).toEqual(['loc:1']);
});
