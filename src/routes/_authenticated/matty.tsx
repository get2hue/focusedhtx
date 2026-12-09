import { createFileRoute } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dataDate, type DataDate } from "@/lib/data-date";
import { BackToTop, BriefNotice, NowTag, PageSelect, SideTag, ThemeBulb, usePageTheme, useCrispBox } from "@/components/PageChrome";
import { contractTerm } from "@/lib/matty/contract";
import { MATTY_CONFIG } from "@/lib/matty/config";
import { BATCH, loadDaily, loadFiveMinute, loadHourly, preloadFiveMinute, preloadScan } from "@/lib/matty/data";
import { atr, rankSignals, scanTicker, SETUPS, signalsToCsv, TF_NAME, toDaily, type Level, type ScanResult, type Setup, type Signal, type Status } from "@/lib/matty/engine";
import { POTTER_ALL } from "@/lib/potter/watchlist";

const TITLE = "Matty — levels scanner";
const DESCRIPTION = "Scans your watchlist the MattyDayTrades way: levels first, a two-way plan for every ticker, then Box, Gap Fill, Get Money and Blind Man setups. Scanner only — it never places trades.";

export const Route = createFileRoute("/_authenticated/matty")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MattyPage,
});

const EXTRA_KEY = "matty.extra";
/** The last finished scan, kept while the tab is open so coming back to this page shows it at once. */
let lastScan: { results: ScanResult[]; failed: string[]; scannedAt: string; dated: DataDate | null } | null = null;
/** A short pause that lets the page stay responsive while a long list is worked through. */
const breathe = () => new Promise<void>((r) => window.setTimeout(r, 0));
const MAX_EXTRA = 40;
const CARDS_STEP = 12;
const ROWS_STEP = 25;
/** Tickers scanned at once (each needs two or three downloads). */
const SCAN_WORKERS = 8;
const ALL_SET = new Set(POTTER_ALL);
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
const price = (n: number | null) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
const STATUS_WORD: Record<Status, string> = { TRIGGERED: "Fired", READY: "Ready", WATCH: "Watch" };
type StatusFilter = Status | "All";
const STATUS_FILTERS: StatusFilter[] = ["TRIGGERED", "READY", "WATCH", "All"];
const STATUS_HELP: Record<StatusFilter, string> = {
  TRIGGERED: "Fired: the trigger happened on a closed candle.",
  READY: "Ready: price is at the level and needs the closing candle.",
  WATCH: "Watch: the setup exists but price is not at the trigger yet — nothing to do.",
  All: "Every setup together: fired, ready and watch.",
};

/** The 5-minute feed is only worth downloading when a gap is open or price is close to a major level. */
const SETUP_HELP: [string, string][] = [
  ["All setups", "Every setup type together."],
  ["Box", "Price went sideways between a top and a floor. It fires when a candle closes outside the box."],
  ["Gap Fill", "The stock opened away from yesterday's close. The trade is back toward that close to fill the gap."],
  ["Get Money", "One huge candle that ran too far. The trade is the fade: a big push up means Puts, a big drop means Calls."],
  ["Blind Man", "Price pokes past a major level, grabs the stops, then a 5-minute candle closes back. The trade goes with the snap-back."],
];
const SIGNAL_HELP: [string, string][] = [
  ["Fired", "The trigger happened on a closed candle. These are the trades."],
  ["Ready", "Price is at the level and only needs the closing candle."],
  ["Watch", "The setup exists but price is not at the trigger yet. Nothing to do."],
  ["All", "Fired, Ready and Watch together."],
];

function needsFiveMinute(r: ScanResult, dayAtr: number): boolean {
  if (r.signals.some((s) => s.setup === "Gap Fill")) return true;
  const p = r.plan.price;
  return r.levels.some((l) => l.major && l.tf !== "1H" && Math.min(Math.abs(p - l.low), Math.abs(p - l.high)) <= 1.5 * dayAtr);
}

function MattyPage() {
  const [extras, setExtras] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [dark, toggleTheme] = usePageTheme();
  const [results, setResults] = useState<ScanResult[]>(() => lastScan?.results ?? []);
  const [failed, setFailed] = useState<string[]>(() => lastScan?.failed ?? []);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scannedAt, setScannedAt] = useState(() => lastScan?.scannedAt ?? "");
  const [dated, setDated] = useState<DataDate | null>(() => lastScan?.dated ?? null);
  const [status, setStatus] = useState<StatusFilter>("TRIGGERED");
  const [setup, setSetup] = useState<Setup | "All">("All");
  const [cardLimit, setCardLimit] = useState(CARDS_STEP);
  const [allRows, setAllRows] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const runId = useRef(0);
  const watchlist = useMemo(() => [...POTTER_ALL, ...extras], [extras]);

  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(EXTRA_KEY) ?? "null");
      if (Array.isArray(saved)) setExtras([...new Set(saved.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !ALL_SET.has(s)))].slice(0, MAX_EXTRA));
    } catch { /* keep the All list */ }
    setReady(true);
  }, []);

  const scan = useCallback(async (list: string[]) => {
    const id = ++runId.current;
    setProgress({ done: 0, total: list.length });
    const now = Math.floor(Date.now() / 1000);
    const found: ScanResult[] = [], bad: string[] = [], stamps: number[] = [];
    const order = new Map(list.map((sym, i) => [sym, i]));
    const publish = () => { const sorted = found.slice().sort((x, y) => (order.get(x.plan.ticker) ?? 0) - (order.get(y.plan.ticker) ?? 0)); setResults(sorted); return sorted; };
    let next = 0, done = 0;
    const worker = async () => {
      while (next < list.length && id === runId.current) {
        // Several stocks' history arrives in one request; each is then read from what came back.
        const chunk = list.slice(next, (next += BATCH));
        await preloadScan(chunk);
        // First pass without intraday candles; the stocks that need 5-minute bars then get them in one request.
        const first = new Map<string, { daily: Awaited<ReturnType<typeof loadDaily>>; hourly: Awaited<ReturnType<typeof loadHourly>>; r: ScanResult }>();
        await Promise.all(chunk.map(async (sym) => {
          try {
            const [daily, hourly] = await Promise.all([loadDaily(sym), loadHourly(sym)]);
            first.set(sym, { daily, hourly, r: scanTicker(sym, daily, hourly, [], now) });
          } catch { /* counted as failed below */ }
        }));
        if (id !== runId.current) return;
        const intraday = new Set(chunk.filter((sym) => { const f = first.get(sym); return f && needsFiveMinute(f.r, atr(toDaily(f.daily), MATTY_CONFIG.atrPeriod)); }));
        if (intraday.size) await preloadFiveMinute([...intraday]);
        for (const sym of chunk) {
        if (id !== runId.current) return;
        try {
          const f = first.get(sym);
          if (!f) throw new Error("no prices");
          const { daily, hourly } = f;
          let r = f.r;
          if (intraday.has(sym)) {
            try { r = scanTicker(sym, daily, hourly, await loadFiveMinute(sym), now); } catch { /* keep the result without intraday entries */ }
          }
          found.push(r);
          stamps.push(Math.max(daily[daily.length - 1]?.t ?? 0, hourly[hourly.length - 1]?.t ?? 0));
        } catch { bad.push(sym); }
        done += 1;
        if (id === runId.current) {
          setProgress({ done, total: list.length });
          // A finished scan stays up until the new one is complete.
          if ((done === BATCH || done % 96 === 0) && !lastScan) publish();
        }
        if (done % 8 === 0) await breathe();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(SCAN_WORKERS, list.length) }, worker));
    if (id !== runId.current) return;
    const sorted = publish();
    setFailed(bad);
    const at = new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });
    setScannedAt(at);
    const dated = dataDate(stamps, Date.now());
    setDated(dated);
    setProgress(null);
    lastScan = { results: sorted, failed: bad, scannedAt: at, dated };
  }, []);

  useEffect(() => { if (ready) void scan(watchlist); return () => { runId.current++; }; }, [ready, watchlist, scan]);
  // The scan runs again by itself every ten minutes of the regular session (prices are kept that long), so a setup is not waiting on a manual rescan.
  useEffect(() => {
    if (!ready) return;
    const timer = window.setInterval(() => {
      const p: Record<string, string> = {};
      for (const part of new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date())) p[part.type] = part.value;
      const min = Number(p["hour"]) * 60 + Number(p["minute"]);
      if (document.visibilityState === "visible" && p["weekday"] !== "Sat" && p["weekday"] !== "Sun" && min >= 570 && min < 965) void scan(watchlist);
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [ready, watchlist, scan]);

  const save = (list: string[]) => {
    setExtras(list);
    try { window.localStorage.setItem(EXTRA_KEY, JSON.stringify(list)); } catch { /* storage is optional */ }
  };
  const add = () => {
    const typed = [...new Set(draft.toUpperCase().split(/[\s,]+/).filter((s) => TICKER.test(s)))];
    const already = typed.filter((s) => watchlist.includes(s));
    const syms = typed.filter((s) => !watchlist.includes(s));
    if (syms.length) save([...extras, ...syms].slice(0, MAX_EXTRA));
    setNote(already.length ? `Already on the list: ${already.join(", ")}` : "");
    setDraft("");
  };

  const signals = useMemo(() => rankSignals(results.flatMap((r) => r.signals)), [results]);
  // The banner: the best fired setup of the scan (the ranking's first), with the contract length it needs.
  const call = useMemo(() => {
    const s = signals.find((x) => x.status === "TRIGGERED");
    const plan = s && results.find((r) => r.plan.ticker === s.ticker)?.plan;
    return s && plan ? { s, now: s.bars.at(-1)?.c ?? plan.price, term: contractTerm(s, s.bars.at(-1)?.c ?? plan.price, plan.dayAtr) } : null;
  }, [signals, results]);
  const showCall = () => {
    if (!call) return;
    setStatus("TRIGGERED"); setSetup("All");
    const id = `sig-${call.s.ticker}-${call.s.setup}-${call.s.tf}`.replace(/\s/g, "");
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const bySetup = signals.filter((s) => setup === "All" || s.setup === setup);
  const shown = bySetup.filter((s) => status === "All" || s.status === status);
  const count = (f: StatusFilter) => bySetup.filter((s) => f === "All" || s.status === f).length;
  const downloadCsv = () => {
    const url = URL.createObjectURL(new Blob([signalsToCsv(signals)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "matty-signals.csv"; a.click();
    URL.revokeObjectURL(url);
  };
  const pill = (on: boolean) => `rounded-full border shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="matty" />
        <p className="order-last min-w-0 basis-full text-[12px] text-muted-foreground sm:text-[12.5px] lg:order-none lg:flex-1 lg:basis-0" role="status">
          {progress ? `Scanning ${progress.done}/${progress.total}…` : scannedAt ? `Updated ${scannedAt} ET · every 10m when open` : "Loading prices…"}
          {dated && <span data-testid="data-date" className="font-semibold text-foreground"> · Prices {dated.label} · {dated.onDay === dated.total ? `all ${dated.total} tickers` : `${dated.onDay}/${dated.total} on date`}</span>}
        </p>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" onClick={() => void scan(watchlist)} disabled={Boolean(progress)} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Scan again</button>
          <button type="button" onClick={downloadCsv} disabled={!signals.length} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Download CSV</button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1200px] gap-5 px-3 py-4 sm:gap-7 sm:px-6 sm:py-6">
        {call && (
          <section aria-label="Best setup now" aria-live="polite" className={`grid gap-1.5 rounded-lg p-3 text-background shadow-box sm:px-4 ${call.s.side === "Calls" ? "bg-long" : "bg-short"}`}>
            <span className="text-[11.5px] font-extrabold uppercase tracking-[0.14em] opacity-90">Best setup to take{scannedAt ? ` · scanned ${scannedAt} ET` : " · still scanning"}</span>
            <button type="button" onClick={showCall} className="grid gap-1 text-left" aria-label={`${call.s.ticker} ${call.s.side}. Show its card`}>
              <span className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-background px-2.5 py-0.5 text-[12.5px] font-extrabold uppercase tracking-wide text-foreground">{call.s.side === "Calls" ? "▲ Calls" : "▼ Puts"}</span>
                <span className="text-[19px] font-extrabold leading-tight sm:text-[23px]">{call.s.ticker} — {call.s.setup} · {TF_NAME[call.s.tf]}</span>
                <span className="text-[15px] font-bold tabular-nums">Now {price(call.now)}</span>
              </span>
              <span className="text-[14px] font-semibold tabular-nums">Fired at {price(call.s.trigger)} · Stop {price(call.s.stop)} · Target 1 {price(call.s.t1)} · Target 2 {price(call.s.t2)} · Premium stop {call.s.premiumStop}</span>
              <span className="text-[15px] font-extrabold" data-testid="contract-term">Contract: {call.term.label}</span>
              <span className="text-[13px] font-semibold opacity-95">{call.term.why} An estimate from the price chart, not from option prices.</span>
            </button>
          </section>
        )}
        {!call && progress && <p role="status" className="grid min-h-[8.5rem] place-items-center rounded-lg border border-edge bg-card p-3 text-[14px] font-semibold text-muted-foreground shadow-box">Finding the best setup…</p>}
        <section aria-label="Watchlist" className="grid gap-2">
          <h2 className="text-[13px] font-bold text-muted-foreground">Watchlist</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-brand bg-brand shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1 text-on-brand">All · {POTTER_ALL.length} stocks</span>
            {extras.map((sym) => (
              <span key={sym} className="inline-flex items-center gap-1 rounded-full border border-pill bg-card shadow-box py-1 pl-3 pr-1 text-[13px] font-semibold">
                {sym}
                <button type="button" aria-label={`Remove ${sym}`} onClick={() => save(extras.filter((s) => s !== sym))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button>
              </span>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add ticker" aria-label="Add ticker" className="w-28 rounded-full border border-pill bg-card shadow-box px-3 py-1 text-[13px]" />
              <button type="submit" className="rounded-full bg-foreground shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1 text-background">Add</button>
            </form>
          </div>
        </section>

        <section aria-label="Signals" className="grid gap-4">
          <div className="grid gap-2">
            <button type="button" aria-expanded={helpOpen} aria-controls="matty-filter-help" onClick={() => setHelpOpen(!helpOpen)} className="inline-flex items-center gap-2 justify-self-start rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1">
              <span aria-hidden="true" className="grid size-4 place-items-center rounded-full bg-brand text-[11px] font-bold text-on-brand">?</span>
              What the filters mean
              <span aria-hidden="true" className={`text-[10px] text-muted-foreground transition-transform ${helpOpen ? "rotate-180" : ""}`}>▼</span>
            </button>
            {helpOpen && (
              <div id="matty-filter-help" className="grid gap-4 rounded-lg border-[1.5px] border-edge bg-card shadow-box p-3 text-[13.5px] sm:grid-cols-2 sm:p-4">
                {([["Setup", SETUP_HELP], ["Signals", SIGNAL_HELP]] as const).map(([title, rows]) => (
                  <div key={title} className="grid content-start gap-1.5">
                    <h3 className="text-[13px] font-bold text-muted-foreground">{title}</h3>
                    <dl className="grid gap-1.5">
                      {rows.map(([name, text]) => (
                        <div key={name}><dt className="inline font-bold">{name}: </dt><dd className="inline text-muted-foreground">{text}</dd></div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div role="group" aria-label="Setup" className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-[13px] font-bold text-muted-foreground">Setup</span>
            {(["All", ...SETUPS] as const).map((s) => (
              <button key={s} type="button" aria-pressed={setup === s} onClick={() => { setSetup(s); setCardLimit(CARDS_STEP); }} className={pill(setup === s)}>{s === "All" ? "All setups" : s}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-lg font-bold">Signals</h2>
            {STATUS_FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={status === f} onClick={() => { setStatus(f); setCardLimit(CARDS_STEP); }} className={pill(status === f)}>
                {f === "All" ? "All" : STATUS_WORD[f]} ({count(f)})
              </button>
            ))}
          </div>
          <p className="text-[13px] text-muted-foreground">{STATUS_HELP[status]}</p>
          {!progress && shown.length === 0 && (
            <p className="rounded-lg border border-edge bg-card shadow-box p-5 text-[15px]">
              {bySetup.length ? "Nothing here right now. Pick another filter to see the rest." : "No setups on this watchlist right now. The two-way plan below shows where each ticker sits."}
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {shown.slice(0, cardLimit).map((s) => <MemoSignalCard key={`${s.ticker}-${s.setup}-${s.tf}`} s={s} />)}
          </div>
          {shown.length > cardLimit && (
            <button type="button" onClick={() => setCardLimit(cardLimit + CARDS_STEP)} className="justify-self-center rounded-full border border-pill bg-card shadow-box px-5 py-2 text-[13px] font-semibold">
              Show more ({shown.length - cardLimit} left)
            </button>
          )}
        </section>

        <section aria-label="Two-way plan" className="grid gap-3">
          <h2 className="text-lg font-bold">Two-way plan <span className="text-[13px] font-medium text-muted-foreground">· the market picks the side by breaking a level</span></h2>
          <div className="overflow-x-auto rounded-lg border border-edge bg-card shadow-box">
            <table className="w-full text-left text-[13px] sm:min-w-[720px] sm:text-[13.5px]">
              <thead className="text-muted-foreground">
                <tr>{["Ticker", "Price", "Calls above", "Puts below", ...SETUPS].map((h, i) => <th key={h} className={`px-2 py-2 font-semibold sm:px-3 ${i > 3 ? "hidden sm:table-cell" : ""}`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {(allRows ? results : results.slice(0, ROWS_STEP)).map(({ plan }) => (
                  <tr key={plan.ticker} className="border-t border-divider align-top">
                    <td className="px-2 py-2 font-bold sm:px-3">{plan.ticker}</td>
                    <td className="px-2 py-2 tabular-nums sm:px-3">{price(plan.price)}</td>
                    <td className="px-2 py-2 sm:px-3"><PlanSide level={plan.above} target={plan.callsTarget} tone="text-long" /></td>
                    <td className="px-2 py-2 sm:px-3"><PlanSide level={plan.below} target={plan.putsTarget} tone="text-short" /></td>
                    {SETUPS.map((name) => {
                      const st = plan.status[name];
                      return <td key={name} className={`hidden px-3 py-2 sm:table-cell ${st === "TRIGGERED" ? "font-bold text-brand" : st === "READY" ? "font-bold text-ready" : "text-muted-foreground"}`}>{st ? STATUS_WORD[st] : "—"}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {results.length > ROWS_STEP && (
            <button type="button" onClick={() => setAllRows(!allRows)} className="justify-self-center rounded-full border border-pill bg-card shadow-box px-5 py-2 text-[13px] font-semibold">
              {allRows ? "Show fewer" : `Show all ${results.length}`}
            </button>
          )}
        </section>

        <p className="max-w-[80ch] text-[13px] text-muted-foreground">
          Scanner only: it finds and ranks setups and never places a trade. Position size is your decision. Unavailable here (no data provider connected, so nothing is made up): options flow, unusual volume, gamma and the SPX module, live option prices (premium stops are shown as percentages only) and 3-minute candles (Blind Man entries use 5-minute closes).
        </p>
      </main>
      <BriefNotice text={note || (failed.length ? `No prices for ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` +${failed.length - 3}` : ""} — skipped` : "")} />
      <BackToTop />
    </div>
  );
}

function PlanSide({ level, target, tone }: { level: Level | null; target: number | null; tone: string }) {
  if (!level) return <span className="text-muted-foreground">No level</span>;
  return (
    <>
      <strong className={`tabular-nums ${tone}`}>{price(level.low)}–{price(level.high)}</strong>
      <span className="block text-[12px] text-muted-foreground">{TF_NAME[level.tf]} · {level.touches} {level.touches === 1 ? "touch" : "touches"}{level.major ? "" : " (minor)"} · target {price(target)}</span>
    </>
  );
}

function SignalCard({ s }: { s: Signal }) {
  const calls = s.side === "Calls";
  const tone = calls ? "text-long" : "text-short";
  const fired = s.status === "TRIGGERED";
  const statusClass = fired ? (calls ? "bg-long text-background" : "bg-short text-background") : s.status === "READY" ? "bg-ready text-background" : "bg-muted text-muted-foreground";
  const stats: [string, string][] = [
    [fired ? "Fired at" : "Trigger", price(s.trigger)],
    ["Stop (level)", price(s.stop)],
    ["Target 1 (trim)", price(s.t1)],
    ["Target 2 (runner)", price(s.t2)],
    ["Premium stop", s.premiumStop],
  ];
  return (
    <article id={`sig-${s.ticker}-${s.setup}-${s.tf}`.replace(/\s/g, "")} data-status={STATUS_WORD[s.status]} data-setup={s.setup} className={`grid min-w-0 content-start gap-3 rounded-lg border-[1.5px] border-edge bg-card shadow-box p-3 sm:p-4 border-l-[5px] ${calls ? "border-l-long" : "border-l-short"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xl font-bold">{s.ticker}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${statusClass}`}>{STATUS_WORD[s.status]}</span>
        <SideTag long={calls} word={s.side} />
        <span className={`text-[15px] font-bold ${tone}`}>{s.setup}</span>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[12px] font-semibold">{TF_NAME[s.tf]}</span>
        <NowTag now={s.bars.at(-1)?.c} trigger={s.trigger} long={calls} fired={fired} />
      </div>
      <p className="text-[14.5px]">{s.reason}</p>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11.5px] font-semibold text-muted-foreground">{label}</dt>
            <dd className={`text-[16px] font-bold tabular-nums ${tone}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] text-muted-foreground">
        Level zone <strong className="text-foreground">{price(s.zoneLow)}–{price(s.zoneHigh)}</strong>
        {s.touches > 0 && <> · {s.touches} {s.touches === 1 ? "touch" : "touches"}</>} · {s.thin ? "thin price action on the way to target" : "no thin zone in the path"} · options flow: unavailable
      </p>
      <p className="text-[13px] text-muted-foreground">{s.detail}</p>
      {s.bars.length > 1 && <LevelChart s={s} />}
      {fired && <p className="text-[13px] font-semibold">Do not chase a missed entry. Do not exit a valid trade early — trim at target 1, let runners work.</p>}
    </article>
  );
}

/** The level zone, trigger, stop and targets drawn over the candles. */
const MemoSignalCard = memo(SignalCard);

function LevelChart({ s }: { s: Signal }) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(600);
  const H = 240, padR = 92, padY = 12;
  const bars = s.bars;
  if (bars.length < 2) return null;
  const sameStop = Math.abs(s.stop - s.trigger) < 1e-9;
  const lines = [
    { p: s.trigger, label: sameStop ? "Trigger/Stop" : "Trigger", cls: "stroke-brand fill-brand" },
    ...(sameStop ? [] : [{ p: s.stop, label: "Stop", cls: "stroke-short fill-short" }]),
    ...(s.t1 == null ? [] : [{ p: s.t1, label: "T1", cls: "stroke-long fill-long" }]),
    ...(s.t2 == null ? [] : [{ p: s.t2, label: "T2", cls: "stroke-long fill-long" }]),
  ];
  const all = [...bars.flatMap((b) => [b.h, b.l]), s.zoneLow, s.zoneHigh, ...lines.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const y = (p: number) => padY + ((hi - p) / (hi - lo || 1)) * (H - 2 * padY);
  const step = (W - padR) / bars.length;
  const x = (i: number) => (i + 0.5) * step;
  const zoneX = Math.max(0, bars.findIndex((b) => b.t >= (s.zoneFrom ?? 0))) * step;
  const labels = lines.map((l) => ({ text: `${l.label} ${price(l.p)}`, at: y(l.p), cls: l.cls })).sort((a, b) => a.at - b.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 12) labels[i]!.at = labels[i - 1]!.at + 12;
  return (
    <div ref={holder} className="min-w-0 overflow-hidden">
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={snap} className="block rounded-md bg-chart-surface ring-1 ring-inset ring-border" role="img" aria-label={`${s.ticker} ${TF_NAME[s.chartTf]} candles with the level zone, trigger, stop and targets`}>
      <rect x={Math.round(zoneX) + 0.5} y={Math.round(y(s.zoneHigh)) + 0.5} width={Math.round(W - padR - zoneX) - 1} height={Math.max(2, Math.round(y(s.zoneLow) - y(s.zoneHigh)))} className="fill-foreground/10 stroke-foreground/50" strokeWidth={1} />
      {bars.map((b, i) => (
        <g key={b.t} className={b.c >= b.o ? "stroke-long fill-long" : "stroke-short fill-short"}>
          <line x1={Math.round(x(i)) + 0.5} x2={Math.round(x(i)) + 0.5} y1={Math.round(y(b.h))} y2={Math.round(y(b.l))} strokeWidth={1} shapeRendering="crispEdges" />
          <rect x={Math.round(x(i)) + 0.5 - Math.max(1, Math.round(step * 0.32)) - 0.5} y={Math.round(y(Math.max(b.o, b.c)))} width={Math.max(1, Math.round(step * 0.32)) * 2 + 1} height={Math.max(1, Math.round(Math.abs(y(b.o) - y(b.c))))} stroke="none" shapeRendering="crispEdges" />
        </g>
      ))}
      {lines.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={Math.round(y(l.p)) + 0.5} y2={Math.round(y(l.p)) + 0.5} strokeWidth={1} strokeDasharray="2 3" shapeRendering="crispEdges" className={l.cls} />)}
      {labels.map((l) => <text key={l.text} x={W - padR + 4} y={l.at + 3} stroke="none" className={`text-[10px] font-semibold ${l.cls.replace(/stroke-\S+\s*/, "")}`}>{l.text}</text>)}
      <text x={4} y={H - 4} className="fill-muted-foreground text-[10px] font-semibold">{TF_NAME[s.chartTf]} candles</text>
    </svg>
    </div>
  );
}
