import type { Gap } from "./gaps";
import type { Ripe } from "./live";

export const BEST_SORTS = [
  ["STRENGTH", "Setup strength"],
  ["GAP", "Gap size"],
  ["MOMENTUM", "Intraday momentum"],
  ["GAPPED", "Gapped 1%+ only"],
] as const;
export type BestSort = (typeof BEST_SORTS)[number][0];

/** Latest price versus the first available regular-session price, never yesterday's close or premarket. */
export function intradayMomentum(g: Gap): number | null {
  const first = g.line[g.pmCount];
  if (first == null || first <= 0 || g.at < g.open) return null;
  return ((g.price - first) / first) * 100;
}

/** Display only: reorders bestOf's matches; "GAPPED" keeps the strength order and shows just the 1%+ gappers. Never mutates its input. */
export function sortBest(rows: readonly Ripe[], sort: BestSort, momentum: ReadonlyMap<string, number | null>): Ripe[] {
  if (sort === "STRENGTH") return [...rows];
  if (sort === "GAPPED") return rows.filter((r) => r.gapper);
  const value = (r: Ripe) => {
    if (sort === "GAP") return Math.abs(r.gapPct);
    const move = momentum.get(r.symbol);
    return move == null ? null : (r.dir === "LONG" ? move : -move);
  };
  return [...rows].sort((a, b) => {
    const av = value(a), bv = value(b);
    if (av == null) return bv == null ? 0 : 1;
    if (bv == null) return -1;
    return bv - av;
  });
}