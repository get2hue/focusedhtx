import { memo } from "react";
import { SideTag } from "@/components/PageChrome";
import { TickerIcon } from "@/components/TickerIcon";
import { entryRule, exitRule, SETUP_BET, touchesNeeded, tradeBrief, type Brief } from "@/lib/matty/brief";
import { contractTerm } from "@/lib/matty/contract";
import type { ChartBgId } from "@/lib/chart-bg";
import { TF_NAME, type Level, type Plan, type Signal } from "@/lib/matty/engine";
import { SetupChart } from "./SetupChart";
import { closeWord, entryAt, keyOf, pct, price, URGENCY_TONE, VIEW_WORD, type View } from "./shared";

type Check = { tone: "yes" | "no" | "wait" | "none"; text: string };
const CHECK_MARK: Record<Check["tone"], string> = { yes: "✓", no: "✕", wait: "◷", none: "–" };
const CHECK_TONE: Record<Check["tone"], string> = { yes: "text-long", no: "text-short", wait: "text-ready", none: "text-muted-foreground" };

/** The playbook's ranking questions, answered from what the scanner already found. */
function checksOf(s: Signal): Check[] {
  const fired = s.status === "TRIGGERED", need = touchesNeeded(s.setup);
  return [
    ...(s.touches > 0 ? [{ tone: s.touches >= need ? "yes" : "no", text: `${s.touches} ${s.setup === "Box" ? "bounces" : s.setup === "Get Money" ? "trapped-level touches" : "touches"}${s.touches >= need ? "" : ` (needs ${need})`}` } as Check] : []),
    { tone: fired ? "yes" : s.status === "READY" ? "wait" : "none", text: fired ? `${TF_NAME[s.confirmTf]} close confirmed` : s.status === "READY" ? `Waiting for the ${TF_NAME[s.confirmTf]} close` : "Not at the level" },
    { tone: s.t1 != null ? "yes" : "no", text: s.t1 != null ? "Target level ahead" : "No target level" },
    { tone: s.thin ? "yes" : "none", text: s.thin ? "Thin air to target" : "No thin zone" },
    { tone: "none", text: "Flow: no data" },
  ];
}

/** How far a fired trade has travelled from its entry to Target 1. */
function Track({ s, brief }: { s: Signal; brief: Brief }) {
  if (brief.progress == null || s.t1 == null) return null;
  const at = Math.round(brief.progress * 100);
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-[12px] font-semibold text-muted-foreground" role="img" aria-label={`${at}% of the way from the entry ${price(s.trigger)} to Target 1 ${price(s.t1)}`}>
      <span>In</span>
      <span className="relative h-2 rounded-full bg-muted">
        <span className={`absolute inset-y-0 left-0 rounded-full ${s.side === "Calls" ? "bg-long" : "bg-short"}`} style={{ width: `${Math.max(2, at)}%` }} />
      </span>
      <span>T1 · {at}% done</span>
    </div>
  );
}

/** One setup as a decision: what to do, the four prices, the chart, then the why. `lead` is the best one of the list, shown wide. */
function Card({ s, now, view, plan, levels, nowSec, dark, bg, onBg, lead = false }: { s: Signal; now: number; view: View; plan: Plan | undefined; levels: Level[]; nowSec: number; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void; lead?: boolean }) {
  const calls = s.side === "Calls", tone = calls ? "text-long" : "text-short", bet = SETUP_BET[s.setup];
  const brief = tradeBrief(s, now), entry = entryAt(s), ahead = s.status !== "TRIGGERED";
  const term = contractTerm(s, now, plan?.dayAtr ?? 0);
  const away = now > 0 ? (Math.abs(entry - now) / now) * 100 : 0;
  const outWord = s.setup === "Blind Man" ? `price ${calls ? "under" : "over"}` : `${TF_NAME[s.tf]} close ${calls ? "below" : "above"}`;
  const [headline, sub] = view === "MISSED" ? [`${brief.word}. Not an entry.`, brief.why]
    : ahead ? [`Enter only when ${entryRule(s)}.`, s.status === "READY" ? `${closeWord(s.confirmTf, nowSec)} · ${pct(away)} away` : `Not at the level yet · ${pct(away)} away`]
    : [`Entry is here: ${calls ? "calls" : "puts"} near ${price(s.trigger)}.`, brief.why];
  const tiles: [string, string, string, string][] = [
    [view === "MISSED" && ahead ? "Entry was" : ahead ? "Enter" : "In", price(entry), ahead ? `${pct(away)} away` : brief.sincePct == null ? "" : `${brief.sincePct >= 0 ? "+" : "−"}${pct(brief.sincePct)} since`, "text-brand"],
    ["Get out", price(s.stop), outWord, "text-short"],
    ["Trim · T1", price(s.t1), brief.toT1Pct == null ? "no level" : brief.toT1Pct < 0 ? "already passed" : `${pct(brief.toT1Pct)} to go`, "text-long"],
    ["Runner · T2", price(s.t2), s.t2 == null ? "no level" : "next level", "text-long"],
    ["Contract", `${term.days}+ days`, `stop ${s.premiumStop}`, "text-foreground"],
  ];
  return (
    <article id={`sig-${keyOf(s)}`} data-status={VIEW_WORD[view]} data-setup={s.setup} data-lead={lead ? "true" : undefined}
      className={`grid min-w-0 content-start gap-3 rounded-lg border-[1.5px] border-edge bg-card p-3 shadow-box sm:p-4 border-l-[6px] ${calls ? "border-l-long" : "border-l-short"} ${lead ? "lg:col-span-2 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr] lg:gap-x-5" : ""}`}>
      <div className="grid min-w-0 content-start gap-3">
        {lead && <p className="text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground">Best {VIEW_WORD[view].toLowerCase()}</p>}
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 pl-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            <h3 className={`flex items-center gap-2 font-extrabold leading-none ${lead ? "text-[28px]" : "text-[22px]"}`}><TickerIcon symbol={s.ticker} />{s.ticker}</h3>
            <SideTag long={calls} word={s.side} />
            <span title="Setup timeframe" className="inline-flex shrink-0 items-center rounded-md bg-foreground px-2.5 py-1 text-[13px] font-extrabold leading-none text-background">{TF_NAME[s.tf]}</span>
            <span className="text-[13.5px] font-bold text-muted-foreground">{s.setup} · {bet.kind}</span>
          </div>
          <div className="text-right leading-tight">
            <span className="block text-[11px] font-semibold text-muted-foreground">Now</span>
            <span className="block text-[17px] font-extrabold tabular-nums">{price(now)}</span>
          </div>
        </header>
        <div className="grid gap-1">
          <span data-testid="urgency" className={`justify-self-start rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold uppercase tracking-wide ${URGENCY_TONE[brief.urgency]}`}>{brief.word} · {brief.horizon}</span>
          <p data-testid="entry-rule" className={`font-bold leading-snug ${lead ? "text-[17px]" : "text-[15px]"}`}>{headline}</p>
          <p className="text-[12.5px] font-semibold text-muted-foreground">{sub}</p>
        </div>
        <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-md border border-divider bg-divider ${lead ? "sm:grid-cols-5 lg:grid-cols-2 xl:grid-cols-5" : "sm:grid-cols-5"}`}>
          {tiles.map(([label, value, more, cls], i) => (
            <div key={label} className={`grid content-start gap-0.5 bg-background px-2.5 py-2 ${i === 4 ? "col-span-2 sm:col-span-1" : ""} ${lead && i === 4 ? "lg:col-span-2 xl:col-span-1" : ""}`} {...(i === 4 ? { "data-testid": "contract-term" } : {})}>
              <dt className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted-foreground">{label}</dt>
              <dd className={`text-[16px] font-extrabold leading-tight tabular-nums ${cls}`}>{value}</dd>
              <dd className="text-[11.5px] leading-tight text-muted-foreground">{more}</dd>
            </div>
          ))}
        </dl>
        {!ahead && <Track s={s} brief={brief} />}
      </div>
      <div className={lead ? "min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1" : "min-w-0"}><SetupChart s={s} now={now} levels={levels} dark={dark} bg={bg} onBg={onBg} height={lead ? 440 : 300} /></div>
      <div className="grid min-w-0 content-start gap-3">
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] font-semibold" aria-label="Playbook checks">
          {checksOf(s).map((c) => <li key={c.text} className={c.tone === "none" ? "text-muted-foreground" : "text-foreground"}><span aria-hidden className={`mr-1 font-extrabold ${CHECK_TONE[c.tone]}`}>{CHECK_MARK[c.tone]}</span>{c.text}</li>)}
        </ul>
        {lead && plan && (plan.above || plan.below) && (
          <p className="text-[12.5px] text-muted-foreground" data-testid="two-way">
            <strong className="text-foreground">Two-way plan: </strong>
            {plan.above && <span>above <strong className="tabular-nums text-long">{price(plan.above.high)}</strong> calls{plan.callsTarget == null ? "" : ` to ${price(plan.callsTarget)}`}</span>}
            {plan.above && plan.below && " · "}
            {plan.below && <span>below <strong className="tabular-nums text-short">{price(plan.below.low)}</strong> puts{plan.putsTarget == null ? "" : ` to ${price(plan.putsTarget)}`}</span>}
          </p>
        )}
        <details className="border-t border-divider pt-2 text-[12.5px] text-muted-foreground">
          <summary className="cursor-pointer font-semibold text-foreground">Why · rules</summary>
          <div className="mt-2 grid gap-1.5">
            <p>{bet.bet}</p>
            <p>{s.reason}</p>
            <p>{s.detail}</p>
            <p data-testid="exit-rule"><strong className="text-foreground">Out if </strong>{exitRule(s)}, or the option is down {s.premiumStop.replace(/-/g, "")}.</p>
            <p><strong className="text-foreground">Contract: </strong>{term.why} An estimate from price, not an option quote.</p>
            <p className={tone}>Missed it? Don't chase. In it? Trim at T1, let the runner work.</p>
          </div>
        </details>
      </div>
    </article>
  );
}
export const SetupCard = memo(Card);
