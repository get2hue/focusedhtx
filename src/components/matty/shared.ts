// Display helpers shared by the Matty page, its setup list and its detail panel. Display only.
import { nextClose, ranPast, tradeBrief, type Urgency } from "@/lib/matty/brief";
import { TF_NAME, type Signal, type Tf } from "@/lib/matty/engine";

export const price = (n: number | null) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
export const pct = (n: number) => `${Math.abs(n).toFixed(1)}%`;
export const clockET = (t: number) => new Date(t * 1000).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });

/** What the board shows: entries about to happen first, then the ones that just fired; a fired setup whose move is under way, or one price already ran past (`late`), is "moved": never an entry and never a level to wait for. */
export type View = "READY" | "TRIGGERED" | "WATCH" | "MISSED";
export const VIEW_WORD: Record<View, string> = { READY: "Coming up", TRIGGERED: "Just fired", WATCH: "Watch", MISSED: "Already moved" };
export const viewOf = (s: Signal, now: number): View => (s.late ? "MISSED" : s.status !== "TRIGGERED" ? (ranPast(s, now) ? "MISSED" : s.status) : tradeBrief(s, now).urgency === "NOW" ? "TRIGGERED" : "MISSED");

export const URGENCY_TONE: Record<Urgency, string> = {
  NOW: "bg-brand text-on-brand", MOVING: "bg-ready text-background", LATE: "bg-foreground text-background",
  STOP: "bg-short text-background", READY: "bg-ready text-background", WATCH: "bg-muted text-muted-foreground",
};

/** When the candle that can make the entry closes next. */
export function closeWord(tf: Tf, nowSec: number): string {
  const at = nextClose(tf, nowSec);
  if (at == null) return `${TF_NAME[tf]} close, next session`;
  if (tf === "M") return `Next Monthly close ${new Date(at * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })} ${clockET(at)} ET`;
  return `Next ${TF_NAME[tf]} close ${tf === "W" ? "Friday " : ""}${clockET(at)} ET`;
}
/** The price whose close makes the entry: a sweep that has not fired enters on the close back over the level's far edge. */
export const entryAt = (s: Signal) => (s.status !== "TRIGGERED" && s.setup === "Blind Man" ? (s.side === "Calls" ? s.zoneHigh : s.zoneLow) : s.trigger);
export const keyOf = (s: Signal) => `${s.ticker}-${s.setup}-${s.tf}`.replace(/\s/g, "");
