import { feedNotice, staleSymbols } from "@/lib/no-source";
import { IconHint } from "@/components/trio/IconHint";
import { createFileRoute } from "@tanstack/react-router";
import { TickerIcon } from "@/components/TickerIcon";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen } from "lucide-react";
import { z } from "zod";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dataDate, type DataDate } from "@/lib/data-date";
import { BackToTop, BriefNotice, PageSelect, ThemeBulb, usePageTheme, PageMenu } from "@/components/PageChrome";
import { DEFAULT_CHART_BG, isChartBg, type ChartBgId } from "@/lib/chart-bg";
import { SetupCard } from "@/components/matty/SetupCard";
import { closeWord, keyOf, price, viewOf, VIEW_WORD, type View } from "@/components/matty/shared";
import { entryRule, nextClose, orderPlans, rankUpcoming, SETUP_BET } from "@/lib/matty/brief";
import { MATTY_CONFIG } from "@/lib/matty/config";
import { needsFiveMinute, onBlindWatch } from "@/lib/matty/intraday";
import { useSessionLog, type Observed } from "@/hooks/use-session-log";
import { sessionAt } from "@/lib/session/log";
import { mattyFired } from "@/lib/session/replay";
import { BATCH, loadDaily, loadFiveMinute, loadHourly, loadLivePrices, preloadFiveMinute, preloadScan } from "@/lib/matty/data";
import { rankSignals, scanTicker, ACTIVE_SETUPS as SETUPS, TF_NAME, type Level, type ScanResult, type Setup, type Signal, type Status } from "@/lib/matty/engine";
import { POTTER_ALL } from "@/lib/potter/watchlist";
import { matchesTimeframe, selectedTimeframes, TIMEFRAMES } from "@/lib/matty/timeframe-filter";

const TITLE = "Matty — levels scanner";
const DESCRIPTION = "Scans your watchlist the MattyDayTrades way: levels first, a two-way plan for every ticker, then Box, Get Money and Blind Man setups on the monthly, weekly, daily and 4H charts. Scanner only — it never places trades.";

export const Route = createFileRoute("/_authenticated/matty")({
  validateSearch: z.object({ tfs: z.array(z.string()).default([]).catch([]) }),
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

const EXTRA_KEY = "matty.extra", BG_KEY = "matty.chartBg";
/** The last finished scan, kept while the tab is open so coming back to this page shows it at once. */
let lastScan: { results: ScanResult[]; failed: string[]; stale: string[]; scannedAt: string; dated: DataDate | null } | null = null;
/** A short pause that lets the page stay responsive while a long list is worked through. */
const breathe = () => new Promise<void>((r) => window.setTimeout(r, 0));
const MAX_EXTRA = 40;
const CARDS_STEP = 8;
const ROWS_STEP = 25;
/** Tickers scanned at once (each needs two or three downloads). */
const SCAN_WORKERS = 8;
const ALL_SET = new Set(POTTER_ALL);
const NO_LEVELS: Level[] = [];
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
const STATUS_WORD: Record<Status, string> = { TRIGGERED: "Fired", READY: "Ready", WATCH: "Watch" };
const STATES: [View, string, string][] = [
  ["READY", "Coming up", "Price is at the level. The entry is the next closing candle."],
  ["TRIGGERED", "Just fired", "The candle closed and most of the move is still ahead."],
  ["WATCH", "Watch", "Not at the trigger yet. Mark the level, nothing to do."],
];
/** Tickers refreshed every minute while the market is open: anything Ready or Fired, any inside the Blind Man watch radius of a major level, and Watch setups this close (percent) to their trigger. */
const LIVE_MAX = 80, LIVE_NEAR_PCT = 1, SOUND_KEY = "focused.sound";
const marketOpen = () => nextClose("5m", Date.now() / 1000) != null;
function chime() {
  try {
    const ctx = new AudioContext();
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = 880; gain.gain.value = 0.15;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.25); osc.stop(ctx.currentTime + i * 0.25 + 0.16);
    }
    window.setTimeout(() => void ctx.close(), 1200);
  } catch { /* sound is optional */ }
}
type SideFilter = "Calls" | "Puts" | "All";

function MattyPage() {
  const { tfs } = Route.useSearch();
  const navigate = Route.useNavigate();
  const selectedTfs = selectedTimeframes(tfs);
  const selectTfs = (values: string[]) => {
    setCardLimit(CARDS_STEP);
    void navigate({ search: (prev) => ({ ...prev, tfs: values }) });
  };
  const [extras, setExtras] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [dark, toggleTheme] = usePageTheme();
  const [chartBg, setChartBg] = useState<ChartBgId>(DEFAULT_CHART_BG);
  const [results, setResults] = useState<ScanResult[]>(() => lastScan?.results ?? []);
  const [failed, setFailed] = useState<string[]>(() => lastScan?.failed ?? []);
  // Tickers whose newest price is from an earlier day than the rest; named in the top bar until a scan finds them current.
  const [stale, setStale] = useState<string[]>(() => lastScan?.stale ?? []);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scannedAt, setScannedAt] = useState(() => lastScan?.scannedAt ?? "");
  const [dated, setDated] = useState<DataDate | null>(() => lastScan?.dated ?? null);
  const [status, setStatus] = useState<View | null>(null);
  const [sound, setSound] = useState(false);
  const [canNotify, setCanNotify] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const resultsRef = useRef(results), scanningRef = useRef(false), fiveRef = useRef(new Set<string>()), seenReady = useRef<Set<string> | null>(null);
  resultsRef.current = results;
  const [side, setSide] = useState<SideFilter>("All");
  const [setup, setSetup] = useState<Setup | "All">("All");
  const [cardLimit, setCardLimit] = useState(CARDS_STEP);
  const [allRows, setAllRows] = useState(false);
  const runId = useRef(0);
  const watchlist = useMemo(() => [...POTTER_ALL, ...extras], [extras]);

  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(EXTRA_KEY) ?? "null");
      if (Array.isArray(saved)) setExtras([...new Set(saved.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !ALL_SET.has(s)))].slice(0, MAX_EXTRA));
      const bg = window.localStorage.getItem(BG_KEY);
      if (isChartBg(bg)) setChartBg(bg);
    } catch { /* keep the All list */ }
    try { setSound(window.localStorage.getItem(SOUND_KEY) === "on"); } catch { /* sound stays off */ }
    setCanNotify(typeof Notification !== "undefined" && Notification.permission === "granted");
    setReady(true);
  }, []);

  const scan = useCallback(async (list: string[]) => {
    const id = ++runId.current;
    scanningRef.current = true;
    setProgress({ done: 0, total: list.length });
    const now = Math.floor(Date.now() / 1000);
    const found: ScanResult[] = [], bad: string[] = [], stamps: number[] = [], newest: [string, number][] = [];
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
        const intraday = new Set(chunk.filter((sym) => { const f = first.get(sym); return f && needsFiveMinute(f.r); }));
        if (intraday.size) await preloadFiveMinute([...intraday]);
        for (const sym of chunk) {
        if (id !== runId.current) return;
        try {
          const f = first.get(sym);
          if (!f) throw new Error("no prices");
          const { daily, hourly } = f;
          let r = f.r;
          if (intraday.has(sym)) {
            try { r = scanTicker(sym, daily, hourly, await loadFiveMinute(sym), now); fiveRef.current.add(sym); } catch { /* keep the result without intraday entries */ }
          }
          found.push(r);
          stamps.push(Math.max(daily[daily.length - 1]?.t ?? 0, hourly[hourly.length - 1]?.t ?? 0)); newest.push([sym, Math.max(daily[daily.length - 1]?.t ?? 0, hourly[hourly.length - 1]?.t ?? 0)]);
        } catch { bad.push(sym); }
        done += 1;
        if (id === runId.current) {
          setProgress({ done, total: list.length });
          // A finished scan stays up until the new one is complete.
          // Publish once at completion so partial scans do not replace the best visible setup repeatedly.
        }
        if (done % 8 === 0) await breathe();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(SCAN_WORKERS, list.length) }, worker));
    if (id !== runId.current) return;
    const sorted = publish();
    setFailed(bad);
    const old = staleSymbols(newest);
    setStale(old);
    const at = new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });
    setScannedAt(at);
    const dated = dataDate(stamps, Date.now());
    setDated(dated);
    setProgress(null);
    scanningRef.current = false;
    lastScan = { results: sorted, failed: bad, stale: old, scannedAt: at, dated };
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

  // Between scans, the tickers that can enter next get a fresh price every minute: the heads-up must come before the close, not after it.
  useEffect(() => {
    if (!ready) return;
    const pull = async () => {
      setNowSec(Math.floor(Date.now() / 1000));
      if (scanningRef.current || !marketOpen() || document.visibilityState !== "visible") return;
      // Ready and Fired lead the list, so the cap never drops an entry for a level that is only close.
      const urgent = (r: ScanResult) => r.signals.some((x) => !x.late && x.status !== "WATCH");
      const picked = resultsRef.current.filter((r) => urgent(r) || onBlindWatch(r) || r.signals.some((x) => !x.late && Math.abs(r.plan.price - x.trigger) / r.plan.price * 100 <= LIVE_NEAR_PCT))
        .sort((a, b) => Number(urgent(b)) - Number(urgent(a))).slice(0, LIVE_MAX);
      const hot = picked.map((r) => r.plan.ticker);
      if (!hot.length) return;
      // A ticker that came within reach of a level after the full scan gets its 5-minute candles now: without them no sweep can be read.
      const wantFive = picked.filter((r) => !fiveRef.current.has(r.plan.ticker) && needsFiveMinute(r)).map((r) => r.plan.ticker);
      for (let i = 0; i < wantFive.length; i += BATCH) await preloadFiveMinute(wantFive.slice(i, i + BATCH));
      for (const sym of wantFive) fiveRef.current.add(sym);
      const prices = await loadLivePrices(hot), now = Math.floor(Date.now() / 1000), fresh = new Map<string, ScanResult>();
      await Promise.all(hot.map(async (sym) => {
        const live = prices.get(sym);
        if (live == null) return;
        try {
          const [daily, hourly] = await Promise.all([loadDaily(sym), loadHourly(sym)]);
          fresh.set(sym, scanTicker(sym, daily, hourly, fiveRef.current.has(sym) ? await loadFiveMinute(sym).catch(() => []) : [], now, MATTY_CONFIG, live));
        } catch { /* keeps the scan's result */ }
      }));
      if (fresh.size && !scanningRef.current) setResults((prev) => prev.map((r) => fresh.get(r.plan.ticker) ?? r));
    };
    const timer = window.setInterval(() => void pull(), 60_000);
    return () => window.clearInterval(timer);
  }, [ready]);

  const save = (list: string[]) => {
    setExtras(list);
    try { window.localStorage.setItem(EXTRA_KEY, JSON.stringify(list)); } catch { /* storage is optional */ }
  };
  const changeChartBg = (bg: ChartBgId) => {
    setChartBg(bg);
    try { window.localStorage.setItem(BG_KEY, bg); } catch { /* storage is optional */ }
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
  // Session review: the fired entries on the page, so the first time each was shown is kept. Their own time comes from the end-of-session replay.
  const firedNow = useMemo(() => { const day = sessionAt(Date.now() / 1000).day; return signals.flatMap((x): Observed[] => { const f = mattyFired(x, 0); return f ? [{ ...f, firedAt: null, day }] : []; }); }, [signals]);
  useSessionLog("matty", firedNow);
  const resultOf = useMemo(() => new Map(results.map((r) => [r.plan.ticker, r])), [results]);
  const priceOf = useCallback((ticker: string) => resultOf.get(ticker)?.plan.price, [resultOf]);
  // A fired setup is an entry only while most of its move is still ahead; once it is under way it is "already moved".
  const views = useMemo(() => new Map(signals.map((x): [Signal, View] => [x, viewOf(x, priceOf(x.ticker) ?? x.trigger)])), [signals, priceOf]);
  const upcoming = useMemo(() => rankUpcoming(signals, priceOf), [signals, priceOf]);
  // A setup that becomes Ready between two looks is announced: that is the moment to get the order ready.
  useEffect(() => {
    if (progress || !signals.length) return;
    const key = (x: Signal) => `${x.ticker}:${x.setup}:${x.tf}:${x.side}`;
    const before = seenReady.current;
    seenReady.current = new Set(upcoming.map(key));
    if (!before) return;
    const fresh = upcoming.filter((x) => !before.has(key(x))), first = fresh[0];
    if (!first) return;
    const text = `Heads-up: ${first.ticker} ${first.side.toLowerCase()} (${first.setup}). Enter only when ${entryRule(first)}${fresh.length > 1 ? ` · +${fresh.length - 1} more` : ""}`;
    setNote(text);
    if (sound) chime();
    if (canNotify) { try { new Notification(`${first.ticker} ${first.side} setting up`, { body: `Enter only when ${entryRule(first)}` }); } catch { /* notifications are optional */ } }
  }, [upcoming, signals.length, progress, sound, canNotify]);
  // The two-way plan, closest to a decision first: a setup coming up or just fired, then the nearest major level.
  const planRows = useMemo(() => orderPlans(results, (x) => { const v = views.get(x); return v === "READY" || v === "TRIGGERED"; }), [results, views]);
  // One board: direction first, then the state, then the setup type.
  const sided = signals.filter((s) => (side === "All" || s.side === side) && matchesTimeframe(s.tf, selectedTfs));
  const bySetup = sided.filter((s) => setup === "All" || s.setup === setup);
  const inView = (v: View, list: Signal[] = bySetup) => (v === "READY" ? upcoming.filter((s) => list.includes(s)) : list.filter((s) => views.get(s) === v));
  const counts: Record<View, number> = { READY: inView("READY").length, TRIGGERED: inView("TRIGGERED").length, WATCH: inView("WATCH").length, MISSED: inView("MISSED").length };
  // The page opens on the entries coming up; with none, on the ones that just fired. A tap on a tile decides from then on.
  const view: View = status ?? (counts.READY || !counts.TRIGGERED ? "READY" : "TRIGGERED");
  const shown = inView(view);
  const pick = (v: View) => { setStatus(v); setCardLimit(CARDS_STEP); };
  const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-[12.5px] font-semibold max-sm:min-h-9 max-sm:px-3 ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`;
  const topBtn = "rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold sm:px-4";

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="matty" />
        <p className="order-last min-w-0 basis-full text-[12px] text-muted-foreground sm:text-[12.5px] lg:order-none lg:flex-1 lg:basis-0" role="status">
          {progress ? `Scanning ${progress.done}/${progress.total}…` : scannedAt ? `Scanned ${scannedAt} ET · every 10m, hot ones every minute` : "Loading prices…"}
          {dated && <span data-testid="data-date" className="font-semibold text-foreground"> · Prices {dated.label} · {dated.onDay === dated.total ? `all ${dated.total}` : `${dated.onDay}/${dated.total} on date`}</span>}
          {!progress && feedNotice(failed, stale) && <span data-testid="feed-note" className="font-semibold text-short"> · {feedNotice(failed, stale)}</span>}
        </p>
        <PageMenu>
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" aria-pressed={sound} onClick={() => { setSound(!sound); try { window.localStorage.setItem(SOUND_KEY, sound ? "off" : "on"); } catch { /* optional */ } }} className={topBtn}>Sound {sound ? "on" : "off"}</button>
          {!canNotify && <button type="button" onClick={() => { if (typeof Notification === "undefined") { setNote("This browser has no notifications"); return; } void Notification.requestPermission().then((p) => setCanNotify(p === "granted")); }} className={topBtn}>Notify me</button>}
          <button type="button" onClick={() => void scan(watchlist)} disabled={Boolean(progress)} className={`${topBtn} disabled:opacity-50`}>Scan again</button>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className={`inline-flex items-center gap-2 ${topBtn}`} title="Matty's entry and exit rules">
                <BookOpen size={15} aria-hidden="true" /> Playbook
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Matty playbook" className="max-h-[min(640px,75dvh)] w-[min(420px,calc(100vw-24px))] overflow-y-auto border-edge bg-card text-foreground shadow-box">
              <h2 className="text-base font-bold">Levels first. Wait. Take the planned trade. Leave.</h2>
              <ol className="mt-2 grid list-decimal gap-1 pl-5 text-[13px] text-muted-foreground">
                <li>Levels top-down: monthly, weekly, daily, 4H. Three touches make a level trade-grade.</li>
                <li>Two-way plan: above the level calls, below it puts. The market picks.</li>
                <li>Enter only on the setup's closing candle. Never before.</li>
                <li>Trim at Target 1, let the runner work to Target 2.</li>
                <li>Missed it? It's gone. The next level will come.</li>
              </ol>
              <div className="mt-3 grid gap-3">
                {SETUPS.map((name) => (
                  <div key={name} className="border-t border-edge pt-3 text-[13px]">
                    <h3 className="font-bold">{name} <span className="font-normal text-muted-foreground">· {SETUP_BET[name].kind}</span></h3>
                    <p className="mt-1 text-muted-foreground">{SETUP_BET[name].bet}</p>
                    <p className="mt-1"><strong>Out if </strong>{SETUP_BET[name].out}.</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-edge pt-3 text-[13px]">
                <p><strong>Premium stop:</strong> day trade {MATTY_CONFIG.premiumStopDay}; swing {MATTY_CONFIG.premiumStopSwing}.</p>
                <p className="mt-2 text-[12px] text-muted-foreground">Scanner only. Options flow and gamma have no data here; contract length is an estimate, not an option quote.</p>
              </div>
            </PopoverContent>
          </Popover>
        </PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1280px] gap-4 px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
        <section aria-label="Board" className="grid gap-3 rounded-lg border-[1.5px] border-edge bg-card p-3 shadow-box">
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div role="group" aria-label="Setup state" className="grid grid-cols-3 gap-2">
              {STATES.map(([v, word, hint]) => (
                <button key={v} type="button" aria-pressed={view === v} title={hint} onClick={() => pick(v)}
                  className={`flex min-w-0 flex-col gap-0.5 rounded-lg border-[1.5px] px-3 py-2 text-left sm:flex-row sm:items-baseline sm:gap-2 ${view === v ? "border-brand bg-brand text-on-brand" : "border-edge bg-background"}`}>
                  <span className="text-2xl font-extrabold tabular-nums leading-none">{counts[v]}</span>
                  <span className="truncate text-[14px] font-bold">{word}</span>
                </button>
              ))}
            </div>
            <div role="group" aria-label="Direction" className="flex w-fit rounded-full border border-pill p-0.5">
              {(["All", "Calls", "Puts"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={side === v} onClick={() => { setSide(v); setCardLimit(CARDS_STEP); }}
                  className={`rounded-full px-4 py-1.5 text-[13.5px] font-bold ${side === v ? (v === "Calls" ? "bg-long text-background" : v === "Puts" ? "bg-short text-background" : "bg-brand text-on-brand") : v === "Calls" ? "text-long" : v === "Puts" ? "text-short" : "text-muted-foreground"}`}>
                  {v === "All" ? "All" : v === "Calls" ? "▲ Calls" : "▼ Puts"}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-3">
            <span className="text-[12px] font-bold uppercase tracking-wide text-muted-foreground">Timeframe</span>
            <div role="group" aria-label="Timeframe" className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={selectedTfs.length === 0} onClick={() => selectTfs([])} className={chip(selectedTfs.length === 0)}>All</button>
              {TIMEFRAMES.map((tf) => <button key={tf} type="button" aria-pressed={selectedTfs.includes(tf)} onClick={() => selectTfs([tf])} className={chip(selectedTfs.includes(tf))}>{TF_NAME[tf]}</button>)}
            </div>
            <span className="text-[12px] font-bold uppercase tracking-wide text-muted-foreground">Setup</span>
            <div role="group" aria-label="Setup" className="flex flex-wrap gap-1.5">
              {(["All", ...SETUPS] as const).map((v) => (
                <button key={v} type="button" aria-pressed={setup === v} title={v === "All" ? "Every setup" : `${SETUP_BET[v].kind}. ${SETUP_BET[v].bet}`} onClick={() => { setSetup(v); setCardLimit(CARDS_STEP); }} className={chip(setup === v)}>
                  {v === "All" ? "All" : v} <span className="tabular-nums opacity-80">{inView(view, v === "All" ? sided : sided.filter((x) => x.setup === v)).length}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-[13px] text-muted-foreground" data-testid="board-summary">
            {progress && !signals.length ? "Scanning…" : shown.length
              ? <><strong className="text-foreground">{shown.length} {VIEW_WORD[view].toLowerCase()}</strong>: <span className="text-long">{shown.filter((x) => x.side === "Calls").length} calls</span>, <span className="text-short">{shown.filter((x) => x.side === "Puts").length} puts</span> · best first{setup === "All" ? "" : <> · {SETUP_BET[setup].kind.toLowerCase()}, out if {SETUP_BET[setup].out}</>}</>
              : `Nothing ${VIEW_WORD[view].toLowerCase()} right now.`}
            {(counts.MISSED > 0 || view === "MISSED") && <> · <button type="button" aria-pressed={view === "MISSED"} onClick={() => pick(view === "MISSED" ? "READY" : "MISSED")} className="font-semibold underline underline-offset-2">{view === "MISSED" ? "Back to entries" : `${counts.MISSED} already moved (don't chase)`}</button></>}
          </p>
        </section>

        <section aria-label="Signals" className="grid gap-4">
          {!progress && shown.length === 0 && (
            <p className="rounded-lg border border-edge bg-card p-5 text-[15px] shadow-box">
              {signals.length ? "Nothing here right now. Try another state, direction, timeframe or setup." : "No setups on this watchlist right now. The two-way plan below shows where each ticker sits."}
            </p>
          )}
          {progress && !shown.length && <p role="status" className="grid min-h-[8.5rem] place-items-center rounded-lg border border-edge bg-card p-3 text-[14px] font-semibold text-muted-foreground shadow-box">Finding the best setup…</p>}
          <div className="grid gap-4 lg:grid-cols-2">
            {shown.slice(0, cardLimit).map((s, i) => <SetupCard key={keyOf(s)} s={s} dark={dark} bg={chartBg} onBg={changeChartBg} lead={i === 0} view={views.get(s) ?? "WATCH"} now={priceOf(s.ticker) ?? s.trigger} plan={resultOf.get(s.ticker)?.plan} levels={resultOf.get(s.ticker)?.levels ?? NO_LEVELS} nowSec={nowSec} />)}
          </div>
          {shown.length > cardLimit && (
            <button type="button" onClick={() => setCardLimit(cardLimit + CARDS_STEP)} className="justify-self-center rounded-full border border-pill bg-card px-5 py-2 text-[13px] font-semibold shadow-box">
              Show more ({shown.length - cardLimit} left)
            </button>
          )}
        </section>

        <section aria-label="Two-way plan" className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Two-way plan <span className="text-[13px] font-medium text-muted-foreground">· the market picks the side · closest to a decision first</span></h2>
            <div className="flex flex-wrap items-center gap-2" aria-label="Watchlist">
              {extras.map((sym) => (
                <span key={sym} className="inline-flex items-center gap-1 rounded-full border border-pill bg-card py-1 pl-3 pr-1 text-[13px] font-semibold shadow-box">
                  <TickerIcon symbol={sym} />{sym}
                  <IconHint word={`Remove ${sym}`}><button type="button" aria-label={`Remove ${sym}`} onClick={() => save(extras.filter((x) => x !== sym))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button></IconHint>
                </span>
              ))}
              <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
                <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add ticker" aria-label="Add ticker" className="w-28 rounded-full border border-pill bg-card px-3 py-1 text-[13px] shadow-box" />
                <button type="submit" className="rounded-full bg-foreground px-3 py-1.5 text-[13px] font-semibold text-background shadow-box sm:py-1">Add</button>
              </form>
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-edge bg-card shadow-box">
            <table className="w-full text-left text-[13px] sm:min-w-[720px] sm:text-[13.5px]">
              <thead className="text-muted-foreground">
                <tr>{["Ticker", "Price", "Calls above", "Puts below", ...SETUPS].map((h, i) => <th key={h} className={`px-2 py-2 font-semibold sm:px-3 ${i > 3 ? "hidden sm:table-cell" : ""}`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {(allRows ? planRows : planRows.slice(0, ROWS_STEP)).map(({ r: { plan }, lead, near }) => (
                  <tr key={plan.ticker} className="border-t border-divider align-top">
                    <td className="px-2 py-2 sm:px-3"><span className="flex items-center gap-2 font-bold"><TickerIcon symbol={plan.ticker} />{plan.ticker}</span>
                      <span data-testid="plan-next" className={`block text-[12px] ${lead ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{lead ? `${lead.setup} ${lead.side.toLowerCase()} · ${lead.status === "READY" ? closeWord(lead.confirmTf, nowSec) : "just fired"}` : near ? `${near.pct.toFixed(1)}% to ${near.side.toLowerCase()} ${price(near.price)}` : "No major level near"}</span></td>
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
            <button type="button" onClick={() => setAllRows(!allRows)} className="justify-self-center rounded-full border border-pill bg-card px-5 py-2 text-[13px] font-semibold shadow-box">
              {allRows ? "Show fewer" : `Show all ${results.length}`}
            </button>
          )}
        </section>

        <p className="max-w-[80ch] text-[12.5px] text-muted-foreground">
          Scanner only: it never places a trade, and position size is yours. No data here, so nothing is made up: options flow, gamma, the SPX module, option prices and 3-minute candles (sweeps use 5-minute closes).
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
