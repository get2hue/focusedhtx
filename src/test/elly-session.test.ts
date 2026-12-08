import { describe, expect, it } from 'vitest';
import { boardSession, belongsToBoard } from '@/lib/elly/session';
const time = (value: string) => Date.parse(value) / 1000;
describe('EllyD session board', () => {
  it('clears at the 16:00 ET close', () => {
    expect(boardSession(time('2026-12-08T20:59:59Z'))).toBe('2026-12-08');
    expect(boardSession(time('2026-12-08T21:00:00Z'))).toBeNull();
    expect(belongsToBoard(time('2026-12-08T20:55:00Z'), time('2026-12-08T21:00:00Z'))).toBe(false);
  });
  it('repopulates at 09:30 ET with only the new day', () => {
    expect(boardSession(time('2026-12-09T14:29:59Z'))).toBeNull();
    expect(boardSession(time('2026-12-09T14:30:00Z'))).toBe('2026-12-09');
    expect(belongsToBoard(time('2026-12-08T20:55:00Z'), time('2026-12-09T14:30:00Z'))).toBe(false);
    expect(belongsToBoard(time('2026-12-09T14:25:00Z'), time('2026-12-09T14:30:00Z'))).toBe(true);
  });
  it('stays empty on weekends and handles daylight time', () => {
    expect(boardSession(time('2026-12-12T15:00:00Z'))).toBeNull();
    expect(boardSession(time('2026-07-07T13:30:00Z'))).toBe('2026-07-07');
    expect(boardSession(time('2026-07-07T20:00:00Z'))).toBeNull();
  });
});
