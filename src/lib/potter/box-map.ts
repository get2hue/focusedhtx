import { POTTER_CONFIG, type PotterConfig } from "./config";
import { confirmTfOf, TF_NAME, type ScanResult, type Signal, type Tf } from "./engine";

/** Display only: where a ticker sits in its box and what the playbook waits for. Never changes a signal. */
export type Zone = "OUT_UP" | "AT_TOP" | "ABOVE_CB" | "AT_CB" | "BELOW_CB" | "AT_FLOOR" | "OUT_DOWN" | "NONE";
export const MAP_GROUPS = [
  ["LINE", "At the top or floor", "The next close decides"],
  ["UP", "Above cost basis", "Buyers in control, top is next"],
  ["DOWN", "Below cost basis", "Sellers in control, floor is next"],
  ["OUT", "Outside the box", "In empty space, heading for the next box"],
  ["NONE", "No tradable box", "Range, void or no structure"],
] as const;
export type MapGroup = (typeof MAP_GROUPS)[number][0];
export type Lean = "UP" | "DOWN" | "NONE";
export type BoxRead = {
  ticker: string; price: number; zone: Zone; group: MapGroup;
  top: number | null; cb: number | null; floor: number | null;
  /** Price inside the box: 0 = floor, 1 = top; outside the box it runs past either end. */
  at: number | null;
  /** The closest of top, cost basis and floor. */
  line: { name: "top" | "cost basis" | "floor"; price: number; pct: number } | null;
  topTouches: number; floorTouches: number; clean: boolean;
  signal: Signal | null;
  /** What the playbook says about this spot, in one or two sentences. */
  plan: string;
  /** Which side of cost basis price holds on each timeframe of the group. */
  stack: { tf: Tf; lean: Lean }[];
  /** How many of those timeframes sit on the same side as the picked one (itself included). */
  agree: number;
};

const fmt = (n: number) => n.toFixed(2);
/** Above / below cost basis hold every ticker inside its box on that side, a ticker sitting on cost basis included; only the top and the floor are "at a line". */
const groupOf = (z: Zone, above: boolean): MapGroup => z === "NONE" ? "NONE" : z === "OUT_UP" || z === "OUT_DOWN" ? "OUT" : z === "AT_TOP" || z === "AT_FLOOR" ? "LINE" : above ? "UP" : "DOWN";

export function boxRead(r: ScanResult, tf: Tf, stackTfs: readonly Tf[], cfg: PotterConfig = POTTER_CONFIG): BoxRead {
  const live = r.summary.price, d = r.byTf.find((x) => x.tf === tf), b = d?.box ?? null, name = TF_NAME[tf];
  const stack = stackTfs.map((t) => {
    const box = r.byTf.find((x) => x.tf === t)?.box;
    return { tf: t, lean: (!box || !Number.isFinite(live) ? "NONE" : live >= box.cb ? "UP" : "DOWN") as Lean };
  });
  const base = { ticker: r.summary.ticker, price: live, stack, signal: d?.signal ?? null };
  if (!d || !b || !Number.isFinite(live)) {
    return { ...base, zone: "NONE", group: "NONE", top: null, cb: null, floor: null, at: null, line: null, topTouches: 0, floorTouches: 0, clean: false, agree: 0, plan: `No box on the ${name}: price has not bounced ${cfg.minContactsPerSide} times off a top and a floor. Nothing to trade here; check another timeframe.` };
  }
  const near = cfg.mapNearAtr * b.atr;
  // Inside the box a wall's band is at most a fifth of the box, so a narrow box still has a middle on each side of cost basis.
  const wall = Math.min(near, 0.2 * (b.top - b.floor));
  const zone: Zone = live > b.top + near ? "OUT_UP" : live < b.floor - near ? "OUT_DOWN" : live >= b.top - wall ? "AT_TOP" : live <= b.floor + wall ? "AT_FLOOR" : Math.abs(live - b.cb) <= near ? "AT_CB" : live >= b.cb ? "ABOVE_CB" : "BELOW_CB";
  const lines = ([["top", b.top], ["cost basis", b.cb], ["floor", b.floor]] as const).map(([n, p]) => ({ name: n, price: p, pct: (Math.abs(p - live) / live) * 100 })).sort((x, y) => x.pct - y.pct);
  const mine: Lean = live >= b.cb ? "UP" : "DOWN";
  const tradable = d.state === "BOX";
  let plan: string;
  if (d.state === "RANGE") plan = `A range, not a box: ${b.rejected === "impulse" ? "the bounces are there, but no clear one-way move sits in front of them, so there is no empty space to trade into" : b.rejected === "duration" ? `the bounces are there, but the consolidation is shorter than ${cfg.minBoxBars} candles` : `fewer than ${cfg.minContactsPerSide} bounces on a side`}. No entries; use ${fmt(b.top)} and ${fmt(b.floor)} as levels only.`;
  else if (d.state === "VOID") plan = `Price punched clean through this box, so it is a void now. No entries; ${fmt(b.top)} and ${fmt(b.floor)} are levels only.`;
  else if (d.signal) {
    const t = d.signal.targets[0];
    plan = `${d.signal.reason}${t ? ` Target 1: ${fmt(t.price)} (${t.label})${d.signal.rr1 == null ? "" : `, ${d.signal.rr1} to 1`}.` : ""}`;
  } else if (zone === "OUT_UP" || zone === "OUT_DOWN") plan = `Already closed ${zone === "OUT_UP" ? `above the top ${fmt(b.top)}` : `below the floor ${fmt(b.floor)}`} and travelling; the entry has passed or the next box is too close. Wait for a pullback into the box or a new box.`;
  else plan = `Inside the box with nothing to arm yet. Calls above ${fmt(b.top)}, puts below ${fmt(b.floor)}: the entry is a ${TF_NAME[confirmTfOf(tf, cfg)]} close out through the level that faces untouched empty space.`;
  return {
    ...base, zone, group: tradable ? groupOf(zone, live >= b.cb) : "NONE", top: b.top, cb: b.cb, floor: b.floor,
    at: b.top > b.floor ? (live - b.floor) / (b.top - b.floor) : null, line: lines[0] ?? null,
    topTouches: b.topTouches, floorTouches: b.floorTouches, clean: b.quality === "CLEAN",
    agree: stack.filter((s) => s.lean === mine).length, plan,
  };
}

/** Each group's rows, closest to a line first; more timeframes agreeing breaks ties. */
export function boxMap(results: readonly ScanResult[], tf: Tf, stackTfs: readonly Tf[], cfg: PotterConfig = POTTER_CONFIG): Record<MapGroup, BoxRead[]> {
  const out: Record<MapGroup, BoxRead[]> = { LINE: [], UP: [], DOWN: [], OUT: [], NONE: [] };
  for (const r of results) { const read = boxRead(r, tf, stackTfs, cfg); out[read.group].push(read); }
  for (const rows of Object.values(out)) rows.sort((a, b) => (a.line?.pct ?? Infinity) - (b.line?.pct ?? Infinity) || b.agree - a.agree);
  return out;
}
