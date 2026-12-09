import { type Gap, type Mover, type DayRange } from "./gaps";
import { capOf } from "./universe";

export type MoverStage = "GAPS" | "LEVELS" | "BREAKS";
export type MoverSort = "MOVE" | "SCORE" | "GAP";
export function filterMovers(gaps: Gap[], breaks: Mover[], exact: Record<string, DayRange | undefined>, stage: MoverStage, side: "ALL" | "LONG" | "SHORT", cap: "ALL" | "SMALL" | "LARGE", sort: MoverSort): Mover[] {
  const bySymbol = new Map(gaps.map((g) => [g.symbol, g]));
  const rows = stage === "BREAKS" ? breaks : gaps.flatMap((g): Mover[] => {
    const day = exact[g.symbol];
    if (!day || g.price <= 0 || g.prev <= 0) return [];
    const dir = stage === "GAPS" ? g.gapPct >= 1 ? "LONG" : g.gapPct <= -1 ? "SHORT" : null : g.price > day.pdh ? "LONG" : g.price < day.pdl ? "SHORT" : null;
    if (!dir) return [];
    const pd = dir === "LONG" ? day.pdh : day.pdl, pm = dir === "LONG" ? g.pmHi : g.pmLo;
    return [{ symbol: g.symbol, name: g.name, dir, price: g.price, changePct: (g.price / g.prev - 1) * 100, pd, pm, level: pd, since: g.at, line: g.line.slice(g.pmCount) }];
  });
  const score = (m: Mover) => {
    const g = bySymbol.get(m.symbol), sign = m.dir === "LONG" ? 1 : -1;
    return Number(sign * (m.price - m.pd) > 0) + Number(m.pm !== null && sign * (m.price - m.pm) > 0) + Number(sign * (g?.gapPct ?? 0) >= 1);
  };
  const own = (m: Mover) => (m.dir === "LONG" ? 1 : -1) * m.changePct;
  return rows.filter((m) => (side === "ALL" || m.dir === side) && (cap === "ALL" || capOf(m.symbol) === cap)).sort((a, b) => (sort === "SCORE" ? score(b) - score(a) : sort === "GAP" ? Math.abs(bySymbol.get(b.symbol)?.gapPct ?? 0) - Math.abs(bySymbol.get(a.symbol)?.gapPct ?? 0) : 0) || own(b) - own(a) || a.symbol.localeCompare(b.symbol));
}