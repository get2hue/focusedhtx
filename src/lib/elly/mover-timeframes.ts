/** Regular-session opening price followed by each timeframe's close, including the live bucket. */
export function moverTimeframe(prices: number[], times: number[], hours: 1 | 4): number[] {
  const first = prices[0], start = times[0];
  if (first === undefined || start === undefined) return [];
  const closes = new Map<number, number>();
  for (let i = 0; i < prices.length; i++) {
    const price = prices[i], time = times[i];
    if (price === undefined || time === undefined || !Number.isFinite(price)) continue;
    closes.set(Math.floor((time - start) / (hours * 3600)), price);
  }
  return [first, ...closes.values()];
}