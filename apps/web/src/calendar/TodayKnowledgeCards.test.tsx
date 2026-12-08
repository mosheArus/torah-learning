import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TodayKnowledgeCards } from './TodayKnowledgeCards';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test('returning to the window refreshes the Hebrew day instead of retaining yesterday', async () => {
  let hebrewDate = 'יום קודם';
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    hebrewDate, gregorianDate: 'תאריך', afterSunset: false, zmanim: [],
    location: { latitude: 31.778, longitude: 35.235 },
  })));
  render(<TodayKnowledgeCards />);
  await screen.findByText('יום קודם');
  hebrewDate = 'יום חדש';
  fireEvent.focus(window);
  await screen.findByText('יום חדש');
  expect(screen.queryByText('יום קודם')).toBeNull();
});
