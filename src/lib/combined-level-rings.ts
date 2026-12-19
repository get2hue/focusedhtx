import type { Levels } from "./trio";
export const RING_LEVELS = ["PDH", "PDL", "PMH", "PML"] as const;
export function combinedLevelRings(price: number, levels: Levels) {
  return RING_LEVELS.map((name) => {
    const high = name === "PDH" || name === "PMH";
    const level = levels[name], opposite = levels[name === "PDH" ? "PDL" : name === "PDL" ? "PDH" : name === "PMH" ? "PML" : "PMH"];
    if (level == null || !Number.isFinite(level) || !(price > 0)) return { name, high, level: null, fill: 0, past: false, pct: null };
    const past = high ? price > level : price < level;
    const span = opposite == null ? 0 : Math.abs(level - opposite);
    const way = span > 0 ? (high ? price - opposite! : opposite! - price) / span : 0;
    return { name, high, level, fill: past ? 1 : Math.max(0, Math.min(1, way)), past, pct: Math.abs(price - level) / price * 100 };
  });
}
