/** One source of truth for the price route and every scanner caller. Keep requests small without dropping a feed. */
export const PRICE_BATCH_SYMBOLS = 6;
export const PRICE_BATCH_RANGES = 2;
export function priceBatches<T extends string>(symbols: readonly string[], ranges: readonly T[]): { symbols: string[]; ranges: T[] }[] {
  const unique = [...new Set(symbols)], feeds = [...new Set(ranges)], out: { symbols: string[]; ranges: T[] }[] = [];
  for (let i = 0; i < unique.length; i += PRICE_BATCH_SYMBOLS) {
    for (let j = 0; j < feeds.length; j += PRICE_BATCH_RANGES) out.push({ symbols: unique.slice(i, i + PRICE_BATCH_SYMBOLS), ranges: feeds.slice(j, j + PRICE_BATCH_RANGES) });
  }
  return out;
}
