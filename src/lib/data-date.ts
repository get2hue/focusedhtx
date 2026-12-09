// The trading day a page's prices are from, read from the prices' own timestamps (never from the
// clock), with how many tickers carry that day and when they were fetched.
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const dayText = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
const fetchText = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export type DataDate = { day: string; label: string; onDay: number; total: number; text: string };
/** `newest` is each ticker's newest price time in seconds; `fetchedAtMs` is when they were downloaded. */
export function dataDate(newest: readonly number[], fetchedAtMs: number): DataDate | null {
  const stamps = newest.filter((t) => Number.isFinite(t) && t > 0);
  if (!stamps.length) return null;
  const latest = Math.max(...stamps), day = dayKey.format(new Date(latest * 1000));
  const onDay = stamps.filter((t) => dayKey.format(new Date(t * 1000)) === day).length;
  const label = dayText.format(new Date(latest * 1000));
  const checked = onDay === stamps.length ? `all ${onDay} tickers verified on that date` : `${onDay} of ${stamps.length} tickers on that date, ${stamps.length - onDay} older`;
  return { day, label, onDay, total: stamps.length, text: `Prices from ${label} · ${checked}${fetchedAtMs > 0 ? ` · fetched ${fetchText.format(new Date(fetchedAtMs))} ET` : ""}` };
}
