import { breakMeter, METER_SEGMENTS } from "@/lib/trio";

export type BreakLevels = Record<"PMH" | "PML" | "PDH" | "PDL", number | null>;

/** One break bar: eight segments filling toward a level, full with a dot once price is through it (green for a high, red for a low). */
function Meter({ label, filled, broken, up, away, small = false, fit = false, plain = false }: { label: string; filled: number; broken: boolean; up: boolean; away: number; small?: boolean; fit?: boolean; plain?: boolean }) {
  // `plain`: on a selected (brand-coloured) row every bar takes the row's own text colour.
  const on = plain ? "bg-on-brand" : up ? "bg-long" : "bg-short", off = plain ? "border border-on-brand/60" : up ? "border border-long/45" : "border border-short/45";
  const seg = fit ? "h-2.5 min-w-px flex-1" : small ? "h-3 w-[3px]" : "h-3.5 w-1.5";
  return (
    <span data-meter={label} data-filled={filled} data-broken={broken} title={broken ? `${label} broken` : `${label} break: ${filled} of ${METER_SEGMENTS} · ${away.toFixed(2)}% away`} className={fit ? "flex min-w-0 flex-1 items-center gap-0.5" : "inline-flex shrink-0 items-center gap-1"}>
      {!small && <span className={`${fit ? "text-[9.5px] leading-none" : "text-[11px]"} font-bold ${plain ? "text-on-brand" : up ? "text-long" : "text-short"}`}>{label}</span>}
      <span aria-hidden className={`${fit ? "size-1" : "size-1.5"} shrink-0 rounded-full ${broken ? on : "opacity-0"}`} />
      <span aria-hidden className={`flex gap-px ${fit ? "min-w-0 flex-1" : ""} ${broken ? "" : "opacity-80"}`}>{Array.from({ length: METER_SEGMENTS }, (_, i) => <span key={i} className={`${seg} rounded-[1px] ${i < filled ? on : off}`} />)}</span>
      <span className="sr-only">{broken ? `${label} broken` : `${filled} of ${METER_SEGMENTS} toward ${label}`}</span>
    </span>
  );
}

/** The break bars of one ticker: yesterday's high and low, and (in full) the premarket high and low.
 * `fit` spreads the four bars over the width on offer: one line, or two lines of two (`pairs`). Display only. */
export function BreakBars({ price, levels, small = false, fit = false, pairs = false, plain = false }: { price: number; levels: BreakLevels; small?: boolean; fit?: boolean; pairs?: boolean; plain?: boolean }) {
  const pd = breakMeter(price, levels.PDH, levels.PDL), pm = small ? null : breakMeter(price, levels.PMH, levels.PML);
  if (!pd && !pm) return null;
  const more = { fit, plain };
  return (
    <span data-testid="break-bars" className={fit ? (pairs ? "grid w-full min-w-0 grid-cols-2 gap-x-2 gap-y-1.5" : "flex w-full min-w-0 items-center gap-1.5") : small ? "inline-flex items-center gap-0.5 whitespace-nowrap" : "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"}>
      {pm && <Meter label="PMH" filled={pm.up} broken={pm.upBroken} up away={pm.upPct} {...more} />}
      {pd && <Meter label="PDH" filled={pd.up} broken={pd.upBroken} up away={pd.upPct} small={small} {...more} />}
      {pm && <Meter label="PML" filled={pm.down} broken={pm.downBroken} up={false} away={pm.downPct} {...more} />}
      {pd && <Meter label="PDL" filled={pd.down} broken={pd.downBroken} up={false} away={pd.downPct} small={small} {...more} />}
    </span>
  );
}

/** One slim track per ticker: the four levels as ticks (lows red, highs green), the band between them shaded, and the
 * price as a dot — right of the green ticks = through both highs, left of the red ones = through both lows; the gap
 * shows how far it has run. Display only. `plain`: on a selected row everything takes the row's text colour. */
export function LevelTrack({ price, levels, plain = false }: { price: number; levels: BreakLevels; plain?: boolean }) {
  const marks = (["PDL", "PML", "PMH", "PDH"] as const).flatMap((name) => { const p = levels[name]; return p == null ? [] : [{ name, p, high: name.endsWith("H") }]; });
  const highs = marks.filter((m) => m.high).map((m) => m.p), lows = marks.filter((m) => !m.high).map((m) => m.p);
  if (!highs.length || !lows.length) return null;
  const all = [price, ...highs, ...lows], min = Math.min(...all), max = Math.max(...all), span = Math.max(max - min, 1e-9);
  const at = (p: number) => 3 + ((p - min) / span) * 94;
  const top = Math.max(...highs), floor = Math.min(...lows);
  const side = price > top ? "above" : price < floor ? "below" : "inside";
  const word = side === "above" ? "above every high" : side === "below" ? "below every low" : "inside the levels";
  return (
    <span data-testid="level-track" data-side={side} role="img" aria-label={`Price ${word}`} title={`${marks.map((m) => `${m.name} ${m.p.toFixed(2)}`).join(" · ")} · price ${price.toFixed(2)}, ${word}`} className="relative block h-3 w-full min-w-0">
      <span aria-hidden className={`absolute inset-x-0 top-1/2 h-px -translate-y-1/2 ${plain ? "bg-on-brand/50" : "bg-muted-foreground/35"}`} />
      <span aria-hidden style={{ left: `${at(floor)}%`, width: `${at(top) - at(floor)}%` }} className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full ${plain ? "bg-on-brand/35" : "bg-muted-foreground/25"}`} />
      {marks.map((m) => <span key={m.name} aria-hidden data-tick={m.name} style={{ left: `${at(m.p)}%` }} className={`absolute top-0 h-3 w-0.5 -translate-x-1/2 rounded-full ${plain ? "bg-on-brand" : m.high ? "bg-long" : "bg-short"}`} />)}
      <span aria-hidden data-dot style={{ left: `${at(price)}%` }} className={`absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${plain ? "border-brand bg-on-brand" : `border-card ${side === "above" ? "bg-long" : side === "below" ? "bg-short" : "bg-foreground"}`}`} />
    </span>
  );
}
