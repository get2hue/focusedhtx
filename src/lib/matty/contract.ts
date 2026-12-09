import { MATTY_CONFIG, type MattyConfig } from "./config";
import type { Signal } from "./engine";

export type ContractTerm = { days: number; tradingDays: number | null; label: string; why: string };

/**
 * How long a contract a setup needs: an estimate from the setup's own numbers, never an option quote.
 * Target 1's distance at the stock's usual daily range gives the trading days the move may take; the
 * contract gets `cushion` times that in calendar days, at least the floor for the setup's timeframe.
 */
export function contractTerm(s: Pick<Signal, "setup" | "tf" | "trigger" | "t1">, price: number, dayAtr: number, cfg: MattyConfig = MATTY_CONFIG): ContractTerm {
  const { cushion, maxDays, minDays } = cfg.contract;
  // A Blind Man entry is a day trade whatever timeframe its level is from.
  const floor = s.setup === "Blind Man" ? minDays["5m"] : minDays[s.tf];
  const from = Number.isFinite(price) ? price : s.trigger;
  const tradingDays = s.t1 != null && dayAtr > 0 ? Math.max(1, Math.ceil(Math.abs(s.t1 - from) / dayAtr)) : null;
  const need = tradingDays == null ? floor : Math.ceil((tradingDays * cushion * 7) / 5);
  const days = Math.min(maxDays, Math.max(floor, need));
  const label = days <= 3 ? `${days}+ days to expiry (this week's contract; next week's if expiry is tomorrow)` : days <= 9 ? `${days}+ days to expiry (about 1 week out)` : `${days}+ days to expiry (about ${Math.round(days / 7)} weeks out)`;
  const why = tradingDays == null
    ? `No target to measure, so the minimum for a ${s.setup} setup is used.`
    : `Target 1 is about ${tradingDays} trading day${tradingDays === 1 ? "" : "s"} away at its usual daily range; the contract gets ${cushion}× that, and at least ${floor} days for this setup.`;
  return { days, tradingDays, label, why };
}
