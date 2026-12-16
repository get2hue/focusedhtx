import { breakMeter, METER_SEGMENTS } from "@/lib/trio";
import { levelProgress } from "@/lib/elly/level-progress";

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

/** One "loading" pill per ticker: it fills as the price works through the levels on its side (green calls, red puts) and
 * is full once it is through all of them; the words beside it name the next level in the way, or how far past the last
 * one the price is. Display only. `plain`: on a selected row everything takes the row's text colour. */
export function LevelPill({ price, levels, dir, plain = false }: { price: number; levels: BreakLevels; dir: "LONG" | "SHORT" | null; plain?: boolean }) {
  const r = levelProgress(price, levels, dir);
  if (!r) return null;
  const N = 10, lit = r.done ? N : Math.min(N - 1, Math.max(1, Math.round(r.fill * N)));
  const on = plain ? "bg-on-brand" : r.long ? "bg-long" : "bg-short", off = plain ? "bg-on-brand/30" : r.long ? "bg-long/20" : "bg-short/20";
  const words = r.done ? `Past ${r.level} +${r.pct.toFixed(1)}%` : `${r.level} ${r.pct.toFixed(1)}% away`;
  return (
    <span data-testid="level-pill" data-done={r.done} data-lit={lit} title={(["PDL", "PML", "PMH", "PDH"] as const).filter((n) => levels[n] != null).map((n) => `${n} ${levels[n]!.toFixed(2)}`).join(" · ")} className="flex w-full min-w-0 items-center gap-2">
      <span aria-hidden className="flex h-2 min-w-0 flex-1 gap-px overflow-hidden rounded-full">{Array.from({ length: N }, (_, i) => <span key={i} className={`flex-1 ${i < lit ? on : off}`} />)}</span>
      <span className={`shrink-0 text-[10.5px] font-semibold leading-none tabular-nums ${plain ? "text-on-brand" : r.done ? (r.long ? "text-long" : "text-short") : "text-muted-foreground"}`}>{words}</span>
    </span>
  );
}
