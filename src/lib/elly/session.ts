import { ELLY_CONFIG } from './config';
import { et } from './engine';

/** A closed board never falls back to yesterday's prices. */
export function boardSession(now: number): string | null {
  const local = et(now);
  return local.dow >= 1 && local.dow <= 5 && local.min >= ELLY_CONFIG.open && local.min < ELLY_CONFIG.close ? local.day : null;
}
export function belongsToBoard(timestamp: number, now: number): boolean {
  const day = boardSession(now);
  return day !== null && et(timestamp).day === day && timestamp <= now;
}
