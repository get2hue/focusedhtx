// The iPad layout switch: shown on an iPad only, remembered with the dashboard's settings so Focused, EllyD
// and Combined turn together. Display only: it never changes a signal.
import { useEffect, useState, useSyncExternalStore } from "react";

const SETTINGS_KEY = "t2t_settings_v1";
/** Below this width an iPad is upright (834px on the iPad Pro 11; 1194px on its side). */
export const IPAD_PORTRAIT_MAX = 1000;

/** iPadOS Safari calls itself a Mac, so a touch screen on "MacIntel" counts as an iPad too. */
export function isIpadDevice(ua: string, platform: string, touchPoints: number): boolean {
  return /iPad/.test(ua) || (platform === "MacIntel" && touchPoints > 1);
}

/** The saved choice inside the dashboard's settings text; anything unreadable is off. */
export function readIpadChoice(raw: string | null): boolean {
  try {
    const settings: unknown = JSON.parse(raw ?? "null");
    return Boolean(settings && typeof settings === "object" && (settings as Record<string, unknown>)["ipad"] === true);
  } catch { return false; }
}

/** The settings text with the choice changed and every other setting kept. */
export function writeIpadChoice(raw: string | null, on: boolean): string {
  let settings: Record<string, unknown> = {};
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) settings = saved as Record<string, unknown>;
  } catch { /* start from empty settings */ }
  return JSON.stringify({ ...settings, ipad: on });
}

type State = { device: boolean; on: boolean };
const OFF: State = { device: false, on: false };
let state: State | null = null;
const subs = new Set<() => void>();
function current(): State {
  if (state) return state;
  let device = false, chosen = false;
  try {
    device = isIpadDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
    chosen = readIpadChoice(window.localStorage.getItem(SETTINGS_KEY));
  } catch { /* storage is optional */ }
  state = { device, on: device && chosen };
  return state;
}
const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
function flip() {
  const now = current(), on = now.device && !now.on;
  state = { device: now.device, on };
  try { window.localStorage.setItem(SETTINGS_KEY, writeIpadChoice(window.localStorage.getItem(SETTINGS_KEY), on)); } catch { /* storage is optional */ }
  for (const fn of [...subs]) fn();
}

/** Whether this is an iPad, whether its layout is on, and the switch. Off everywhere else. */
export function useIpadMode(): State & { toggle: () => void } {
  const now = useSyncExternalStore(subscribe, current, () => OFF);
  return { ...now, toggle: flip };
}

/** True while the window is narrower than `px` (an upright iPad). */
export function useBelow(px: number): boolean {
  const [below, setBelow] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${px - 1}px)`);
    const sync = () => setBelow(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, [px]);
  return below;
}
