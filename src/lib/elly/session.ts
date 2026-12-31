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
/** The newest weekday moment at `minute` (minutes after midnight, New York) at or before `now`. */
export function lastStart(now: number, minute: number): number {
  let t = Math.floor(now / 60) * 60;
  for (let i = 0; i < 10; i++) {
    const local = et(t);
    if (local.dow >= 1 && local.dow <= 5 && local.min >= minute) return t - (local.min - minute) * 60;
    t -= (local.min + 1) * 60;
  }
  return t;
}
/** The newest weekday 09:30 ET open at or before `now`: every open starts a fresh board. */
export const lastOpen = (now: number) => lastStart(now, ELLY_CONFIG.open);
/** New Day: a page cleared by hand after the close stays empty until the next premarket starts (04:00 ET), when the new day's stocks come in. */
export function isNewDay(clearedAt: number, now: number): boolean {
  return clearedAt > 0 && clearedAt <= now && lastStart(now, ELLY_CONFIG.pmStart) <= clearedAt;
}
/**
 * Whether the lanes read the session (entries, pullbacks, results) rather than premarket picks: from ten minutes after
 * the open for the rest of that day, and for as long as the board still holds an earlier day's finished session
 * (overnight and over a weekend), until the next premarket's prices replace it.
 */
export function lanesOpen(now: number, scanAt: number): boolean {
  const local = et(now);
  return local.min >= ELLY_CONFIG.open + 10 || (scanAt > 0 && scanAt <= now && et(scanAt).day < local.day);
}
