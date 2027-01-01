import type { Analysis } from "./elly/engine";
import type { Signal } from "./potter/engine";

export type RingSetup = {
  source: string; direction: "Calls" | "Puts"; entry: number; stop: number; target: number;
  price: number; targetReached: boolean;
};
/** Only existing engine plans; no blended levels, new entries or synthetic targets. */
export function ringSetup(elly: Analysis | null, potter: Signal | null): RingSetup | null {
  if (elly?.state === "TRIGGERED" && elly.plan && elly.price != null) {
    const p = elly.plan;
    return { source: "EllyD · 10 min rules", direction: p.dir === "LONG" ? "Calls" : "Puts",
      entry: p.entry, stop: p.stop, target: p.t1, price: elly.price,
      targetReached: elly.alerts.some(a => a.kind === "TARGET1" && a.plan === p) ||
        elly.alerts.slice(elly.alerts.map(a => a.kind).lastIndexOf("TRIGGER") + 1).some(a => a.kind === "TARGET1") };
  }
  const target = potter?.targets[0]?.price;
  if (!potter || target == null) return null;
  return { source: `Potter · ${potter.tf} · ${potter.setup} · ${potter.status === "TRIGGERED" ? "Fired" : potter.status === "READY" ? "Ready" : "Watch"}`, direction: potter.dir === "Long" ? "Calls" : "Puts",
    entry: potter.trigger, stop: potter.stop, target, price: potter.live, targetReached: false };
}

export type SetupRing = { name: string; value: string; note: string; fill: number; tone: "neutral" | "ready" | "long" | "short"; detail: string };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** Display measurements only. 1R is the original plan risk, not a quality score. */
/** What EllyD is waiting for when there is no plan yet: its side and its own reason, so the heading never says
 *  "no setup" beside a chart that says "Puts · Pulling back". Words only; it is not an entry. */
export function waitingRead(elly: Analysis | null): string {
  if (!elly || !elly.dir || (elly.state !== "READY" && elly.state !== "WATCH")) return "";
  return `EllyD ${elly.dir === "LONG" ? "Calls" : "Puts"} · ${elly.reason}`;
}
export function setupRingRead(setup: RingSetup | null, waiting = ""): { instruction: string; rings: SetupRing[] } {
  const empty = (instruction: string) => ({ instruction, rings: ["Pullback", "Room left", "Reward / risk"].map(name => ({ name, value: "—", note: "No setup", fill: 0, tone: "neutral" as const, detail: "Requires a qualifying strategy plan with an entry, target and stop." })) });
  if (!setup) return empty(waiting ? `No entry yet · ${waiting}` : "No qualifying setup");
  const { price, entry, stop, target } = setup, s = setup.direction === "Calls" ? 1 : -1;
  const risk = s * (entry - stop), total = s * (target - entry);
  if (![price, entry, stop, target].every(n => Number.isFinite(n) && n > 0) || risk <= 0 || total <= 0) return empty(waiting ? `No entry yet · ${waiting}` : "No complete setup plan");
  const travelled = s * (price - entry), remaining = Math.max(0, s * (target - price));
  const stopped = s * (price - stop) <= 0, reached = setup.targetReached || remaining === 0;
  const rr = !stopped && !reached ? remaining / (s * (price - stop)) : 0;
  const atEntry = Math.abs(travelled) <= risk * 0.1, extended = travelled >= risk;
  const instruction = stopped ? "Plan stop crossed · wait for a new setup" : reached ? "First target reached · not a fresh entry" : extended ? "Extended from entry · avoid chasing" : atEntry ? "At the plan entry · check the chart" : travelled < 0 ? "Entry not reclaimed · wait for confirmation" : "Wait for a pullback toward the plan entry";
  return { instruction, rings: [
    { name: "Pullback", value: stopped ? "Stop crossed" : reached ? "Moved" : atEntry ? "At entry" : extended ? "Extended" : "Waiting", note: `${Math.abs(travelled / risk).toFixed(1)}R from entry`, fill: stopped || reached ? 0 : clamp(1 - Math.abs(travelled) / risk), tone: atEntry && !stopped && !reached ? "ready" : "neutral", detail: `Plan entry ${entry.toFixed(2)}. Distance ${Math.abs(price - entry).toFixed(2)} (${Math.abs(travelled / risk).toFixed(2)} original-risk units). At entry means within 0.1R; extended means 1R or more in the setup direction. These are display bands, not entry signals.` },
    { name: "Room left", value: reached ? "Reached" : stopped ? "—" : `${(remaining / price * 100).toFixed(2)}%`, note: reached ? "First target hit" : "To first target", fill: reached || stopped ? 0 : clamp(remaining / total), tone: reached || stopped ? "neutral" : setup.direction === "Calls" ? "long" : "short", detail: `First target ${target.toFixed(2)}. ${reached ? "Already reached; this ring stays empty." : `Remaining price distance ${remaining.toFixed(2)}.`} Ring shows remaining distance as a share of the original entry-to-target span (capped at 100%).` },
    { name: "Reward / risk", value: stopped || reached ? "—" : `${rr.toFixed(1)}R`, note: "Original plan stop", fill: stopped || reached ? 0 : rr / (1 + rr), tone: "neutral", detail: `Original plan stop ${stop.toFixed(2)}. Remaining reward ${remaining.toFixed(2)} ÷ risk from current price ${Math.max(0, s * (price - stop)).toFixed(2)}. Not a win probability or a new entry recommendation. This uses the original plan stop, not a runner's trailing stop. Ring fill is reward ÷ (reward + risk).` },
  ] };
}