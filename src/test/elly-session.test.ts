import { describe, expect, it } from 'vitest';
import { boardSession, belongsToBoard, isNewDay, lastOpen } from '@/lib/elly/session';
const time = (value: string) => Date.parse(value) / 1000;
describe('EllyD session board', () => {
  it("keeps the day's tickers after the 16:00 ET close", () => {
    expect(boardSession(time('2026-12-08T20:59:59Z'))).toBe('2026-12-08');
    expect(boardSession(time('2026-12-08T21:00:00Z'))).toBeNull();
    expect(belongsToBoard(time('2026-12-08T20:55:00Z'), time('2026-12-08T21:00:00Z'))).toBe(true);
    expect(belongsToBoard(time('2026-12-08T20:55:00Z'), time('2026-12-09T06:00:00Z'))).toBe(true);
  });
  it('repopulates at 09:30 ET with only the new day', () => {
    expect(boardSession(time('2026-12-09T14:29:59Z'))).toBeNull();
    expect(boardSession(time('2026-12-09T14:30:00Z'))).toBe('2026-12-09');
    expect(belongsToBoard(time('2026-12-08T20:55:00Z'), time('2026-12-09T14:30:00Z'))).toBe(false);
    expect(belongsToBoard(time('2026-12-09T14:25:00Z'), time('2026-12-09T14:30:00Z'))).toBe(true);
    expect(lastOpen(time('2026-12-09T14:29:59Z'))).toBe(time('2026-12-08T14:30:00Z'));
    expect(lastOpen(time('2026-12-09T14:30:00Z'))).toBe(time('2026-12-09T14:30:00Z'));
  });
  it('carries Friday over the weekend and handles daylight time', () => {
    expect(boardSession(time('2026-12-12T15:00:00Z'))).toBeNull();
    expect(lastOpen(time('2026-12-13T15:00:00Z'))).toBe(time('2026-12-11T14:30:00Z'));
    expect(boardSession(time('2026-07-07T13:30:00Z'))).toBe('2026-07-07');
    expect(lastOpen(time('2026-07-07T20:00:00Z'))).toBe(time('2026-07-07T13:30:00Z'));
    // Monday after the clocks change on Sunday 8 March 2026.
    expect(lastOpen(time('2026-03-09T12:00:00Z'))).toBe(time('2026-03-06T14:30:00Z'));
  });
  it('New Day clears the page until the next premarket starts', () => {
    const cleared = time('2026-12-08T23:00:00Z');
    expect(isNewDay(0, cleared)).toBe(false);
    expect(isNewDay(cleared, time('2026-12-09T06:00:00Z'))).toBe(true);
    expect(isNewDay(cleared, time('2026-12-09T08:59:59Z'))).toBe(true);
    // 04:00 ET: the new day's premarket list comes in, and the session after it shows as usual.
    expect(isNewDay(cleared, time('2026-12-09T09:00:00Z'))).toBe(false);
    expect(isNewDay(cleared, time('2026-12-09T15:00:00Z'))).toBe(false);
    // Cleared on Friday evening: empty all weekend, back on Monday at 04:00 ET.
    expect(isNewDay(time('2026-12-11T23:00:00Z'), time('2026-12-13T15:00:00Z'))).toBe(true);
    expect(isNewDay(time('2026-12-11T23:00:00Z'), time('2026-12-14T09:00:00Z'))).toBe(false);
  });
});
