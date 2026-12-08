import { ELLY_CONFIG } from './config';
import { et } from './engine';

/** Today's date while the regular session is open, else null. */
export function boardSession(now: number): string | null {
  const local = et(now);
  return local.dow >= 1 && local.dow <= 5 && local.min >= ELLY_CONFIG.open && local.min < ELLY_CONFIG.close ? local.day : null;
}
/** While the session is open the board holds only today's prices; after the close it keeps the last session until the next open. */
export function belongsToBoard(timestamp: number, now: number): boolean {
  if (timestamp > now) return false;
  const day = boardSession(now);
  return day === null || et(timestamp).day === day;
}
/** The newest weekday 09:30 ET open at or before `now`: every open starts a fresh board. */
export function lastOpen(now: number): number {
  let t = Math.floor(now / 60) * 60;
  for (let i = 0; i < 10; i++) {
    const local = et(t);
    if (local.dow >= 1 && local.dow <= 5 && local.min >= ELLY_CONFIG.open) return t - (local.min - ELLY_CONFIG.open) * 60;
    t -= (local.min + 1) * 60;
  }
  return t;
}
/** New Day: a page cleared by hand stays empty until the next open. */
export function isNewDay(clearedAt: number, now: number): boolean {
  return clearedAt > 0 && clearedAt <= now && lastOpen(now) <= clearedAt;
}
