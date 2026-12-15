import { createFileRoute } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dataDate, type DataDate } from "@/lib/data-date";
import { BackToTop, BriefNotice, NowTag, PageSelect, SideTag, ThemeBulb, usePageTheme, useCrispBox, PageMenu } from "@/components/PageChrome";
import { entryRule, nextClose, rankUpcoming, SETUP_BET, tradeBrief, type Brief, type Urgency } from "@/lib/matty/brief";
import { contractTerm } from "@/lib/matty/contract";
import { MATTY_CONFIG } from "@/lib/matty/config";
import { BATCH, loadDaily, loadFiveMinute, loadHourly, loadLivePrices, preloadFiveMinute, preloadScan } from "@/lib/matty/data";
import { atr, rankSignals, scanTicker, SETUPS, TF_NAME, toDaily, type Level, type ScanResult, type Setup, type Signal, type Status, type Tf } from "@/lib/matty/engine";
import { POTTER_ALL } from "@/lib/potter/watchlist";
import { matchesTimeframe, selectedTimeframes, TIMEFRAMES } from "@/lib/matty/timeframe-filter";

const TITLE = "Matty — levels scanner";
const DESCRIPTION = "Scans your watchlist the MattyDayTrades way: levels first, a two-way plan for every ticker, then Box, Gap Fill, Get Money and Blind Man setups. Scanner only — it never places trades.";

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
const NO_LEVELS: Level[] = [];
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
const price = (n: number | null) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
const STATUS_WORD: Record<Status, string> = { TRIGGERED: "Fired", READY: "Ready", WATCH: "Watch" };
/** What the board shows: entries about to happen first, then the ones that just fired; a fired setup whose move is under way is "moved", never an entry. */
type View = "READY" | "TRIGGERED" | "WATCH" | "MISSED";
const VIEW_WORD: Record<View, string> = { READY: "Coming up", TRIGGERED: "Just fired", WATCH: "Watch", MISSED: "Already moved" };
const STATES: [View, string, string][] = [
  ["READY", "Coming up", "Price is at the level. The entry is the next closing candle."],
  ["TRIGGERED", "Just fired", "The candle closed and most of the move is still ahead."],
  ["WATCH", "Watch", "Not at the trigger yet. Mark the level, nothing to do."],
];
/** Tickers refreshed every minute while the market is open: anything Ready or Fired, and Watch setups this close (percent) to their trigger. */
const LIVE_MAX = 80, LIVE_NEAR_PCT = 1, SOUND_KEY = "focused.sound";
const marketOpen = () => nextClose("5m", Date.now() / 1000) != null;
const clockET = (t: number) => new Date(t * 1000).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });
/** When the candle that can make the entry closes next. */
function closeWord(tf: Tf, nowSec: number): string {
  const at = nextClose(tf, nowSec);
  if (at == null) return `${TF_NAME[tf]} close, next session`;
  return `next ${TF_NAME[tf]} close ${tf === "W" ? "Friday " : ""}${clockET(at)} ET`;
}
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
const URGENCY_TONE: Record<Urgency, string> = {
  NOW: "bg-brand text-on-brand", MOVING: "bg-ready text-background", LATE: "bg-foreground text-background",
  STOP: "bg-short text-background", READY: "bg-ready text-background", WATCH: "bg-muted text-muted-foreground",
};
const pct = (n: number) => `${Math.abs(n).toFixed(1)}%`;

/** The 5-minute feed is only worth downloading when a gap is open or price is close to a major level. */
function needsFiveMinute(r: ScanResult, dayAtr: number): boolean {
  if (r.signals.some((s) => s.setup === "Gap Fill")) return true;
  const p = r.plan.price;
  return r.levels.some((l) => l.major && l.tf !== "1H" && Math.min(Math.abs(p - l.low), Math.abs(p - l.high)) <= 1.5 * dayAtr);
}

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
  const [results, setResults] = useState<ScanResult[]>(() => lastScan?.results ?? []);
  const [failed, setFailed] = useState<string[]>(() => lastScan?.failed ?? []);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scannedAt, setScannedAt] = useState(() => lastScan?.scannedAt ?? "");
  const [dated, setDated] = useState<DataDate | null>(() => lastScan?.dated ?? null);
  const [status, setStatus] = useState<View>("READY");
  const [sound, setSound] = useState(false);
  const [canNotify, setCanNotify] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const resultsRef = useRef(results), scanningRef = useRef(false), fiveRef = useRef(new Set<string>()), seenReady = useRef<Set<string> | null>(null);
  resultsRef.current = results;
  const [side, setSide] = useState<SideFilter>("All");
  const [setup, setSetup] = useState<Setup | "All">("All");
  const [cardLimit, setCardLimit] = useState(CARDS_STEP);
  const [allRows, setAllRows] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const runId = useRef(0);
  const watchlist = useMemo(() => [...POTTER_ALL, ...extras], [extras]);

  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(EXTRA_KEY) ?? "null");
      if (Array.isArray(saved)) setExtras([...new Set(saved.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !ALL_SET.has(s)))].slice(0, MAX_EXTRA));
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
            try { r = scanTicker(sym, daily, hourly, await loadFiveMinute(sym), now); fiveRef.current.add(sym); } catch { /* keep the result without intraday entries */ }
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
    scanningRef.current = false;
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

  // Between scans, the tickers that can enter next get a fresh price every minute: the heads-up must come before the close, not after it.
  useEffect(() => {
    if (!ready) return;
    const pull = async () => {
      setNowSec(Math.floor(Date.now() / 1000));
      if (scanningRef.current || !marketOpen() || document.visibilityState !== "visible") return;
      const hot = resultsRef.current.filter((r) => r.signals.some((x) => x.status !== "WATCH" || Math.abs(r.plan.price - x.trigger) / r.plan.price * 100 <= LIVE_NEAR_PCT)).map((r) => r.plan.ticker).slice(0, LIVE_MAX);
      if (!hot.length) return;
      const prices = await loadLivePrices(hot), now = Math.floor(Date.now() / 1000), fresh = new Map<string, ScanResult>();
      await Promise.all(hot.map(async (sym) => {
        const live = prices.get(sym);
        if (live == null) return;
        try {
          const [daily, hourly] = await Promise.all([loadDaily(sym), loadHourly(sym)]);
          fresh.set(sym, scanTicker(sym, daily, hourly, fiveRef.current.has(sym) ? await loadFiveMinute(sym) : [], now, MATTY_CONFIG, live));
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
  const add = () => {
    const typed = [...new Set(draft.toUpperCase().split(/[\s,]+/).filter((s) => TICKER.test(s)))];
    const already = typed.filter((s) => watchlist.includes(s));
    const syms = typed.filter((s) => !watchlist.includes(s));
    if (syms.length) save([...extras, ...syms].slice(0, MAX_EXTRA));
    setNote(already.length ? `Already on the list: ${already.join(", ")}` : "");
    setDraft("");
  };

  const signals = useMemo(() => rankSignals(results.flatMap((r) => r.signals)), [results]);
  const resultOf = useMemo(() => new Map(results.map((r) => [r.plan.ticker, r])), [results]);
  const priceOf = useCallback((ticker: string) => resultOf.get(ticker)?.plan.price, [resultOf]);
  // A fired setup is an entry only while most of its move is still ahead; once it is under way it is "already moved".
  const views = useMemo(() => new Map(signals.map((x): [Signal, View] => [x, x.status !== "TRIGGERED" ? x.status : tradeBrief(x, priceOf(x.ticker) ?? x.trigger).urgency === "NOW" ? "TRIGGERED" : "MISSED"])), [signals, priceOf]);
  const upcoming = useMemo(() => rankUpcoming(signals, priceOf), [signals, priceOf]);
  // The ticket: the best entry that has not happened yet; with none setting up, the best one that just fired.
  const call = useMemo(() => {
    const s = upcoming[0] ?? signals.find((x) => views.get(x) === "TRIGGERED");
    const plan = s && resultOf.get(s.ticker)?.plan;
    if (!s || !plan) return null;
    const now = plan.price;
    return { s, now, term: contractTerm(s, now, plan.dayAtr), brief: tradeBrief(s, now) };
  }, [upcoming, signals, views, resultOf]);
  const showCall = () => {
    if (!call) return;
    setStatus(views.get(call.s) ?? "READY"); setSetup("All"); setSide("All");
    selectTfs([]);
    const id = `sig-${call.s.ticker}-${call.s.setup}-${call.s.tf}`.replace(/\s/g, "");
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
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
  // One board: direction first, then the state, then the setup type.
  const sided = signals.filter((s) => (side === "All" || s.side === side) && matchesTimeframe(s.tf, selectedTfs));
  const bySetup = sided.filter((s) => setup === "All" || s.setup === setup);
  const shown = status === "READY" ? upcoming.filter((s) => bySetup.includes(s)) : bySetup.filter((s) => views.get(s) === status);
  const missed = bySetup.filter((s) => views.get(s) === "MISSED").length;
  const stateWord = VIEW_WORD[status];
  const pill = (on: boolean) => `rounded-full border shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="matty" />
        <p className="order-last min-w-0 basis-full text-[12px] text-muted-foreground sm:text-[12.5px] lg:order-none lg:flex-1 lg:basis-0" role="status">
          {progress ? `Scanning ${progress.done}/${progress.total}…` : scannedAt ? `Scanned ${scannedAt} ET · full scan every 10m, entries about to happen every minute` : "Loading prices…"}
          {dated && <span data-testid="data-date" className="font-semibold text-foreground"> · Prices {dated.label} · {dated.onDay === dated.total ? `all ${dated.total} tickers` : `${dated.onDay}/${dated.total} on date`}</span>}
        </p>
              <PageMenu>
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" aria-pressed={sound} onClick={() => { setSound(!sound); try { window.localStorage.setItem(SOUND_KEY, sound ? "off" : "on"); } catch { /* optional */ } }} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold sm:px-4">Sound {sound ? "on" : "off"}</button>
          {!canNotify && <button type="button" onClick={() => { if (typeof Notification === "undefined") { setNote("This browser has no notifications"); return; } void Notification.requestPermission().then((p) => setCanNotify(p === "granted")); }} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold sm:px-4">Notify me</button>}
          <button type="button" onClick={() => void scan(watchlist)} disabled={Boolean(progress)} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Scan again</button>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="inline-flex items-center gap-2 rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold sm:px-4" title="Matty's entry and exit rules">
                <BookOpen size={15} aria-hidden="true" /> Playbook
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Matty playbook" className="max-h-[min(640px,75dvh)] w-[min(420px,calc(100vw-24px))] overflow-y-auto border-edge bg-card text-foreground shadow-box">
              <h2 className="text-base font-bold">Levels first. Confirmation next.</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">Mark the major levels, plan both directions, then wait for the setup's confirmation. Don't chase a move already near its target.</p>
              <div className="mt-4 grid gap-3">
                {SETUPS.map((name) => (
                  <div key={name} className="border-t border-edge pt-3 text-[13px]">
                    <h3 className="font-bold">{name} <span className="font-normal text-muted-foreground">· {SETUP_BET[name].kind}</span></h3>
                    <p className="mt-1 text-muted-foreground">{SETUP_BET[name].bet}</p>
                    <p className="mt-1"><strong>Exit if </strong>{SETUP_BET[name].out}.</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-edge pt-3 text-[13px]">
                <p><strong>Take profit:</strong> use the card's Target 1 for the trim and Target 2 for the runner when available.</p>
                <p className="mt-2"><strong>Premium stop:</strong> day trade {MATTY_CONFIG.premiumStopDay}; swing {MATTY_CONFIG.premiumStopSwing}.</p>
                <p className="mt-2 text-[12px] text-muted-foreground">Scanner only. Options flow is unavailable; contract length is an estimate, not an option quote.</p>
              </div>
            </PopoverContent>
          </Popover>
        </PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1200px] gap-5 px-3 py-4 sm:gap-7 sm:px-6 sm:py-6">
        {call && <Ticket call={call} scannedAt={scannedAt} nowSec={nowSec} onShow={showCall} />}
        {!call && progress && <p role="status" className="grid min-h-[8.5rem] place-items-center rounded-lg border border-edge bg-card p-3 text-[14px] font-semibold text-muted-foreground shadow-box">Finding the best setup…</p>}

        <section aria-label="Signals" className="grid gap-4">
          <div className="grid gap-4 rounded-lg border-[1.5px] border-edge bg-card p-3 shadow-box sm:p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold">What to act on</h2>
                <p className="text-[13.5px] text-muted-foreground" data-testid="board-summary">
                  {progress && !signals.length ? "Scanning…" : shown.length
                    ? <><strong className="text-foreground">{shown.length} {stateWord.toLowerCase()}</strong>{setup === "All" ? "" : ` ${setup}`}: <span className="text-long">{shown.filter((x) => x.side === "Calls").length} calls</span>, <span className="text-short">{shown.filter((x) => x.side === "Puts").length} puts</span>. {status === "READY" ? "Breaking now first, then best." : "Best first."}</>
                    : `Nothing ${stateWord.toLowerCase()} here right now.`}
                </p>
              </div>
              <Button variant="ghost" size="icon" className="shrink-0 rounded-full" aria-label={boardOpen ? "Fold What to act on" : "Expand What to act on"} title={boardOpen ? "Fold What to act on" : "Expand What to act on"} aria-expanded={boardOpen} aria-controls="matty-board-controls" onClick={() => setBoardOpen((open) => !open)}>
                {boardOpen ? <ChevronUp /> : <ChevronDown />}
              </Button>
            </div>
            <div role="group" aria-label="Setup state" className="grid gap-2 sm:grid-cols-3">
              {STATES.map(([v, word, hint]) => (
                <button key={v} type="button" aria-pressed={status === v} onClick={() => { setStatus(v); setCardLimit(CARDS_STEP); }}
                  className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-lg border-[1.5px] p-3 text-left ${status === v ? "border-brand bg-brand text-on-brand" : "border-edge bg-background"}`}>
                  <span className="row-span-2 text-3xl font-bold tabular-nums">{(v === "READY" ? upcoming.filter((x) => bySetup.includes(x)) : bySetup.filter((x) => views.get(x) === v)).length}</span>
                  <span className="text-[15px] font-bold">{word}</span>
                  <span className={`text-[12.5px] ${status === v ? "text-on-brand" : "text-muted-foreground"}`}>{hint}</span>
                </button>
              ))}
            </div>
            {(missed > 0 || status === "MISSED") && <button type="button" aria-pressed={status === "MISSED"} onClick={() => { setStatus(status === "MISSED" ? "READY" : "MISSED"); setCardLimit(CARDS_STEP); }} className="justify-self-start text-[12.5px] font-semibold text-muted-foreground underline underline-offset-2">{status === "MISSED" ? "Back to entries coming up" : `${missed} fired earlier and already moved: not entries, don't chase. Show them`}</button>}
            <div id="matty-board-controls" hidden={!boardOpen}>
            <div className="grid gap-4">
              <div role="group" aria-label="Direction" className="flex w-fit justify-self-end rounded-full border border-pill p-0.5">
                {(["Calls", "Puts", "All"] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={side === v} onClick={() => { setSide(v); setCardLimit(CARDS_STEP); }}
                    className={`rounded-full px-4 py-1.5 text-[14px] font-bold ${side === v ? (v === "Calls" ? "bg-long text-background" : v === "Puts" ? "bg-short text-background" : "bg-brand text-on-brand") : v === "Calls" ? "text-long" : v === "Puts" ? "text-short" : "text-muted-foreground"}`}>
                    {v === "All" ? "All" : v === "Calls" ? "▲ Calls" : "▼ Puts"}
                  </button>
                ))}
              </div>
            <div className="grid gap-2">
              <div role="group" aria-label="Timeframe" className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-[13px] font-bold text-muted-foreground">Timeframe</span>
                <button type="button" aria-pressed={selectedTfs.length === 0} onClick={() => selectTfs([])} className={pill(selectedTfs.length === 0)}>All</button>
                {TIMEFRAMES.map((tf) => (
                  <button key={tf} type="button" aria-pressed={selectedTfs.includes(tf)} onClick={() => selectTfs([tf])} className={pill(selectedTfs.includes(tf))}>{TF_NAME[tf]}</button>
                ))}
              </div>
              <div role="group" aria-label="Setup" className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-[13px] font-bold text-muted-foreground">Setup</span>
                {(["All", ...SETUPS] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={setup === v} onClick={() => { setSetup(v); setCardLimit(CARDS_STEP); }} className={pill(setup === v)}>
                    {v === "All" ? "All setups" : v} <span className="tabular-nums opacity-80">{sided.filter((x) => (status === "READY" ? x.status === "READY" : views.get(x) === status) && (v === "All" || x.setup === v)).length}</span>
                  </button>
                ))}
              </div>
              <p className="text-[13px] text-muted-foreground" data-testid="setup-meaning">
                {setup === "All"
                  ? "Box = breakout from a sideways range · Gap Fill = back to yesterday's close · Get Money = fade of one huge candle · Blind Man = snap-back after a stop hunt at a major level."
                  : <><strong className="text-foreground">{SETUP_BET[setup].kind}.</strong> {SETUP_BET[setup].bet} Out if {SETUP_BET[setup].out}.</>}
              </p>
            </div>
            </div>
            </div>
          </div>
          {!progress && shown.length === 0 && (
            <p className="rounded-lg border border-edge bg-card shadow-box p-5 text-[15px]">
              {signals.length ? "Nothing here right now. Pick another timeframe, state, direction or setup to see the rest." : "No setups on this watchlist right now. The two-way plan below shows where each ticker sits."}
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {shown.slice(0, cardLimit).map((s) => <MemoSignalCard key={`${s.ticker}-${s.setup}-${s.tf}`} s={s} now={priceOf(s.ticker) ?? s.trigger} levels={resultOf.get(s.ticker)?.levels ?? NO_LEVELS} closes={s.status === "TRIGGERED" ? "" : closeWord(s.confirmTf, nowSec)} />)}
          </div>
          {shown.length > cardLimit && (
            <button type="button" onClick={() => setCardLimit(cardLimit + CARDS_STEP)} className="justify-self-center rounded-full border border-pill bg-card shadow-box px-5 py-2 text-[13px] font-semibold">
              Show more ({shown.length - cardLimit} left)
            </button>
          )}
        </section>

        <section aria-label="Watchlist" className="grid gap-2">
          <h2 className="text-[13px] font-bold text-muted-foreground">Watchlist</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1">All · {POTTER_ALL.length} stocks</span>
            {extras.map((sym) => (
              <span key={sym} className="inline-flex items-center gap-1 rounded-full border border-pill bg-card shadow-box py-1 pl-3 pr-1 text-[13px] font-semibold">
                {sym}
                <button type="button" aria-label={`Remove ${sym}`} onClick={() => save(extras.filter((x) => x !== sym))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button>
              </span>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add ticker" aria-label="Add ticker" className="w-28 rounded-full border border-pill bg-card shadow-box px-3 py-1 text-[13px]" />
              <button type="submit" className="rounded-full bg-foreground shadow-box px-3 py-1.5 text-[13px] font-semibold sm:py-1 text-background">Add</button>
            </form>
          </div>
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

/** How far a fired trade has travelled from its entry to Target 1. */
function Track({ s, now, brief }: { s: Signal; now: number; brief: Brief }) {
  if (brief.progress == null || s.t1 == null) return null;
  const at = Math.round(brief.progress * 100);
  return (
    <div className="grid gap-1.5" role="img" aria-label={`${at}% of the way from the entry ${price(s.trigger)} to Target 1 ${price(s.t1)}; now ${price(now)}`}>
      <div className="flex items-baseline justify-between text-[12.5px] font-semibold text-muted-foreground">
        <span>Entry <strong className="tabular-nums text-foreground">{price(s.trigger)}</strong></span>
        <span>Now <strong className="tabular-nums text-foreground">{price(now)}</strong> · {at}% of the way</span>
        <span>Target 1 <strong className="tabular-nums text-foreground">{price(s.t1)}</strong></span>
      </div>
      <div className="relative h-3 rounded-full bg-muted">
        <div className={`h-full rounded-full ${s.side === "Calls" ? "bg-long" : "bg-short"}`} style={{ width: `${Math.max(2, at)}%` }} />
        <span className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground" style={{ left: `${Math.min(98, Math.max(2, at))}%` }} />
      </div>
    </div>
  );
}

/** The best fired setup as a trade ticket: what it is, how urgent, where to get out and where to take profit. */
function Ticket({ call, scannedAt, nowSec, onShow }: { call: { s: Signal; now: number; term: ReturnType<typeof contractTerm>; brief: Brief }; scannedAt: string; nowSec: number; onShow: () => void }) {
  const [open, setOpen] = useState(false);
  const { s, now, term, brief } = call;
  const calls = s.side === "Calls", tone = calls ? "text-long" : "text-short", bet = SETUP_BET[s.setup];
  // Before the entry: the ticket says which close makes it and when that candle closes.
  const ahead = s.status !== "TRIGGERED", rule = entryRule(s), closes = closeWord(s.confirmTf, nowSec);
  const stopWord = s.setup === "Blind Man" ? `Price goes ${calls ? "under" : "over"} ${price(s.stop)}` : `A ${TF_NAME[s.tf]} candle closes ${calls ? "below" : "above"} ${price(s.stop)}`;
  const tiles: [string, string, string][] = [
    ahead ? ["1 · Enter only when", rule.replace(/^a /, "A "), `Not before: ${closes}. Now ${price(now)}, ${pct(brief.toTriggerPct)} from the trigger.`]
      : ["1 · Entry", `${price(s.trigger)}`, brief.sincePct == null ? "" : `Now ${price(now)}: ${pct(brief.sincePct)} ${brief.sincePct >= 0 ? "your way" : "against you"} since it fired`],
    ["2 · Get out if", stopWord, `That means ${bet.out}. Or the option is down ${s.premiumStop.replace(/-/g, "")}.`],
    ["3 · Take profit", s.t1 == null ? "No target level" : `Trim at ${price(s.t1)}`, `${brief.toT1Pct == null ? "" : `${pct(brief.toT1Pct)} from here. `}${s.t2 == null ? "No runner level." : `Let the rest run to ${price(s.t2)}.`}`],
    ["4 · Contract", term.label.replace(/ \(.*$/, ""), `${term.why} An estimate from the price chart, not from option prices.`],
  ];
  return (
    <section aria-label="Best setup now" aria-live="polite" className={`grid gap-4 rounded-lg border-[1.5px] border-edge bg-card p-3 shadow-box sm:p-5 border-l-[6px] ${calls ? "border-l-long" : "border-l-short"}`}>
      <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="basis-full text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground">{ahead ? "Next entry setting up" : "Just fired: entry is here"}{scannedAt ? ` · scanned ${scannedAt} ET` : " · still scanning"}</span>
        <span className={`rounded-md px-3 py-1 text-[15px] font-extrabold uppercase tracking-wide text-background ${calls ? "bg-long" : "bg-short"}`}>{ahead ? (calls ? "▲ Calls setting up" : "▼ Puts setting up") : calls ? "▲ Buy calls" : "▼ Buy puts"}</span>
        <h2 className="text-[28px] font-extrabold leading-none">{s.ticker}</h2>
        <span className="text-[14.5px] font-bold text-muted-foreground">{s.setup} · {bet.kind} · {brief.horizon}</span>
        <span title="Setup timeframe" className="inline-flex shrink-0 items-center rounded-md border border-foreground bg-foreground px-3 py-1 text-[14px] font-extrabold leading-none text-background shadow-box">{TF_NAME[s.tf]}</span>
        <span data-testid="urgency" className={`ml-auto rounded-full px-3 py-1 text-[13px] font-extrabold uppercase tracking-wide ${URGENCY_TONE[brief.urgency]}`}>{brief.word}</span>
      </div>
      <Button variant="ghost" size="icon" className="shrink-0 rounded-full" aria-label={open ? "Fold Best setup" : "Expand Best setup"} title={open ? "Fold Best setup" : "Expand Best setup"} aria-expanded={open} aria-controls="matty-ticket-details" onClick={() => setOpen((value) => !value)}>
        {open ? <ChevronUp /> : <ChevronDown />}
      </Button>
      </div>
      <p data-testid="ticket-rule" className="text-[15.5px] font-bold">
        {ahead ? <>Enter only when {rule}. <span className="font-semibold text-muted-foreground">Now {price(now)} · {closes}{s.t1 == null ? "" : ` · target ${price(s.t1)}`}</span></>
          : <>Entry {price(s.trigger)} · now {price(now)}. <span className="font-semibold text-muted-foreground">Out if {bet.out}{s.t1 == null ? "" : ` · target ${price(s.t1)}`}</span></>}
      </p>
      <div id="matty-ticket-details" hidden={!open}>
      <div className="grid gap-4">
      <p className="max-w-[90ch] text-[15px]"><strong>{brief.why}</strong> {bet.bet}</p>
      <Track s={s} now={now} brief={brief} />
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(([label, value, more], i) => (
          <div key={label} className="grid content-start gap-0.5 rounded-md border border-divider bg-background p-3" {...(i === 3 ? { "data-testid": "contract-term" } : {})}>
            <dt className="text-[11.5px] font-extrabold uppercase tracking-wide text-muted-foreground">{label}</dt>
            <dd className={`text-[17px] font-extrabold leading-snug tabular-nums ${i === 1 ? "text-foreground" : tone}`}>{value}</dd>
            <dd className="text-[12.5px] text-muted-foreground">{more}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] font-semibold">Do not chase a missed entry. Do not exit a valid trade early: trim at Target 1, let the runner work.</p>
        <button type="button" onClick={onShow} aria-label={`${s.ticker} ${s.side}. Show its card`} className="rounded-full bg-foreground px-4 py-1.5 text-[13px] font-semibold text-background shadow-box">Show its chart</button>
      </div>
      </div>
      </div>
    </section>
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

function SignalCard({ s, now, levels, closes }: { s: Signal; now: number; levels: Level[]; closes: string }) {
  const calls = s.side === "Calls";
  const tone = calls ? "text-long" : "text-short";
  const fired = s.status === "TRIGGERED";
  const brief = tradeBrief(s, now);
  // A sweep that has not fired enters on the close back over the level's far edge, not at the level's middle.
  const entryAt = !fired && s.setup === "Blind Man" ? (calls ? s.zoneHigh : s.zoneLow) : s.trigger;
  const statusClass = fired ? (calls ? "bg-long text-background" : "bg-short text-background") : s.status === "READY" ? "bg-ready text-background" : "bg-muted text-muted-foreground";
  const stats: [string, string][] = [
    [fired ? "Entry" : "Trigger", price(entryAt)],
    ["Exit level", price(s.stop)],
    ["Trim · T1", price(s.t1)],
    ["Runner · T2", price(s.t2)],
  ];
  return (
    <article id={`sig-${s.ticker}-${s.setup}-${s.tf}`.replace(/\s/g, "")} data-status={STATUS_WORD[s.status]} data-setup={s.setup} className={`flex min-w-0 flex-col gap-3 rounded-lg border-[1.5px] border-edge bg-card shadow-box p-3 sm:p-4 border-l-[5px] ${calls ? "border-l-long" : "border-l-short"}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h3 className="text-xl font-bold">{s.ticker}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${statusClass}`}>{STATUS_WORD[s.status]}</span>
        <SideTag long={calls} word={s.side} />
        <span className={`text-[15px] font-bold ${tone}`}>{s.setup}</span>
        <span title="Setup timeframe" className="inline-flex shrink-0 items-center rounded-md border border-foreground bg-foreground px-3 py-1 text-[14px] font-extrabold leading-none text-background shadow-box">{TF_NAME[s.tf]}</span>
        </div>
        <NowTag now={now} trigger={entryAt} long={calls} fired={fired} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className={`rounded-full px-2.5 py-1 text-[11.5px] font-extrabold uppercase tracking-wide ${URGENCY_TONE[brief.urgency]}`}>{brief.word}</span>
        <span className="font-semibold text-muted-foreground">{brief.horizon}{brief.toT1Pct == null ? "" : ` · ${pct(brief.toT1Pct)} to T1`}</span>
      </div>
      {!fired && <p data-testid="entry-rule" className="text-[13.5px] font-bold">Enter only when {entryRule(s)}. <span className="font-semibold text-muted-foreground">{closes}</span></p>}
      <dl className="grid grid-cols-4 gap-x-2 gap-y-2 rounded-md bg-muted/50 p-2.5">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt>
            <dd className={`text-[15px] font-bold tabular-nums ${tone}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[12px] text-muted-foreground"><strong className="text-foreground">Exit: </strong>{s.setup === "Blind Man" ? `Price ${calls ? "under" : "over"} ${price(s.stop)}` : `${TF_NAME[s.tf]} close ${calls ? "below" : "above"} ${price(s.stop)}`} · premium stop {s.premiumStop}</p>
      {s.bars.length > 1 && <div className="mt-auto min-w-0"><LevelChart s={s} now={now} levels={levels} /></div>}
      <details className="border-t border-edge pt-2 text-[12px] text-muted-foreground">
        <summary className="cursor-pointer font-semibold text-foreground">Why this setup · rules</summary>
        <div className="mt-2 grid gap-2">
          <p>{brief.why}</p>
          <p>{s.reason}</p>
          <p>{s.detail}</p>
          <p>Level zone {price(s.zoneLow)}–{price(s.zoneHigh)}{s.touches > 0 ? ` · ${s.touches} touches` : ""} · {s.thin ? "thin price action toward target" : "no thin zone in the path"} · options flow unavailable.</p>
          {fired && <p>Trim at Target 1; let the runner work. Do not chase a missed entry.</p>}
        </div>
      </details>
    </article>
  );
}

/** The level zone, trigger, stop and targets drawn over the candles. */
const MemoSignalCard = memo(SignalCard);

const ZONE_WORD: Record<Setup, string> = { "Box": "Box", "Gap Fill": "Gap to fill", "Get Money": "First trapped level", "Blind Man": "Level being swept" };

function LevelChart({ s, now, levels }: { s: Signal; now: number; levels: Level[] }) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(600);
  const H = 340, padR = 128, padY = 12;
  const bars = s.bars;
  if (bars.length < 2) return null;
  const calls = s.side === "Calls", sameStop = Math.abs(s.stop - s.trigger) < 1e-9;
  const sweep = s.status !== "TRIGGERED" && s.setup === "Blind Man";
  const entryWord = s.status === "TRIGGERED" ? "Entry" : `Close ${sweep ? "back " : ""}${calls ? "above" : "below"}`;
  const lines = [
    { p: sweep ? (calls ? s.zoneHigh : s.zoneLow) : s.trigger, label: sameStop ? `${entryWord} / stop` : entryWord, cls: "stroke-brand fill-brand" },
    ...(sameStop ? [] : [{ p: s.stop, label: "Stop", cls: "stroke-short fill-short" }]),
    ...(s.t1 == null ? [] : [{ p: s.t1, label: "T1", cls: "stroke-long fill-long" }]),
    ...(s.t2 == null ? [] : [{ p: s.t2, label: "T2", cls: "stroke-long fill-long" }]),
    ...(Number.isFinite(now) ? [{ p: now, label: "Now", cls: "stroke-foreground fill-foreground" }] : []),
  ];
  const all = [...bars.flatMap((b) => [b.h, b.l]), s.zoneLow, s.zoneHigh, ...lines.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const y = (p: number) => padY + ((hi - p) / (hi - lo || 1)) * (H - 2 * padY);
  const step = (W - padR) / bars.length;
  const x = (i: number) => (i + 0.5) * step;
  const zoneX = Math.max(0, bars.findIndex((b) => b.t >= (s.zoneFrom ?? 0))) * step;
  // Levels are the strategy: every major level inside the picture is drawn, without stretching the scale for far ones.
  const majors = levels.filter((l) => l.major && l.mid > lo && l.mid < hi && !(l.low <= s.zoneHigh && l.high >= s.zoneLow))
    .sort((a, b) => Math.abs(a.mid - now) - Math.abs(b.mid - now)).slice(0, 6);
  // Get Money: the huge candle (or burst) being faded.
  const impFrom = s.impulse ? bars.findIndex((b) => b.t >= s.impulse!.from) : -1;
  const impTo = s.impulse ? bars.reduce((at, b, i) => (b.t < s.impulse!.to ? i : at), -1) : -1;
  const labels = lines.map((l) => ({ text: `${l.label} ${price(l.p)}`, at: y(l.p), cls: l.cls })).sort((a, b) => a.at - b.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 12) labels[i]!.at = labels[i - 1]!.at + 12;
  return (
    <div ref={holder} className="min-w-0 overflow-hidden">
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={snap} className="block rounded-md bg-chart-surface ring-1 ring-inset ring-border" role="img" aria-label={`${s.ticker} ${TF_NAME[s.chartTf]} candles with the ${ZONE_WORD[s.setup].toLowerCase()}, the major levels, the entry close, stop and targets`}>
      {impFrom >= 0 && impTo >= impFrom && <>
        <rect data-mark="impulse" x={Math.round(impFrom * step)} y={0} width={Math.max(3, Math.round((impTo - impFrom + 1) * step))} height={H} className="fill-brand/10" />
        <text x={Math.round(impFrom * step) + 3} y={11} className="fill-brand text-[10px] font-bold">Huge candle to fade</text>
      </>}
      {majors.map((l) => (
        <g key={`${l.tf}-${l.mid}`} data-mark="level">
          <rect x={0} y={Math.round(y(l.high))} width={W - padR} height={Math.max(1, Math.round(y(l.low) - y(l.high)))} className="fill-muted-foreground/15" />
          <line x1={0} x2={W - padR} y1={Math.round(y(l.mid)) + 0.5} y2={Math.round(y(l.mid)) + 0.5} strokeWidth={1} shapeRendering="crispEdges" className="stroke-muted-foreground/60" />
          <text x={4} y={Math.round(y(l.mid)) - 3} className="fill-muted-foreground text-[9.5px] font-semibold">{TF_NAME[l.tf]} level · {l.touches} touches</text>
        </g>
      ))}
      <rect data-mark="zone" x={Math.round(zoneX) + 0.5} y={Math.round(y(s.zoneHigh)) + 0.5} width={Math.round(W - padR - zoneX) - 1} height={Math.max(2, Math.round(y(s.zoneLow) - y(s.zoneHigh)))} className="fill-foreground/10 stroke-foreground/50" strokeWidth={1} />
      <text x={Math.round(zoneX) + 4} y={Math.round(y(s.zoneHigh)) + 12} className="fill-foreground text-[10px] font-bold">{ZONE_WORD[s.setup]}{s.touches > 0 ? ` · ${s.touches} ${s.setup === "Box" ? "bounces this side" : "touches"}` : ""}</text>
      {bars.map((b, i) => (
        <g key={b.t} className={b.c >= b.o ? "stroke-long fill-long" : "stroke-short fill-short"}>
          <line x1={Math.round(x(i)) + 0.5} x2={Math.round(x(i)) + 0.5} y1={Math.round(y(b.h))} y2={Math.round(y(b.l))} strokeWidth={1} shapeRendering="crispEdges" />
          <rect x={Math.round(x(i)) + 0.5 - Math.max(1, Math.round(step * 0.32)) - 0.5} y={Math.round(y(Math.max(b.o, b.c)))} width={Math.max(1, Math.round(step * 0.32)) * 2 + 1} height={Math.max(1, Math.round(Math.abs(y(b.o) - y(b.c))))} stroke="none" shapeRendering="crispEdges" />
        </g>
      ))}
      {lines.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={Math.round(y(l.p)) + 0.5} y2={Math.round(y(l.p)) + 0.5} strokeWidth={1} strokeDasharray={l.label === "Now" ? "1 2" : "2 3"} shapeRendering="crispEdges" className={l.cls} />)}
      {labels.map((l) => <text key={l.text} x={W - padR + 4} y={l.at + 3} stroke="none" className={`text-[10px] font-semibold ${l.cls.replace(/stroke-\S+\s*/, "")}`}>{l.text}</text>)}
      <text x={4} y={H - 4} className="fill-muted-foreground text-[10px] font-semibold">{TF_NAME[s.chartTf]} candles{s.chartTf !== s.confirmTf ? ` · entry on the ${TF_NAME[s.confirmTf]} close` : ""}</text>
    </svg>
    </div>
  );
}
