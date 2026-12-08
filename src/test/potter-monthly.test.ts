import { expect, it, vi } from 'vitest';
import { aggregate } from '@/lib/potter/engine';
import { loadMonthly } from '@/lib/potter/data';
it('keeps real monthly highs, lows, opens and closes intact', async () => {
  const bars = [{ t: Date.UTC(2026, 8, 1) / 1000, o: 80, h: 160, l: 40, c: 120 }, { t: Date.UTC(2026, 9, 1) / 1000, o: 120, h: 180, l: 50, c: 90 }, { t: Date.UTC(2026, 10, 1) / 1000, o: 90, h: 140, l: 30, c: 100 }];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ chart: { result: [{ timestamp: bars.map(b => b.t), indicators: { quote: [{ open: bars.map(b => b.o), high: bars.map(b => b.h), low: bars.map(b => b.l), close: bars.map(b => b.c) }] } }] } }) }));
  try { expect(await loadMonthly('MONTHLY_TEST')).toEqual(bars); } finally { vi.unstubAllGlobals(); }
});
it('does not shift UTC monthly labels into the previous month', () => {
  const result = aggregate([{ t: Date.UTC(2026, 10, 1) / 1000, o: 10, h: 15, l: 9, c: 12 }], 'M');
  expect(result[0]?.end).toBe(Date.UTC(2026, 11, 1, 5) / 1000);
});
