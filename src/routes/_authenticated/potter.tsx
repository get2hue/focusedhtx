import { feedNotice, staleSymbols } from "@/lib/no-source";
import { IconHint } from "@/components/trio/IconHint";
import { createFileRoute } from "@tanstack/react-router";
import { TickerIcon } from "@/components/TickerIcon";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react";
import { dataDate, type DataDate } from "@/lib/data-date";
import { computePriceTicks } from "@/lib/chart-math";
import { BackToTop, BriefNotice, PageSelect, SideTag, ThemeBulb, usePageTheme, useCrispBox, PageMenu } from "@/components/PageChrome";
import { ChartBackgroundPicker } from "@/components/ChartBackgroundPicker";
import { ChartInvertButton } from "@/components/ChartInvertButton";
import { INVERT_BG, INVERT_CANDLE, INVERT_LINES, invertEdge, invertY, useChartInvert } from "@/lib/chart-invert";
import { chartBackground, DEFAULT_CHART_BG, isChartBg, outlinedCandles, type ChartBgId } from "@/lib/chart-bg";
import { useSessionLog, type Observed } from "@/hooks/use-session-log";
import { etDayOf } from "@/lib/session/log";
import { potterFired } from "@/lib/session/replay";
import { BATCH, loadFiveMinute, loadHalfHour, loadHourly, loadStockInputs, preloadStockInputs, refreshStockInputs } from "@/lib/potter/data";
import { aggregate, confirmRuleText, entryDistancePct, HOURLY_TFS, rankSignals, regimeOf, scanTicker, signalsToCsv, withHalfHours, TF_NAME, type Regime, type ScanResult, type Setup, type Signal, type Status, type Tf } from "@/lib/potter/engine";
import { boxMap, MAP_GROUPS, type BoxRead, type Lean, type MapGroup } from "@/lib/potter/box-map";
import { ETF_TFS, POTTER_ETFS, leadingEtfs, scanEtf, activeEtfSignals, etfAboutToActivate, type EtfResult } from "@/lib/potter/etfs";
import { POTTER_ALL } from "@/lib/potter/watchlist";
import { POTTER_CONFIG } from "@/lib/potter/config";
import { liveBars, livePrice } from "@/lib/potter/live";
import { cbSideOf, entriesFirst, entryRead, groupSameBox, hotTickers, INSIDE_SETUPS, insideConfig, insideOnly, isInsideSetup, matchesBoard, WALL_SETUPS, type CbSide, type EntryState, type SignalGroup } from "@/lib/potter/board";
import { useLiveTicks, type Tick } from "@/lib/live-ticks";
import { swingLadder, SWING_STAGES, type SwingRow, type SwingStage } from "@/lib/potter/swing";

const TITLE = "Potter — PotterBox scanner";
const DESCRIPTION = "Scans your watchlist for PotterBox setups: boxes, cost basis, empty space, entry triggers, stops, targets and an options plan. Scanner only — it never places trades.";

export const Route = createFileRoute("/_authenticated/potter")({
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
  component: PotterPage,
});

const EXTRA_KEY = "potter.extra", BG_KEY = "potter.chartBg";
const OLD_LIST_KEY = "potter.watchlist";
const TF_KEY = "potter.tf";
const MAX_EXTRA = 40;
/** Cards and rows drawn before "Show more", so a long list stays quick on a phone. */
const CARDS_STEP = 12;
const ROWS_STEP = 8;
/** The timeframes the user can pick, longest first. */
const TF_CHOICES: Tf[] = ["M", "W", "3D", "24H", "12H", "8H", "4H", "2H", "1H", "45m", "30m", "15m"];
/** Monthly uses exchange months, higher boxes use hourly history, and short boxes use real five-minute bars. */
const SCAN_TFS: Tf[] = ["M", ...HOURLY_TFS, "45m", "30m", "15m"];
/** Each timeframe has its own colour wherever fired signals are listed. */
const TF_TONE: Partial<Record<Tf, string>> = { M: "bg-tf-m", W: "bg-tf-w", "3D": "bg-tf-3d", "8H": "bg-tf-8", "1H": "bg-tf-1", "24H": "bg-tf-24", "12H": "bg-tf-12", "4H": "bg-tf-4", "2H": "bg-tf-2", "45m": "bg-tf-45", "30m": "bg-tf-30", "15m": "bg-tf-15" };
const TF_EDGE: Partial<Record<Tf, string>> = { M: "border-t-tf-m", W: "border-t-tf-w", "3D": "border-t-tf-3d", "8H": "border-t-tf-8", "1H": "border-t-tf-1", "24H": "border-t-tf-24", "12H": "border-t-tf-12", "4H": "border-t-tf-4", "2H": "border-t-tf-2", "45m": "border-t-tf-45", "30m": "border-t-tf-30", "15m": "border-t-tf-15" };
const ALL_SET = new Set(POTTER_ALL);
/** Price downloads running at once. */
const SCAN_WORKERS = 6;
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
const price = (n: number) => n.toFixed(2);
/** The three states a setup can be in, in the order a decision reads them. */
const STATES: [Status, string, string][] = [
  ["TRIGGERED", "Fired", "A confirming candle closed through the call or put level"],
  ["READY", "Ready", "Through the level now: needs the confirming close"],
  ["WATCH", "Watch", "At the call or put level, facing empty space: arm it"],
];
type Side = "ALL" | "Long" | "Short";
/** The newest price of each ticker with a chart on screen; charts fold it into their forming candle. */
const NO_TICKS: Map<string, Tick> = new Map();
const TickContext = createContext(NO_TICKS);
/** Tickers asked for a newest price at once (the charts on screen). */
const LIVE_MAX = 40;
/** The last finished scan, kept while the tab is open so coming back to this page shows it at once. */
let lastScan: { results: ScanResult[]; failed: string[]; stale: string[]; regime: Regime; scannedAt: string; dated: DataDate | null } | null = null;
/** A short pause that lets the page stay responsive while a long list is worked through. */
const breathe = () => new Promise<void>((r) => window.setTimeout(r, 0));
/** Between full scans, the tickers that can enter next are read again right after each 15-minute close (every confirming candle ends on one): this many at most, Watch ones only this close (percent) to their line, this long after the close so the candle is in the feed. */
const HOT_MAX = 18, HOT_NEAR_PCT = 0.5, HOT_DELAY_SEC = 20;
/** Minutes after midnight in New York on a weekday; null at the weekend. */
function sessionMinute(): number | null {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date())) p[part.type] = part.value;
  return p["weekday"] === "Sat" || p["weekday"] === "Sun" ? null : Number(p["hour"]) * 60 + Number(p["minute"]);
}
const STATE_WORD_OF = (v: Status) => STATES.find(([s]) => s === v)?.[1] ?? v;
const clockET = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });
/** How a fired card's entry read is coloured. */
const ENTRY_TONE: Record<EntryState, string> = { HERE: "bg-brand text-on-brand", MOVING: "bg-ready text-background", LATE: "bg-foreground text-background", STOPPED: "bg-short text-background" };
/** The word shown for each signal state. */
const STATUS_WORD: Record<Status, string> = { TRIGGERED: "Fired", READY: "Ready", WATCH: "Watch" };

function PotterPage() {
  const [extras, setExtras] = useState<string[]>([]);
  const [tf, setTf] = useState<Tf>("24H");
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [dark, toggleTheme] = usePageTheme();
  const [chartBg, setChartBg] = useState<ChartBgId>(DEFAULT_CHART_BG);
  const [cardLimit, setCardLimit] = useState(CARDS_STEP);
  const [mapRows, setMapRows] = useState(ROWS_STEP);
  const [mapPick, setMapPick] = useState<MapGroup | null>(null);
  const [mapOpen, setMapOpen] = useState("");
  /** The swing board row whose chart is open (ticker and timeframe). */
  const [swingOpen, setSwingOpen] = useState("");
  const [results, setResults] = useState<ScanResult[]>(() => lastScan?.results ?? []);
  const watchlist = useMemo(() => [...POTTER_ALL, ...extras], [extras]);
  const map = useMemo(() => boxMap(results, tf, TF_CHOICES), [results, tf]);
  // The swing charts lead the page: every Weekly and 24H box or qualifying range, nearest its entry first.
  const ladder = useMemo(() => swingLadder(results), [results]);
  // Session review: the fired entries this scan holds for today (whatever the filters show), so the first time each was on the page is kept.
  const firedToday = useMemo(() => results.flatMap((r) => r.signals.filter((x) => TF_CHOICES.includes(x.tf)).flatMap((x): Observed[] => { const f = potterFired(x); return f ? [{ ...f, day: etDayOf(f.firedAt) }] : []; })), [results]);
  useSessionLog("potter", firedToday);
  const [failed, setFailed] = useState<string[]>(() => lastScan?.failed ?? []);
  // Tickers whose newest price is from an earlier day than the rest; named in the top bar until a scan finds them current.
  const [stale, setStale] = useState<string[]>(() => lastScan?.stale ?? []);
  const [regime, setRegime] = useState<Regime | null>(() => lastScan?.regime ?? null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scannedAt, setScannedAt] = useState<string>(() => lastScan?.scannedAt ?? "");
  const [dated, setDated] = useState<DataDate | null>(() => lastScan?.dated ?? null);
  const [pickedStatus, setStatus] = useState<Status>("TRIGGERED");
  /** The timeframes picked on the board; none picked = every timeframe. */
  const [tfsOn, setTfsOn] = useState<Tf[]>([]);
  const [side, setSide] = useState<Side>("ALL");
  const [boardOpen, setBoardOpen] = useState(false);
  const [etfOpen, setEtfOpen] = useState(false);
  /** Touches each wall needs before a box is listed. The playbook states no minimum, so it is the user's setting. */
  const [minTouches, setMinTouches] = useState(0);
  // Playbook filters: one setup at a time and the side of cost basis. Inside-box setups are read only once their filter is picked.
  const [setupOn, setSetupOn] = useState<Setup | null>(null);
  const [cbOn, setCbOn] = useState<CbSide | null>(null);
  const [inside, setInside] = useState<{ of: ScanResult[]; signals: Signal[] } | null>(null);
  const [insideDone, setInsideDone] = useState<number | null>(null);
  const runId = useRef(0);
  const [hotAt, setHotAt] = useState("");
  const resultsRef = useRef(results), regimeRef = useRef<Regime>("Range"), scanningRef = useRef(false);
  resultsRef.current = results;
  regimeRef.current = regime ?? "Range";

  useEffect(() => {
    try {
      // Tickers saved before the watchlist became the All list carry over as manual additions.
      const saved: unknown = JSON.parse(window.localStorage.getItem(EXTRA_KEY) ?? window.localStorage.getItem(OLD_LIST_KEY) ?? "null");
      if (Array.isArray(saved)) setExtras([...new Set(saved.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !ALL_SET.has(s)))].slice(0, MAX_EXTRA));
      const savedTf = window.localStorage.getItem(TF_KEY);
      const choice = TF_CHOICES.find((t) => t === savedTf);
      if (choice) setTf(choice);
      const bg = window.localStorage.getItem(BG_KEY);
      if (isChartBg(bg)) setChartBg(bg);
    } catch { /* keep the All list and 24H */ }
    setReady(true);
  }, []);


  const scan = useCallback(async (list: string[]) => {
    const id = ++runId.current;
    scanningRef.current = true;
    setProgress({ done: 0, total: list.length });
    const now = Math.floor(Date.now() / 1000);
    let reg: Regime = "Range";
    try {
      const [spy, qqq] = await Promise.all([loadHourly("SPY"), loadHourly("QQQ")]);
      const a = regimeOf(aggregate(spy, "24H").filter((b) => b.end <= now)), b = regimeOf(aggregate(qqq, "24H").filter((x) => x.end <= now));
      reg = a === b ? a : "Range";
    } catch { /* regime stays Range when the indexes cannot be read */ }
    if (id !== runId.current) return;
    setRegime(reg);
    const found: ScanResult[] = [], bad: string[] = [], stamps: number[] = [], newest: [string, number][] = [];
    const order = new Map(list.map((sym, i) => [sym, i]));
    const publish = () => { const sorted = found.slice().sort((x, y) => (order.get(x.summary.ticker) ?? 0) - (order.get(y.summary.ticker) ?? 0)); setResults(sorted); return sorted; };
    let next = 0, done = 0;
    const worker = async () => {
      while (next < list.length && id === runId.current) {
        // Several stocks' history arrives in one request; each is then read from what came back.
        const chunk = list.slice(next, (next += BATCH));
        await preloadStockInputs(chunk);
        for (const sym of chunk) {
        if (id !== runId.current) return;
        try {
          // Real five-minute bars build the short boxes and their 15-minute confirmation; never inflate half-hour bars.
          const { hourly, fine, monthly } = await loadStockInputs(sym);
          found.push(scanTicker(sym, hourly, fine, now, reg, undefined, SCAN_TFS, monthly));
          stamps.push(hourly[hourly.length - 1]?.t ?? 0); newest.push([sym, hourly[hourly.length - 1]?.t ?? 0]);
        } catch { bad.push(sym); }
        done += 1;
        if (id === runId.current) {
          setProgress({ done, total: list.length });
          // Results appear while the long list is still loading; a finished scan stays up until the new one is complete.
          // Publish once at completion: partial scans repeatedly replaced visible cards and their rankings.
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
    lastScan = { results: sorted, failed: bad, stale: old, regime: reg, scannedAt: at, dated };
  }, []);

  useEffect(() => { if (ready) void scan(watchlist); return () => { runId.current++; }; }, [ready, watchlist, scan]);
  // The whole list is scanned again by itself at every 09:30 ET open, and then every ten minutes of the regular session (prices are kept that long), so a setup is not waiting on a manual rescan.
  useEffect(() => {
    if (!ready) return;
    let last = Date.now();
    const timer = window.setInterval(() => {
      const p: Record<string, string> = {};
      for (const part of new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date())) p[part.type] = part.value;
      const min = Number(p["hour"]) * 60 + Number(p["minute"]);
      if (p["weekday"] === "Sat" || p["weekday"] === "Sun" || min < 570 || min >= 965) return;
      const sinceMin = (Date.now() - last) / 60000, openedSince = min - 570 < sinceMin;
      if (openedSince || (sinceMin >= 10 && document.visibilityState === "visible")) { last = Date.now(); void scan(watchlist); }
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [ready, watchlist, scan]);

  const save = (list: string[]) => {
    setExtras(list);
    try { window.localStorage.setItem(EXTRA_KEY, JSON.stringify(list)); } catch { /* storage is optional */ }
  };
  const pickTf = (next: Tf) => {
    setTf(next);
    setCardLimit(CARDS_STEP);
    try { window.localStorage.setItem(TF_KEY, next); } catch { /* storage is optional */ }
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
  const downloadCsv = () => {
    const url = URL.createObjectURL(new Blob([signalsToCsv(shown)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "potterbox-signals.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  // Every setup, best first (fired ones still at their entry lead); the board narrows it by direction, timeframe and state.
  const wantInside = isInsideSetup(setupOn), insideSignals = inside?.of === results ? inside.signals : null;
  useEffect(() => {
    if (!wantInside || insideSignals || !results.length) return;
    let live = true;
    void (async () => {
      const cfg = insideConfig(), now = Date.now() / 1000, found: Signal[] = [];
      let done = 0;
      for (const r of results) {
        if (!live) return;
        try { const { hourly, fine, monthly } = await loadStockInputs(r.summary.ticker); found.push(...insideOnly(scanTicker(r.summary.ticker, hourly, fine, now, regimeRef.current, cfg, SCAN_TFS, monthly).signals)); } catch { /* a ticker without prices has no inside-box read */ }
        done += 1;
        if (done % 6 === 0) { setInsideDone(done); await breathe(); }
      }
      if (live) { setInside({ of: results, signals: found }); setInsideDone(null); }
    })();
    return () => { live = false; };
  }, [wantInside, insideSignals, results]);
  const touchOk = (x: Signal) => TF_CHOICES.includes(x.tf) && Math.min(x.topTouches, x.floorTouches) >= minTouches;
  // Every setup before the playbook filters, best first: the wall-break list, or the inside-box reads while one of their filters is picked.
  const unfiltered = useMemo(() => entriesFirst(rankSignals((wantInside ? insideSignals ?? [] : results.flatMap((r) => r.signals)).filter(touchOk))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, minTouches, wantInside, insideSignals]);
  const pool = useMemo(() => unfiltered.filter((x) => matchesBoard(x, { setup: setupOn, cb: cbOn })), [unfiltered, setupOn, cbOn]);
  const sided = useMemo(() => pool.filter((x) => side === "ALL" || x.dir === side), [pool, side]);
  const scoped = sided.filter((x) => !tfsOn.length || tfsOn.includes(x.tf));
  // One card per box: the same box on several timeframes, in the same state and direction, is one plan.
  const groups = useMemo(() => groupSameBox(pool.filter((x) => (side === "ALL" || x.dir === side) && (!tfsOn.length || tfsOn.includes(x.tf)))), [pool, side, tfsOn]);
  // The picked state, or the first state that has setups on the picked timeframes: a timeframe with setups never opens on an empty list.
  const status: Status = groups.some((g) => g.lead.status === pickedStatus) ? pickedStatus : STATES.find(([v]) => groups.some((g) => g.lead.status === v))?.[0] ?? pickedStatus;
  const shown = scoped.filter((x) => x.status === status);
  const shownGroups = groups.filter((g) => g.lead.status === status);
  const stateWord = STATES.find(([v]) => v === status)?.[1] ?? "";
  const scopeWord = !tfsOn.length ? "all timeframes" : `the ${TF_CHOICES.filter((t) => tfsOn.includes(t)).map((t) => TF_NAME[t]).join(", ")}`;
  const toggleTf = (t: Tf) => { setTfsOn(tfsOn.includes(t) ? tfsOn.filter((x) => x !== t) : [...tfsOn, t]); setCardLimit(CARDS_STEP); };
  // "All" lists the long setups first and the short ones under them, each best first.
  const sections: [string, SignalGroup[]][] = side === "ALL" ? [["Long", shownGroups.filter((g) => g.lead.dir === "Long")], ["Short", shownGroups.filter((g) => g.lead.dir === "Short")]] : [[side, shownGroups]];
  // Live candles: only tickers whose chart is on screen are asked for their newest price.
  const liveSyms = useMemo(() => etfOpen ? [...POTTER_ETFS] : [...new Set([...sections.flatMap(([, list]) => list.slice(0, cardLimit).map((g) => g.lead.ticker)), ...(mapOpen ? [mapOpen] : []), ...(swingOpen ? [swingOpen.split("|")[0]!] : [])])].slice(0, LIVE_MAX),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [etfOpen, groups, status, side, cardLimit, mapOpen, swingOpen]);
  const [ticks, setTicks] = useState(NO_TICKS);
  useLiveTicks(liveSyms, (got) => setTicks((prev) => new Map([...prev, ...got])));
  // Faster than the full scan: right after each 15-minute close, the few tickers that can enter next are downloaded and read again, so a confirming close shows within seconds.
  // Weekly and 24H setups through their wall lead the re-read for the hourly confirmation.
  const hot = useMemo(() => [...new Set([...ladder.filter((r) => r.stage === "READY").map((r) => r.s.ticker), ...hotTickers(pool, HOT_MAX, HOT_NEAR_PCT)])].slice(0, HOT_MAX), [ladder, pool]);
  const hotRef = useRef(hot);
  hotRef.current = etfOpen ? [...new Set([...POTTER_ETFS, ...hot])].slice(0, HOT_MAX) : hot;
  useEffect(() => {
    if (!ready) return;
    const slotOf = () => Math.floor((Date.now() / 1000 - HOT_DELAY_SEC) / 900);
    let slot = slotOf(), busy = false, active = true;
    const timer = window.setInterval(() => {
      const next = slotOf();
      if (next === slot || busy) return;
      slot = next;
      const min = sessionMinute(), list = hotRef.current;
      if (min == null || min < 570 || min >= 965 || scanningRef.current || document.visibilityState !== "visible" || !list.length) return;
      busy = true;
      void (async () => {
        try {
          await refreshStockInputs(list);
          const now = Math.floor(Date.now() / 1000), fresh = new Map<string, ScanResult>();
          await Promise.all(list.map(async (sym) => {
            try { const { hourly, fine, monthly } = await loadStockInputs(sym); fresh.set(sym, scanTicker(sym, hourly, fine, now, regimeRef.current, undefined, SCAN_TFS, monthly)); } catch { /* keeps the scan's result */ }
          }));
          if (!active || !fresh.size || scanningRef.current) return;
          const merged = resultsRef.current.map((r) => fresh.get(r.summary.ticker) ?? r);
          setResults(merged);
          if (lastScan) lastScan = { ...lastScan, results: merged };
          setHotAt(clockET(Date.now()));
        } finally { busy = false; }
      })();
    }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [ready]);
  const regimeTone = regime === "Uptrend" ? "text-long" : regime === "Downtrend" ? "text-short" : "text-muted-foreground";

  return (
    <div className="potter-terminal min-h-dvh bg-background text-foreground">
      <style>{`
        .potter-terminal { --background:#101014; --foreground:#ececf0; --card:#17171c; --muted:#202026; --muted-foreground:#96969f; --box-border:#73737d; --divider:#34343c; --pill-border:#44444d; --long:#69d9b8; --short:#ff7f87; --ready:#c9a2f7; --chart-std:#17171c; --chart-frame:#777780; --candle-edge:#17171c; --box-shadow:none; }
        .potter-terminal .page-topbar { background:#101014; border-bottom:1px solid #34343c; border-radius:0; }
        .potter-terminal [data-testid="swing-board"] { font-variant-numeric:tabular-nums; }
        .potter-terminal [data-testid="swing-board"] svg.bg-chart-surface { border-radius:0; box-shadow:none; }
        .potter-terminal .terminal-label { font-family:ui-monospace,SFMono-Regular,monospace; font-size:10px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted-foreground); }
        .potter-terminal .terminal-label::before { content:'▪'; color:#e7d69e; margin-right:7px; }
      `}</style>
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="potter" />
        <p className="order-last min-w-0 basis-full text-[12px] text-muted-foreground sm:text-[12.5px] lg:order-none lg:flex-1 lg:basis-0" role="status">
          {progress ? `Scanning ${progress.done}/${progress.total}…` : scannedAt ? `Updated ${scannedAt} ET · every 10m when open · ${hotAt ? `near entries re-read ${hotAt}` : "near entries at each 15m close"}` : "Loading prices…"}
          {dated && <span data-testid="data-date" className="font-semibold text-foreground"> · Prices {dated.label} · {dated.onDay === dated.total ? `all ${dated.total} tickers` : `${dated.onDay}/${dated.total} on date`}</span>}
          {!progress && feedNotice(failed, stale) && <span data-testid="feed-note" className="font-semibold text-short"> · {feedNotice(failed, stale)}</span>}
          {!progress && regime && <> · SPY/QQQ: <strong className={regimeTone}>{regime}</strong></>}
        </p>
              <PageMenu>
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" onClick={() => void scan(watchlist)} disabled={Boolean(progress)} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Scan again</button>
          <button type="button" onClick={downloadCsv} disabled={!shown.length} className="rounded-full border border-pill bg-card shadow-box px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Download CSV</button>
        </PageMenu>
      </header>

      <TickContext.Provider value={ticks}>
      <main className="mx-auto grid w-full min-w-0 max-w-[1200px] gap-4 px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
        {!etfOpen && <SwingBoard rows={ladder} busy={Boolean(progress)} open={swingOpen} onOpen={setSwingOpen} dark={dark} bg={chartBg} onBg={changeChartBg} />}
        <details data-testid="full-scanner" className="group rounded-lg border border-edge bg-card shadow-box">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3"><span className="text-[14px] font-bold">Browse all timeframes &amp; filters <span className="ml-2 text-[12px] font-normal text-muted-foreground">Full scanner · ETF · custom tickers</span></span><ChevronDown className="size-4 shrink-0 group-open:rotate-180" /></summary>
        <section aria-label="Signals" className="grid min-w-0 gap-4 border-t border-divider p-3 sm:p-4">
          <div className="grid min-w-0 gap-4 rounded-lg border-[1.5px] border-edge bg-card p-3 shadow-box sm:p-4">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div>
                <h2 className="text-lg font-bold">What to act on</h2>
                <p className="text-[13.5px] text-muted-foreground" data-testid="board-summary">
                  {etfOpen ? "SPY · QQQ · IWM — ETF setups only" : progress && !pool.length ? "Scanning…" : boardOpen
                    ? <>{groups.length} setups on {scopeWord} · choose a state below</>
                    : <>{groups.length} setups on {scopeWord} · <span className="text-long">{groups.filter((g) => g.lead.dir === "Long").length} long</span> · <span className="text-short">{groups.filter((g) => g.lead.dir === "Short").length} short</span></>}
                  {!etfOpen && status !== pickedStatus && <span data-testid="state-fallback" className="font-semibold text-foreground"> · none {STATE_WORD_OF(pickedStatus)} now, showing {STATE_WORD_OF(status)}</span>}
                </p>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
              <button type="button" aria-pressed={etfOpen} aria-expanded={etfOpen} aria-controls="etf-results" onClick={() => setEtfOpen(!etfOpen)} className={`inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-pill px-4 text-[13px] font-bold ${etfOpen ? "bg-brand text-on-brand" : "bg-background text-foreground"}`}>ETF</button>
              <div role="group" aria-label="Direction" hidden={!boardOpen || etfOpen} className="flex rounded-full border border-pill p-0.5">
                {(["Long", "Short", "ALL"] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={side === v} onClick={() => { setSide(v); setCardLimit(CARDS_STEP); }}
                    className={`rounded-full px-4 py-1.5 text-[14px] font-bold ${side === v ? (v === "Long" ? "bg-long text-background" : v === "Short" ? "bg-short text-background" : "bg-brand text-on-brand") : v === "Long" ? "text-long" : v === "Short" ? "text-short" : "text-muted-foreground"}`}>
                    {v === "ALL" ? "All" : v === "Long" ? "▲ Long" : "▼ Short"}
                  </button>
                ))}
              </div>
              <button type="button" hidden={etfOpen} className="grid size-9 shrink-0 place-items-center rounded-full border border-pill text-foreground" aria-label={boardOpen ? "Fold What to act on" : "Expand What to act on"} title={boardOpen ? "Fold What to act on" : "Expand What to act on"} aria-expanded={boardOpen} aria-controls="potter-board-controls" onClick={() => setBoardOpen((open) => !open)}>
                {boardOpen ? <ChevronUp className="size-5" /> : <ChevronDown className="size-5" />}
              </button>
              </div>
            </div>
            {!boardOpen && !etfOpen && (
              <div role="group" aria-label="Decision snapshot" className="-mt-1 grid gap-2 md:grid-cols-3" data-testid="folded-decision-snapshot">
                {STATES.map(([value, label, hint]) => {
                  const list = groups.filter((g) => g.lead.status === value).map((g) => g.lead);
                  return <BoardBrief key={value} status={value} label={label} hint={hint} list={list} selected={status === value} onPick={() => { setStatus(value); setCardLimit(CARDS_STEP); }} />;
                })}
              </div>
            )}
            <div id="potter-board-controls" hidden={!boardOpen || etfOpen}>
            <div className="grid gap-4">
            <div role="group" aria-label="Setup state" className="grid gap-2 sm:grid-cols-3">
              {STATES.map(([v, label, hint]) => (
                <button key={v} type="button" aria-pressed={status === v} onClick={() => { setStatus(v); setCardLimit(CARDS_STEP); }}
                  className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-lg border-[1.5px] p-3 text-left ${status === v ? "border-brand bg-brand text-on-brand" : "border-edge bg-background"}`}>
                  <span className="row-span-2 text-3xl font-bold tabular-nums">{groups.filter((g) => g.lead.status === v).length}</span>
                  <span className="text-[15px] font-bold">{label}</span>
                  <span className={`text-[12.5px] ${status === v ? "text-on-brand" : "text-muted-foreground"}`}>{hint}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-bold text-muted-foreground">Timeframes</span>
              <div role="group" aria-label="Timeframes" className="flex flex-wrap items-center gap-1.5">
                <button type="button" aria-pressed={!tfsOn.length} onClick={() => { setTfsOn([]); setCardLimit(CARDS_STEP); }}
                  className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${!tfsOn.length ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>
                  All <span className="tabular-nums opacity-80">{sided.length}</span>
                </button>
                {/* Every timeframe with a setup in any state, counted across all three states: Weekly waiting at its wall is not hidden while Fired is picked. */}
                {TF_CHOICES.filter((t) => tfsOn.includes(t) || sided.some((x) => x.tf === t)).map((t) => {
                  const n = sided.filter((x) => x.tf === t).length, on = tfsOn.includes(t);
                  return (
                    <button key={t} type="button" aria-pressed={on} onClick={() => toggleTf(t)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"} ${n || on ? "" : "opacity-60"}`}>
                      <span aria-hidden className={`size-2 rounded-full ${TF_TONE[t] ?? "bg-foreground"}`} />{TF_NAME[t]} <span className="tabular-nums opacity-80">{n}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-bold text-muted-foreground">Setup</span>
              <div role="group" aria-label="Playbook setup" className="flex flex-wrap items-center gap-1.5">
                {([null, ...WALL_SETUPS, ...INSIDE_SETUPS] as (Setup | null)[]).map((v) => {
                  const on = setupOn === v, insideChip = isInsideSetup(v);
                  // Counts follow the chosen direction, timeframes, state and side of cost basis; inside-box setups are counted once they have been read.
                  const from = insideChip ? (wantInside && insideSignals ? unfiltered : null) : wantInside ? null : unfiltered;
                  const n = from?.filter((x) => (side === "ALL" || x.dir === side) && (!tfsOn.length || tfsOn.includes(x.tf)) && x.status === status && matchesBoard(x, { setup: v, cb: cbOn })).length;
                  return (
                    <button key={v ?? "all"} type="button" aria-pressed={on} data-inside={insideChip || undefined} title={insideChip ? "Inside-box entry: listed only while this filter is picked" : undefined}
                      onClick={() => { setSetupOn(v); setCardLimit(CARDS_STEP); }} className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>
                      {v ?? "All"}{n != null && <span className="tabular-nums opacity-80"> {n}</span>}
                    </button>
                  );
                })}
              </div>
              {wantInside && <span role="status" className="text-[12px] text-muted-foreground">{insideSignals ? "Inside-box entry: shown only while this filter is picked." : `Reading inside-box entries${insideDone != null ? ` · ${insideDone}/${results.length}` : ""}…`}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-bold text-muted-foreground">Cost basis</span>
              <div role="group" aria-label="Side of cost basis" className="flex flex-wrap items-center gap-1.5">
                {([[null, "Either side"], ["ABOVE", "Price above"], ["BELOW", "Price below"]] as [CbSide | null, string][]).map(([v, word]) => {
                  const on = cbOn === v;
                  return <button key={word} type="button" aria-pressed={on} onClick={() => { setCbOn(v); setCardLimit(CARDS_STEP); }} className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>{word}</button>;
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-bold text-muted-foreground">Min touches per wall</span>
              <div role="group" aria-label="Minimum touches per wall" className="flex items-center gap-1.5">
                {[0, 2, 3].map((n) => (
                  <button key={n} type="button" aria-pressed={minTouches === n} onClick={() => { setMinTouches(n); setCardLimit(CARDS_STEP); }}
                    className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${minTouches === n ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>{n === 0 ? "All boxes" : `${n}+`}</button>
                ))}
              </div>
              <span className="text-[12px] text-muted-foreground">Your setting: the playbook states no minimum.</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-divider pt-3 text-[13px] text-muted-foreground">
              <span>Scanning <strong className="text-foreground">{watchlist.length} stocks</strong></span>
              {extras.map((sym) => (
                <span key={sym} className="inline-flex items-center gap-1 rounded-full border border-pill bg-background py-0.5 pl-2.5 pr-1 font-semibold text-foreground">
                  <TickerIcon symbol={sym} />{sym}
                  <IconHint word={`Remove ${sym}`}><button type="button" aria-label={`Remove ${sym}`} onClick={() => save(extras.filter((x) => x !== sym))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button></IconHint>
                </span>
              ))}
              <form onSubmit={(e) => { e.preventDefault(); add(); }} className="ml-auto flex gap-1.5">
                <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add ticker" aria-label="Add ticker" className="w-28 rounded-full border border-pill bg-background px-3 py-1 text-[13px] text-foreground" />
                <button type="submit" className="rounded-full bg-foreground px-3 py-1 text-[13px] font-semibold text-background">Add</button>
              </form>
            </div>
            </div>
            </div>
          </div>
          <EtfSetups open={etfOpen} refreshed={`${scannedAt}|${hotAt}`} regime={regime ?? "Range"} dark={dark} bg={chartBg} onBg={changeChartBg} />
          {!etfOpen && sections.map(([name, list]) => (
            <div key={name} role="region" aria-label={`${name} setups`} className="grid gap-3">
              <h3 className={`flex min-w-0 flex-wrap items-baseline gap-2 text-[15px] font-bold ${name === "Long" ? "text-long" : "text-short"}`}>{name === "Long" ? "▲ Long" : "▼ Short"} <span className="text-[13px] font-semibold text-muted-foreground">{list.length} {stateWord.toLowerCase()}, {status === "TRIGGERED" ? `${list.filter((g) => entryRead(g.lead, g.lead.live)?.state === "HERE").length} still at the entry, those first` : status === "READY" ? "closest to the line first" : "cleanest box first"}</span></h3>
              {list.length === 0 && !progress && <p className="rounded-lg border border-edge bg-card p-4 text-[14px] text-muted-foreground shadow-box">No {name.toLowerCase()} setups {stateWord.toLowerCase()} on {scopeWord} right now.</p>}
              <div className="grid items-start gap-4 md:grid-cols-2">
                {list.slice(0, cardLimit).map((g) => <MemoSignalCard key={`${g.lead.ticker}-${g.lead.tf}`} s={g.lead} also={g.also} dark={dark} bg={chartBg} onBg={changeChartBg} colour={tfsOn.length !== 1} />)}
              </div>
            </div>
          ))}
          {!etfOpen && sections.some(([, list]) => list.length > cardLimit) && (
            <button type="button" onClick={() => setCardLimit(cardLimit + CARDS_STEP)} className="justify-self-center rounded-full border border-pill bg-card shadow-box px-5 py-2 text-[13px] font-semibold">
              Show more
            </button>
          )}
        </section>
        </details>

        {!etfOpen && (() => {
          // The first group with tickers leads until the user picks one.
          const on = mapPick ?? MAP_GROUPS.find(([g]) => map[g].length)?.[0] ?? "LINE";
          const rows = map[on];
          return (
            <details data-testid="box-map-drawer" className="group rounded-lg border border-edge bg-card shadow-box">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[14px] font-bold">Box map <span className="ml-auto mr-3 text-[12px] font-normal text-muted-foreground">Explore every ticker</span><ChevronDown className="size-4 group-open:rotate-180" /></summary>
            <section aria-label="Box map" className="grid gap-3 border-t border-divider p-3 sm:p-4">
              <div>
                <h2 className="text-lg font-bold">Box map <span className="text-[13px] font-medium text-muted-foreground">· where every ticker sits in its {TF_NAME[tf]} box</span></h2>
                <p className="max-w-[80ch] text-[13px] text-muted-foreground">Cost basis is the middle of the box: above it the top is the next stop, below it the floor. The only entry is a fresh confirming close ({confirmRuleText()}) out through the top (calls) or the floor (puts), toward untouched empty space. Tap a ticker for its chart.</p>
              </div>
              <div role="group" aria-label="Box map timeframe" className="flex flex-wrap items-center gap-1.5">
                {TF_CHOICES.map((t) => (
                  <button key={t} type="button" aria-pressed={tf === t} onClick={() => { pickTf(t); setMapRows(ROWS_STEP); setMapOpen(""); }}
                    className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold sm:py-1 ${tf === t ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>
                    {TF_NAME[t]}
                  </button>
                ))}
              </div>
              <div role="group" aria-label="Box map groups" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {MAP_GROUPS.map(([g, label, hint]) => (
                  <button key={g} type="button" aria-pressed={on === g} onClick={() => { setMapPick(g); setMapRows(ROWS_STEP); setMapOpen(""); }}
                    className={`grid content-start gap-0.5 rounded-lg border-[1.5px] p-3 text-left shadow-box ${on === g ? "border-brand bg-brand text-on-brand" : "border-edge bg-card"}`}>
                    <span className="text-2xl font-bold tabular-nums">{map[g].length}</span>
                    <span className="text-[13.5px] font-bold">{label}</span>
                    <span className={`text-[12px] ${on === g ? "text-on-brand" : "text-muted-foreground"}`}>{hint}</span>
                  </button>
                ))}
              </div>
              {rows.length === 0
                ? <p className="rounded-lg border border-edge bg-card p-5 text-[15px] shadow-box">{progress ? "Scanning…" : "No tickers here on this timeframe."}</p>
                : <ul className="grid gap-2">
                    {rows.slice(0, mapRows).map((r) => <MapRow key={r.ticker} r={r} dark={dark} bg={chartBg} onBg={changeChartBg} open={mapOpen === r.ticker} onToggle={() => setMapOpen(mapOpen === r.ticker ? "" : r.ticker)} />)}
                  </ul>}
              {rows.length > mapRows && (
                <button type="button" onClick={() => setMapRows(mapRows + ROWS_STEP)} className="justify-self-center rounded-full border border-pill bg-card shadow-box px-5 py-2 text-[13px] font-semibold">
                  Show more ({rows.length - mapRows} left)
                </button>
              )}
            </section>
            </details>
          );
        })()}

        <p className="max-w-[80ch] text-[13px] text-muted-foreground">
          Scanner only: it finds and ranks setups and never places a trade. Position size is your decision. Not checked here: earnings dates, FOMC/CPI dates and live option prices (so no "cheap contract" flag).
        </p>
      </main>
      </TickContext.Provider>
      <BriefNotice text={note || (failed.length ? `No prices for ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` +${failed.length - 3}` : ""} — skipped` : "")} />
      <BackToTop />
    </div>
  );
}

const LEAN_TONE: Record<Lean, string> = { UP: "bg-long text-background", DOWN: "bg-short text-background", NONE: "bg-muted text-muted-foreground" };
const LEAN_WORD: Record<Lean, string> = { UP: "above cost basis", DOWN: "below cost basis", NONE: "no box" };
/** One ticker on the box map: where price sits between floor, cost basis and top, what the playbook waits for, and the other timeframes. */
function MapRow({ r, dark, bg, onBg, open, onToggle }: { r: BoxRead; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void; open: boolean; onToggle: () => void }) {
  const up = r.cb != null && r.price >= r.cb;
  // The edge shows the setup's direction; with no setup, the side of cost basis price holds.
  const edge = r.signal ? (r.signal.dir === "Long" ? "border-l-long" : "border-l-short") : r.cb == null ? "border-l-edge" : up ? "border-l-long" : "border-l-short";
  // The bar keeps a margin either side so a price outside the box still shows.
  const spot = (v: number) => `${10 + Math.min(1.1, Math.max(-0.1, v)) * 80}%`;
  const cbAt = r.top != null && r.floor != null && r.cb != null && r.top > r.floor ? (r.cb - r.floor) / (r.top - r.floor) : 0.5;
  return (
    <li className={`rounded-lg border-[1.5px] border-edge border-l-[5px] bg-card shadow-box ${edge}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} disabled={!r.signal} aria-label={`${r.ticker}${r.signal ? " — show its chart" : ""}`}
        className="grid w-full items-center gap-x-5 gap-y-3 p-3 text-left sm:p-4 lg:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1.5fr)_auto]">
        <span className="grid gap-0.5">
          <span className="flex items-center gap-2 text-lg font-bold"><TickerIcon symbol={r.ticker} />{r.ticker}</span>
          <span className="text-[13.5px] tabular-nums">{Number.isFinite(r.price) ? price(r.price) : "—"}</span>
          {r.line && <span className="text-[12px] text-muted-foreground">{r.line.pct.toFixed(1)}% from {r.line.name}</span>}
        </span>
        {r.top != null && r.cb != null && r.floor != null && r.at != null ? (
          <span className="grid gap-1" role="img" aria-label={`Floor ${price(r.floor)}, cost basis ${price(r.cb)}, top ${price(r.top)}; price ${price(r.price)}`}>
            <span className="relative block h-7">
              <span className="absolute top-1/2 h-2 -translate-y-1/2 rounded-l-full bg-short/25" style={{ left: "10%", width: `${cbAt * 80}%` }} />
              <span className="absolute top-1/2 h-2 -translate-y-1/2 rounded-r-full bg-long/25" style={{ left: spot(cbAt), width: `${(1 - cbAt) * 80}%` }} />
              {[0, cbAt, 1].map((v, i) => <span key={i} className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-foreground/60" style={{ left: spot(v) }} />)}
              <span className={`absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card ${up ? "bg-long" : "bg-short"}`} style={{ left: spot(r.at) }} />
            </span>
            <span className="grid grid-cols-3 text-[12px] tabular-nums text-muted-foreground">
              <span>Floor {price(r.floor)} · {r.floorTouches}×</span>
              <span className="text-center">Cost basis {price(r.cb)}</span>
              <span className="text-right">Top {price(r.top)} · {r.topTouches}×</span>
            </span>
          </span>
        ) : <span className="text-[13px] text-muted-foreground">No box lines on this timeframe</span>}
        <span className="grid gap-1 text-[13.5px]">
          {r.signal && <span className="flex flex-wrap items-center gap-2 font-bold"><SideTag long={r.signal.dir === "Long"} word={r.signal.dir} /><span>{r.signal.setup} · {STATUS_WORD[r.signal.status]}</span></span>}
          <span>{r.plan}</span>
        </span>
        <span className="flex flex-wrap gap-1" role="list" aria-label="Side of cost basis on each timeframe">
          {r.stack.map((s) => <span key={s.tf} role="listitem" title={`${TF_NAME[s.tf]}: ${LEAN_WORD[s.lean]}`} aria-label={`${TF_NAME[s.tf]}: ${LEAN_WORD[s.lean]}`} className={`rounded-md px-1.5 py-0.5 text-[11.5px] font-bold ${LEAN_TONE[s.lean]}`}>{s.tf}</span>)}
        </span>
      </button>
      {open && r.signal && <div className="border-t border-divider p-3 sm:p-4"><SignalCard s={r.signal} dark={dark} bg={bg} onBg={onBg} /></div>}
    </li>
  );
}

/** One focused workspace: existing quality ranking, a short list, and one selected plan. */
function SwingBoard({ rows, busy, open, onOpen, dark, bg, onBg }: { rows: SwingRow[]; busy: boolean; open: string; onOpen: (key: string) => void; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void }) {
  const [stage, setStage] = useState<SwingStage | null>(null);
  const [tf, setTf] = useState<Tf | null>(null);
  const [direction, setDirection] = useState<"Long" | "Short" | null>(null);
  const [limit, setLimit] = useState(6);
  // Reuse the full scanner's quality ordering and entry-read ordering; no new strategy score.
  const ranked = useMemo(() => {
    const bySignal = new Map(rows.map((r) => [r.s, r]));
    return entriesFirst(rankSignals(rows.map((r) => r.s))).map((s) => bySignal.get(s)!);
  }, [rows]);
  const scoped = ranked.filter((r) => (!tf || r.s.tf === tf) && (!direction || r.s.dir === direction));
  const list = scoped.filter((r) => !stage || r.stage === stage);
  const picked = list.find((r) => `${r.s.ticker}|${r.s.tf}` === open) ?? list[0];
  const selectedKey = picked ? `${picked.s.ticker}|${picked.s.tf}` : "";
  useEffect(() => { if (open !== selectedKey) onOpen(selectedKey); }, [open, selectedKey, onOpen]);
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground hover:border-brand"}`;
  const words: Record<SwingStage, string> = { FIRED: "Fired", READY: "Awaiting close", WATCH: "Watch" };
  const fired = rows.filter((r) => r.stage === "FIRED").length;
  const waiting = rows.filter((r) => r.stage === "READY").length;
  return (
    <section aria-label="Weekly and 24H swing board" data-testid="swing-board" className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-4">
        <div className="flex items-center gap-3"><h1 className="text-sm font-semibold tracking-[0.2em]">POTTER</h1><span className="terminal-label">Weekly / 24H</span></div>
        <p data-testid="swing-summary" className="font-mono text-[10px] tracking-wide text-muted-foreground">{busy && !rows.length ? "SCANNING…" : `${fired} FIRED · ${waiting} AWAITING CLOSE · ${rows.length} SETUPS`}</p>
      </div>
      <div className="grid min-w-0 items-start gap-4">
        <aside className="order-last grid min-w-0 gap-3 border border-edge bg-card p-3 sm:p-4" aria-label="Ranked swing watchlist">
          <div className="flex items-center justify-between px-1"><h2 className="terminal-label">Setup log</h2><span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Quality ranked</span></div>
          <div role="group" aria-label="Swing timeframe" className="grid w-full max-w-xs grid-cols-3 gap-1 border border-pill bg-card p-1">
            {([null, "W", "24H"] as (Tf | null)[]).map((t) => <button key={t ?? "both"} type="button" aria-pressed={tf === t} onClick={() => { setTf(t); setLimit(6); }} className={`py-1.5 text-[11px] font-mono uppercase ${tf === t ? "bg-brand text-on-brand" : "text-muted-foreground"}`}>{t ? TF_NAME[t] : "Both"}</button>)}
          </div>
          <details className="group border border-pill bg-card" data-testid="swing-filters">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[12px] font-semibold"><span className="flex items-center gap-2"><SlidersHorizontal className="size-3.5" />{stage ? words[stage] : "All states"} · {direction ? direction === "Long" ? "Calls" : "Puts" : "Both sides"}</span><ChevronDown className="size-3.5 group-open:rotate-180" /></summary>
            <div className="grid gap-3 border-t border-divider p-2">
              <div role="group" aria-label="Swing stage" className="flex flex-wrap gap-1">
                <button type="button" aria-pressed={stage == null} onClick={() => { setStage(null); setLimit(6); }} className={chip(stage == null)}>All</button>
                {SWING_STAGES.map((v) => <button key={v} type="button" aria-pressed={stage === v} onClick={() => { setStage(v); setLimit(6); }} className={chip(stage === v)}>{words[v]} <span className="ml-1 opacity-70">{scoped.filter((r) => r.stage === v).length}</span></button>)}
              </div>
              <div role="group" aria-label="Swing direction" className="flex flex-wrap gap-1">
                {([null, "Long", "Short"] as const).map((d) => <button key={d ?? "all"} type="button" aria-pressed={direction === d} onClick={() => { setDirection(d); setLimit(6); }} className={chip(direction === d)}>{d === "Long" ? "Calls" : d === "Short" ? "Puts" : "Both sides"}</button>)}
              </div>
            </div>
          </details>
          <div className="flex justify-between px-1 text-[11px] text-muted-foreground"><span>Ticker / setup</span><span>Distance to level</span></div>
          {list.length ? <ul className="grid gap-1">
            {list.slice(0, limit).map((r, index) => {
              const s = r.s, key = `${s.ticker}|${s.tf}`, selected = key === selectedKey, long = s.dir === "Long";
              const read = entryRead(s, s.live);
              const range = Math.min(s.topTouches, s.floorTouches) < POTTER_CONFIG.minContactsPerSide;
              return <li key={key} data-testid="swing-row" data-stage={r.stage} data-tf={TF_NAME[s.tf]}>
                <button type="button" aria-pressed={selected} aria-label={`${s.ticker} ${TF_NAME[s.tf]}: ${words[r.stage]}. Show its chart`} onClick={() => onOpen(key)} className={`grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border border-l-2 px-3 py-2.5 text-left transition-colors sm:grid-cols-[140px_90px_minmax(0,1fr)_100px_100px] ${selected ? "border-edge bg-muted/50" : "border-transparent hover:bg-muted/30"} ${long ? "border-l-long" : "border-l-short"}`}>
                  <span className="flex min-w-0 items-center gap-2"><span className="w-4 text-[11px] tabular-nums text-muted-foreground">{index + 1}</span><strong className="text-[15px]">{s.ticker}</strong><span className="px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">{TF_NAME[s.tf]}</span></span>
                  <span className={`text-[12px] font-bold ${long ? "text-long" : "text-short"}`}>{long ? "▲ Calls" : "▼ Puts"}</span>
                  <span className="min-w-0 truncate text-[12px] text-muted-foreground">{read?.word ?? words[r.stage]}{range ? " · Range" : ""}</span>
                  <span className="text-right text-[12px] tabular-nums"><span className="text-muted-foreground sm:hidden">Trigger </span>{price(r.wall)}</span>
                  <span className="col-span-2 text-right text-[11px] tabular-nums text-muted-foreground sm:col-span-1">{Number.isFinite(r.awayPct) ? `${Math.abs(r.awayPct).toFixed(1)}% ${r.awayPct < 0 ? "through" : "away"}` : "—"}</span>
                </button>
              </li>;
            })}
          </ul> : <p className="px-2 py-5 text-[13px] text-muted-foreground">{busy ? "Scanning…" : "No setups match. Try All or Both."}</p>}
          {list.length > limit && <button type="button" onClick={() => setLimit(limit + 6)} className="border border-pill px-3 py-2 font-mono text-[11px] uppercase tracking-wide">Show 6 more</button>}
          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">Tap a setup to replace the chart above. Waiting setups are not entries.</p>
        </aside>
        <div data-testid="selected-swing-plan" className="order-first min-w-0">
          {picked ? <SignalCard key={selectedKey} s={picked.s} dark bg={bg} onBg={onBg} focused /> : <div className="grid min-h-72 content-center gap-2 rounded-lg border border-edge bg-card p-6 text-center shadow-box"><h2 className="text-lg font-bold">Wait for a qualifying setup</h2><p className="text-[13px] text-muted-foreground">A close through the wall confirms the entry. Nothing to chase here.</p></div>}
        </div>
      </div>
    </section>
  );
}

function BoardBrief({ status, label, hint, list, selected, onPick }: { status: Status; label: string; hint: string; list: Signal[]; selected: boolean; onPick: () => void }) {
  const lead = list[0];
  const long = list.filter((x) => x.dir === "Long").length;
  const distance = lead && status !== "TRIGGERED" ? entryDistancePct(lead) : null;
  const next = !lead ? hint : status === "TRIGGERED" ? `${lead.ticker} ${lead.setup}: ${(entryRead(lead, lead.live)?.word ?? "confirmed").toLowerCase()}, confirmed on the latest ${TF_NAME[lead.triggerTf]} close` : status === "READY" ? `${lead.ticker} ${lead.setup}: ${distance != null && distance < 0.05 ? "at trigger" : `${distance?.toFixed(1)}% from trigger`}, needs the ${TF_NAME[lead.triggerTf]} close` : `${lead.ticker} ${lead.setup}: arm at ${price(lead.trigger)}, wait for the ${TF_NAME[lead.triggerTf]} close`;
  return (
    <button type="button" aria-pressed={selected} onClick={onPick} title={next}
      className={`flex min-w-0 items-center gap-2 rounded-full border-[1.5px] px-3 py-1.5 text-left text-[13px] transition-colors ${selected ? "border-brand bg-brand text-on-brand" : "border-pill bg-background hover:border-brand"}`}>
      <span className="font-bold uppercase tracking-wide">{label}</span>
      <strong className="tabular-nums">{list.length}</strong>
      {lead && (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="opacity-40">·</span>
          <strong className="truncate">{lead.ticker}</strong>
          <span className={`shrink-0 rounded-full px-1.5 text-[11px] font-bold text-background ${TF_TONE[lead.tf] ?? "bg-foreground"}`}>{TF_NAME[lead.tf]}</span>
          <span className={`shrink-0 font-bold ${selected ? "" : lead.dir === "Long" ? "text-long" : "text-short"}`}>{lead.dir === "Long" ? "▲" : "▼"}</span>
        </span>
      )}
      <span className="ml-auto shrink-0 text-[12px] font-semibold tabular-nums"><span className={selected ? "" : "text-long"}>▲{long}</span> <span className={selected ? "" : "text-short"}>▼{list.length - long}</span></span>
      <span className="sr-only">{next}</span>
    </button>
  );
}

function EtfSetups({ open, refreshed, regime, dark, bg, onBg }: { open: boolean; refreshed: string; regime: Regime; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void }) {
  const [rows, setRows] = useState<EtfResult[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);
  const [lightsPaused, setLightsPaused] = useState(false);
  const ticks = useContext(TickContext);
  useEffect(() => {
    let active = true;
    setBusy(true);
    const run = async () => {
      const now = Date.now() / 1000;
      const next = await Promise.all(POTTER_ETFS.map(async (sym) => {
        try {
          const [h, half, five] = await Promise.all([loadHourly(sym), loadHalfHour(sym).catch(() => []), loadFiveMinute(sym).catch(() => [])]);
          return scanEtf(sym, withHalfHours(h, half), five, now, regime);
        } catch { return null; }
      }));
      if (!active) return;
      setRows(next.filter((r): r is EtfResult => r !== null));
      setFailed(POTTER_ETFS.filter((_, i) => !next[i]));
      setBusy(false);
    };
    void run();
    return () => { active = false; };
  }, [refreshed, regime]);
  const leaders = leadingEtfs(rows);
  const summaries = [...leaders, ...POTTER_ETFS.filter((ticker) => !rows.some((r) => r.summary.ticker === ticker)).map((ticker) => ({ ticker, lead: null, result: null }))];
  const signals = rows.flatMap((r) => r.signals);
  const anyReady = signals.some(etfAboutToActivate);
  return <section data-lights-paused={lightsPaused} id="etf-results" hidden={!open} aria-label="ETF Potter setups" className="grid min-w-0 gap-4">
    {failed.length > 0 && <p className="text-[12px] text-muted-foreground">Prices unavailable: {failed.join(", ")}</p>}
    <div aria-label="ETF timeframe grid" className="grid gap-3 sm:grid-cols-3">
      {summaries.map(({ticker, result}) => {
        const active = activeEtfSignals(result ?? undefined);
        // The box price is working in, from the shortest of these timeframes that has one (display only).
        const read = (["30m", "1H", "15m"] as const).map((tf) => result?.byTf.find((x) => x.tf === tf)).find((x) => x?.box && x.state === "BOX" && x.box.phase === "in");
        const box = read?.box ?? null, live = ticks.get(ticker)?.p ?? read?.live ?? NaN;
        const at = box ? Math.min(100, Math.max(0, ((live - box.floor) / box.height) * 100)) : 0;
        const move = result?.dayMove ?? null;
        return <article key={ticker} className="grid min-w-0 content-start gap-3 rounded-lg border-[1.5px] border-edge bg-card p-4 shadow-box">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[18px] font-bold leading-none tracking-tight">{ticker}</h3>
            {move != null && <span className={`text-[13px] font-semibold tabular-nums ${move >= 0 ? "text-long" : "text-short"}`}>{move >= 0 ? "+" : ""}{move.toFixed(2)}%</span>}
          </div>
          <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-1.5">
            {active.map((signal) => <span key={signal.tf} className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold ${signal.dir === "Long" ? "bg-long/10 text-long" : "bg-short/10 text-short"}`}>{signal.dir === "Long" ? "▲" : "▼"} {TF_NAME[signal.tf]} · {STATUS_WORD[signal.status]}{etfAboutToActivate(signal) && <ReadyLight />}</span>)}
            {!active.length && <span className="text-[12px] text-muted-foreground">{busy ? "Scanning…" : box ? "Inside its box · nothing to act on" : "No setup"}</span>}
          </div>
          {box && read && <div data-testid="etf-box" className="grid gap-1.5">
            <div className="relative h-1.5 rounded-full bg-foreground/10"><span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-foreground" style={{ left: `${at}%` }} /></div>
            <div className="flex justify-between gap-2 text-[11px] tabular-nums text-muted-foreground"><span>Puts {box.floor.toFixed(2)}</span><span>{TF_NAME[read.tf]} box</span><span>Calls {box.top.toFixed(2)}</span></div>
          </div>}
        </article>;
      })}
    </div>
    {anyReady && <button type="button" onClick={() => setLightsPaused(!lightsPaused)} className="justify-self-end text-[11px] text-muted-foreground underline-offset-2 hover:underline">{lightsPaused ? "Resume lights" : "Pause lights"}</button>}
    {open && <div role="region" aria-label="All ETF setup cards" className="grid items-start gap-4 md:grid-cols-2">
      {groupSameBox(entriesFirst(leaders.flatMap(({ result }) => rankSignals(result.signals)))).map((g) => <div key={`${g.lead.ticker}-${g.lead.tf}`} className="min-w-0"><SignalCard s={g.lead} also={g.also} dark={dark} bg={bg} onBg={onBg} colour readinessLight /></div>)}
      {!busy && !signals.length && <p className="text-[13px] text-muted-foreground">No qualifying ETF setups right now.</p>}
    </div>}
  </section>;
}

function ReadyLight() {
  return <span role="img" aria-label="Ready: waiting for the confirming close" className="etf-ready-light inline-block size-2 shrink-0 rounded-full bg-long" />;
}

const NO_ALSO: Signal[] = [];
function SignalCard({ s, also = NO_ALSO, dark, bg, onBg, colour = false, readinessLight = false, focused = false }: { s: Signal; also?: Signal[]; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void; colour?: boolean; readinessLight?: boolean; focused?: boolean }) {
  const long = s.dir === "Long";
  const tone = long ? "text-long" : "text-short";
  const statusClass = s.status === "TRIGGERED" ? (long ? "bg-long text-background" : "bg-short text-background") : s.status === "READY" ? "bg-ready text-background" : "bg-muted text-muted-foreground";
  const stats: [string, string][] = [
    [s.status === "TRIGGERED" ? "Entry" : "Trigger", price(s.trigger)],
    ["Exit level", price(s.stop)],
    ["Target 1", s.targets[0] ? price(s.targets[0].price) : "—"],
    ["Final", s.targets[1] ? price(s.targets[1].price) : "—"],
  ];
  const calls = (isLong: boolean) => (isLong ? "Calls" : "Puts");
  const flipLong = s.flip.dir === "Long";
  // "Last session" follows the candle that confirmed the entry, never the box's own (possibly day-old) candle.
  const historical = s.status === "TRIGGERED" && s.firedAt != null && etDayOf(s.firedAt) !== etDayOf(Date.now() / 1000);
  // Is a fired entry still an entry? Read from the newest price against its own entry, stop and Target 1 (display only).
  const now = livePrice(s.live, useContext(TickContext).get(s.ticker));
  const read = entryRead(s, now);
  if (focused) return (
    <article data-status={STATUS_WORD[s.status]} data-tf={TF_NAME[s.tf]} className="grid min-w-0 gap-4">
      <div data-testid="setup-heading" data-setup={s.setup} data-cb-side={cbSideOf(s) ?? "ON"} className="flex min-w-0 items-center gap-3 font-mono text-[11px]">
        <h3 className="text-sm font-bold tracking-widest">{s.ticker}</h3>
        <span data-testid="setup-timeframe" className="text-muted-foreground">{TF_NAME[s.tf]}</span>
        <span data-testid="setup-side" data-side={long ? "long" : "short"} className={tone}>{long ? "▲" : "▼"} {calls(long)}</span>
        <span data-testid="setup-status" className="ml-auto uppercase tracking-widest text-muted-foreground">{historical ? "Past entry" : STATUS_WORD[s.status]}</span>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-[1.3fr_0.8fr_1fr]">
        <div data-testid="setup-action" className="flex min-w-0 flex-col justify-between gap-4 border border-edge bg-card p-4 sm:p-5">
          <p className="terminal-label">The call · {s.setup}</p>
          <div>
            <p className={`font-mono text-2xl uppercase tracking-[0.12em] ${tone}`}>{historical ? "Past entry" : s.status === "TRIGGERED" ? read?.word ?? "Confirmed" : s.status === "READY" ? "Awaiting close" : "Watch"}</p>
            <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{historical ? "Last session’s confirmation, not a new entry." : s.status === "TRIGGERED" ? `${calls(long)} confirmed${s.firedAt != null ? ` at ${clockET(s.firedAt * 1000)} ET` : ""}` : `${calls(long)} only after a ${TF_NAME[s.triggerTf]} close ${long ? "above" : "below"} ${price(s.trigger)}`}</p>
            {read && <p data-testid="entry-room" className="mt-1 text-[11px] text-muted-foreground">{historical ? "Past confirmation" : read.state === "STOPPED" ? "Back through stop: no entry" : read.toT1Pct == null ? "No target ahead" : read.toT1Pct <= 0 ? "Target 1 reached" : `${read.toT1Pct.toFixed(1)}% left to Target 1`}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-3"><div><dt className="terminal-label">Price</dt><dd className="mt-1 text-2xl font-light tabular-nums">{price(now)}</dd></div><div><dt className="terminal-label">Trigger</dt><dd className="mt-1 text-2xl font-light tabular-nums">{price(s.trigger)}</dd></div></dl>
        </div>
        <div className="flex flex-col justify-between gap-4 border border-edge bg-card p-4 sm:p-5">
          <p className="terminal-label">Confirmation</p>
          <div className="py-2 text-center"><p className="text-4xl font-light tracking-tight">{TF_NAME[s.triggerTf]}</p><p className="mt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Candle close</p></div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">{s.status === "TRIGGERED" ? `Exit on a ${TF_NAME[s.triggerTf]} close ${long ? "below" : "above"} ${price(s.stop)}.` : "A wick is not confirmation."}<br />Fired lasts one hour only.</p>
        </div>
        <div className="flex flex-col justify-between gap-4 border border-edge bg-card p-4 sm:p-5">
          <p className="terminal-label">The plan</p>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-4">{stats.map(([label, value], i) => <div key={label}><dt className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">{label}</dt><dd className={`mt-1 text-xl font-light tabular-nums ${i === 1 ? "text-short" : i > 1 ? "text-long" : "text-foreground"}`}>{value}</dd></div>)}</dl>
          <p className="font-mono text-[10px] text-muted-foreground">{Math.min(s.topTouches, s.floorTouches) < POTTER_CONFIG.minContactsPerSide ? "Range · unproven walls" : "Confirmed box walls"}</p>
        </div>
      </div>
      <div className="grid min-w-0 gap-3 border border-edge bg-card p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2"><p className="terminal-label">{s.ticker} · {TF_NAME[s.tf]} price action</p><span className={`font-mono text-[10px] uppercase tracking-widest ${tone}`}>{calls(long)} · {s.setup}</span></div>
        {s.bars.length > 1 && <BoxChart s={s} dark={dark} bg={bg} onBg={onBg} />}
        <dl data-testid="setup-glance" aria-label="Trade plan at a glance" className="flex flex-wrap justify-between gap-x-5 gap-y-2 border-t border-divider pt-3 text-[11px]">
          <div><dt className="inline text-muted-foreground">At Target 1 </dt><dd className="inline">Trim 60% · stop to entry</dd></div>
          <div><dt className={`inline ${flipLong ? "text-long" : "text-short"}`}>Flip · {calls(flipLong)} </dt><dd className="inline">{TF_NAME[s.triggerTf]} close {flipLong ? "above" : "below"} {price(s.flip.trigger)}</dd></div>
        </dl>
      </div>
    </article>
  );
  return (
    <article data-status={STATUS_WORD[s.status]} data-tf={TF_NAME[s.tf]} className={`flex min-w-0 flex-col gap-3 rounded-lg border-[1.5px] border-edge bg-card shadow-box p-3 sm:p-4 border-l-[5px] ${long ? "border-l-long" : "border-l-short"} ${colour ? `border-t-[5px] ${TF_EDGE[s.tf] ?? ""}` : ""}`}>
      <div data-testid="setup-heading" data-setup={s.setup} data-cb-side={cbSideOf(s) ?? "ON"} className="grid min-w-0 grid-cols-[auto_auto_auto_minmax(0,1fr)_auto] items-center gap-1 pl-1 sm:gap-2">
        <h3 title={s.ticker} className="flex min-w-0 items-center gap-1 text-[17px] font-bold sm:gap-2 sm:text-xl"><TickerIcon symbol={s.ticker} /><span className="max-w-16 truncate sm:max-w-24">{s.ticker}</span></h3>
        <span data-testid="setup-status" className={`inline-flex h-7 w-14 items-center justify-center rounded-full text-[11px] font-extrabold uppercase leading-none sm:w-16 sm:text-[12px] ${statusClass}`}>{STATUS_WORD[s.status]}</span>
        <span data-testid="setup-side" data-side={long ? "long" : "short"} className={`inline-flex h-7 w-14 items-center justify-center gap-1 rounded-full text-[11px] font-extrabold uppercase leading-none text-background sm:w-16 sm:text-[12px] ${long ? "bg-long" : "bg-short"}`}><span aria-hidden>{long ? "▲" : "▼"}</span>{calls(long)}</span>
        <span title={s.setup} className={`min-w-0 truncate text-[12px] font-bold sm:text-[15px] ${tone}`}>{s.setup}</span>
        <span data-testid="setup-timeframe" title={`${TF_NAME[s.tf]}${s.triggerTf !== s.tf ? ` (${s.status === "TRIGGERED" ? `fired on ${TF_NAME[s.triggerTf]}` : `${TF_NAME[s.triggerTf]} close needed`})` : ""}`} className={`inline-flex h-7 w-14 items-center justify-center whitespace-nowrap rounded-full text-[11px] font-extrabold leading-none sm:w-16 sm:text-[12px] ${colour && TF_TONE[s.tf] ? `text-white ${TF_TONE[s.tf]}` : "bg-foreground text-background"}`}>{TF_NAME[s.tf]}{readinessLight && etfAboutToActivate(s) && <span className="ml-1"><ReadyLight /></span>}</span>
      </div>
      <div data-testid="setup-action" className="rounded-md bg-muted px-2.5 py-2">
        {Math.min(s.topTouches, s.floorTouches) < POTTER_CONFIG.minContactsPerSide && <p className="text-[12px] font-bold text-muted-foreground">{POTTER_CONFIG.swingTfs.includes(s.tf) ? "Range · unproven walls" : "Early box · unproven walls"}</p>}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {read && <span data-testid="entry-read" data-entry={read.state} className={`rounded-full px-2 py-0.5 text-[11.5px] font-extrabold uppercase tracking-wide ${ENTRY_TONE[read.state]}`}>{historical ? "Past entry" : read.word}</span>}
          <span className={`text-[15px] font-extrabold ${tone}`}>{historical ? "Last session · " : ""}{s.status === "TRIGGERED" ? `${calls(long)} confirmed${s.firedAt != null ? ` ${clockET(s.firedAt * 1000)} ET` : ""}` : s.status === "READY" ? `Wait for the ${TF_NAME[s.triggerTf]} close` : `Watch ${price(s.trigger)}`}</span>
        </p>
        {read && <p data-testid="entry-room" className="text-[12.5px] font-semibold tabular-nums">Now {price(now)} · {historical ? "past confirmation, not a new entry" : read.state === "STOPPED" ? `back through ${price(s.stop)}: no entry` : read.toT1Pct == null ? "no target ahead" : read.toT1Pct <= 0 ? "Target 1 reached" : `${read.toT1Pct.toFixed(1)}% left to Target 1${read.progress != null ? ` (${Math.round(read.progress * 100)}% done)` : ""}`}</p>}
        <p className="text-[12.5px] font-semibold text-muted-foreground">{s.status === "TRIGGERED" ? `Exit on a ${TF_NAME[s.triggerTf]} close ${long ? "below" : "above"} ${price(s.stop)}` : `${calls(long)} only after a ${TF_NAME[s.triggerTf]} close ${long ? "above" : "below"} ${price(s.trigger)}`}</p>
        {also.length > 0 && <p data-testid="setup-also" className="mt-1 flex flex-wrap items-center gap-1 text-[12px] font-semibold text-muted-foreground">Same box, one plan · also on {also.map((a) => <span key={a.tf} className={`rounded-full px-1.5 py-px text-[11px] font-bold ${TF_TONE[a.tf] ? `text-white ${TF_TONE[a.tf]}` : "bg-foreground text-background"}`}>{TF_NAME[a.tf]}</span>)}</p>}
      </div>
      <dl className="grid grid-cols-4 gap-x-2 gap-y-2">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11.5px] font-semibold text-muted-foreground">{label}</dt>
            <dd className={`text-[16px] font-bold tabular-nums ${tone}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {s.bars.length > 1 && <div className="mt-auto min-w-0"><BoxChart s={s} dark={dark} bg={bg} onBg={onBg} /></div>}
      <dl data-testid="setup-glance" aria-label="Trade plan at a glance" className="grid gap-2 border-t border-divider pt-2 text-[12px] sm:text-[13px]">
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-2">
          <dt className="font-semibold text-muted-foreground">At Target 1</dt>
          <dd className="font-semibold">Trim 60% · stop to entry</dd>
        </div>
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-2">
          <dt className={`font-bold ${flipLong ? "text-long" : "text-short"}`}>Flip · {calls(flipLong)}</dt>
          <dd className="font-semibold tabular-nums">{TF_NAME[s.triggerTf]} close {flipLong ? "above" : "below"} {price(s.flip.trigger)}</dd>
        </div>
      </dl>
    </article>
  );
}

const MemoSignalCard = memo(SignalCard);

/** The box, cost basis, trigger, stop and targets drawn over the candles. */
function BoxChart({ s, dark, bg: pickedBg, onBg }: { s: Signal; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void }) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(600);
  // The invert icon: every Potter chart upside down on black, candle colours swapped (the same switch as Combined).
  const [invert, flipInvert] = useChartInvert("potter.invert");
  const bg = invert ? INVERT_BG : pickedBg;
  const { toneCls, surface } = chartBackground(bg);
  const outlined = invert || outlinedCandles(dark, bg);
  const H = 340, padR = 48, padY = 24;
  const imp = s.box.impulse;
  const start = Math.max(0, Math.min((imp ? Math.min(imp.fromI, s.box.startI) : s.box.startI) - 4, s.bars.length - 40));
  // The forming candle and the newest price are drawn after the closed candles the setup was read from.
  const tick = useContext(TickContext).get(s.ticker);
  const bars = liveBars(s.bars, s.forming, tick).slice(start);
  const stopIsCb = Math.abs(s.stop - s.cb) <= 0.15 * s.box.atr;
  const lines = [
    { p: s.trigger, label: "Trigger", cls: "stroke-brand fill-brand" },
    { p: s.stop, label: stopIsCb ? "Stop = CB" : "Stop", cls: "stroke-short fill-short" },
    ...s.targets.slice(0, 2).map((t, i) => ({ p: t.price, label: i ? "Final" : "TP1", cls: "stroke-long fill-long" })),
  ];
  const candleLo = Math.min(s.floor, ...bars.map((b) => b.l));
  const candleHi = Math.max(s.top, ...bars.map((b) => b.h));
  const margin = (candleHi - candleLo) * 0.15;
  const visibleLines = lines.filter((l) => l.p >= candleLo - margin && l.p <= candleHi + margin);
  const all = [candleLo, candleHi, ...visibleLines.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const y = (p: number) => padY + invertY(invert, lo, hi, p) * (H - 2 * padY);
  const step = (W - padR) / bars.length;
  const x = (i: number) => (i + 0.5) * step;
  const boxX = Math.max(0, s.box.startI - start) * step;
  // The price scale, as on Combined's Potter chart: numbers, the newest price in a pill, and a coloured tag on each plan level.
  const tagName = (label: string) => (label === "Trigger" ? "Trig" : label === "Stop = CB" ? "Stop" : label === "Final" ? "Final" : label);
  const labels = visibleLines.map((l) => ({ label: tagName(l.label), at: y(l.p), cls: l.cls.replace(/stroke-\S+\s*/g, "") })).sort((a, b) => a.at - b.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 16) labels[i]!.at = labels[i - 1]!.at + 16;
  const lastBar = bars.at(-1);
  const tagY = lastBar ? Math.max(10, Math.min(H - 10, y(lastBar.c))) : -99;
  // Tags make room for the price pill: those above it move up, those below it move down.
  for (let i = labels.length - 1; i >= 0; i--) { const l = labels[i]!, next = labels[i + 1]; if (l.at <= tagY) l.at = Math.min(l.at, (next && next.at <= tagY ? next.at - 16 : tagY - 17)); }
  for (let i = 0; i < labels.length; i++) { const l = labels[i]!, prev = labels[i - 1]; if (l.at > tagY) l.at = Math.max(l.at, (prev && prev.at > tagY ? prev.at + 16 : tagY + 17)); }
  const priceTicks = computePriceTicks({ min: lo, max: hi, span: hi - lo }, Math.floor((H - 2 * padY) / 32))
    .filter((v) => y(v) > 8 && y(v) < H - 6 && Math.abs(y(v) - tagY) > 16 && labels.every((l) => Math.abs(y(v) - l.at) > 14));
  return (
    <div className="grid min-w-0 gap-1.5">
    <div ref={holder} className="min-w-0">
      <svg data-live-close={bars.at(-1)?.c} data-inverted={invert || undefined} width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ ...snap, ...surface, ...(invert ? INVERT_LINES : null) }} className={`block rounded-md bg-chart-surface ${toneCls}`} role="img" aria-label={`${s.ticker} ${TF_NAME[s.tf]} box with ${s.topTouches} bounces on the top and ${s.floorTouches} on the floor, cost basis, trigger, stop and targets${s.spaceEnd != null ? `; untouched empty space ${s.spaceSide} the box to ${price(s.spaceEnd)}` : ""}`}>
      {/* The untouched empty space beyond the wall: the destination, shaded from the wall to where the move began. */}
      {s.spaceEnd != null && (
        <rect x={0} width={W - padR} y={Math.round(Math.min(y(s.spaceEnd), y(s.spaceSide === "above" ? s.top : s.floor)))} height={Math.max(1, Math.round(Math.abs(y(s.spaceEnd) - y(s.spaceSide === "above" ? s.top : s.floor))))} className="fill-brand/10" />
      )}
      <rect x={Math.round(boxX) + 0.5} y={Math.round(Math.min(y(s.top), y(s.floor))) + 0.5} width={Math.round(W - padR - boxX) - 1} height={Math.max(1, Math.round(Math.abs(y(s.floor) - y(s.top))))} className="fill-foreground/5 stroke-foreground/60" strokeWidth={1} />
      <line x1={boxX} x2={W - padR} y1={Math.round(y(s.cb)) + 0.5} y2={Math.round(y(s.cb)) + 0.5} className="stroke-foreground" strokeWidth={1} strokeDasharray="5 4" shapeRendering="crispEdges" />
      {bars.map((b, i) => {
        const up = b.c >= b.o, half = Math.max(1, Math.round(step * 0.32));
        const bx = Math.round(x(i)) - half, by = Math.round(Math.min(y(b.o), y(b.c))), bw = half * 2 + 1;
        const bh = Math.max(outlined ? 3 : 1, Math.round(Math.abs(y(b.o) - y(b.c))));
        return (
          <g key={b.t} className={invert ? (up ? INVERT_CANDLE.up : INVERT_CANDLE.down) : up ? "stroke-long fill-long" : "stroke-short fill-short"} style={invert ? invertEdge(up) : undefined}>
            <line x1={Math.round(x(i)) + 0.5} x2={Math.round(x(i)) + 0.5} y1={Math.round(y(b.h))} y2={Math.round(y(b.l))} strokeWidth={1} shapeRendering="crispEdges" className={outlined ? "stroke-candle-edge" : undefined} />
            <rect x={bx} y={by} width={bw} height={bh} stroke="none" shapeRendering="crispEdges" className={outlined ? "fill-candle-edge" : undefined} data-edge={outlined || undefined} />
            {outlined && <rect x={bx + 1} y={by + 1} width={bw - 2} height={bh - 2} stroke="none" shapeRendering="crispEdges" />}
          </g>
        );
      })}
      {/* The impulse move that left the empty space the box formed after. */}
      {imp && imp.fromI >= start && (
        <g className="fill-brand">
          <rect x={Math.round(x(imp.fromI - start) - step / 2)} y={Math.round(Math.min(y(imp.from), y(imp.to)))} width={Math.max(2, Math.round((imp.toI - imp.fromI + 1) * step))} height={Math.max(1, Math.round(Math.abs(y(imp.from) - y(imp.to))))} className="fill-brand/15 stroke-brand" strokeWidth={1} strokeDasharray="3 3" />
        </g>
      )}
      {/* Each bounce that made the box, numbered per line. */}
      {(["H", "L"] as const).flatMap((kind) => s.box.contacts.filter((c) => c.kind === kind).map((c, n) => ({ ...c, n: n + 1 }))).filter((c) => c.i >= start).map((c) => (
        <g key={`${c.kind}${c.n}`} className="fill-brand stroke-background">
          <circle cx={x(c.i - start)} cy={y(c.price)} r={3.5} strokeWidth={1} />
          <text x={x(c.i - start)} y={y(c.price) + ((c.kind === "H") !== invert ? -7 : 13)} textAnchor="middle" stroke="none" className="text-[12px] font-bold">{c.n}</text>
        </g>
      ))}
      {visibleLines.map((l) => (
        <g key={l.label} className={l.cls}>
          <line x1={0} x2={W - padR} y1={Math.round(y(l.p)) + 0.5} y2={Math.round(y(l.p)) + 0.5} strokeWidth={1} strokeDasharray="2 3" shapeRendering="crispEdges" />
        </g>
      ))}
      {priceTicks.map((v) => <text key={v} data-price-tick x={W - 4} y={y(v) + 3} textAnchor="end" stroke="none" className="fill-muted-foreground text-[9px] font-medium tabular-nums">{price(v)}</text>)}
      {labels.map((l) => <g key={l.label} data-level-tag={l.label}><rect x={W - padR + 1} y={l.at - 8} width={padR - 2} height={16} rx={2} stroke="none" className={l.cls} /><text x={W - padR / 2} y={l.at + 3} textAnchor="middle" stroke="none" className="fill-white text-[9.5px] font-bold tabular-nums">{l.label}</text></g>)}
      {lastBar && <g data-price-pill><rect x={W - padR - 5} y={tagY - 9} width={padR + 3} height={18} rx={9} stroke="none" className="fill-foreground" /><text x={W - padR / 2 - 3.5} y={tagY + 4} textAnchor="middle" stroke="none" className="fill-background text-[10px] font-bold tabular-nums">{price(lastBar.c)}</text></g>}
      <rect data-frame x={0.5} y={0.5} width={W - 1} height={H - 1} rx={4} fill="none" strokeWidth={1} pointerEvents="none" className="stroke-chart-frame" />
    </svg>
    </div>
    <div className="flex items-center justify-end gap-1"><ChartBackgroundPicker value={bg} onChange={onBg} /><ChartInvertButton on={invert} onToggle={flipInvert} /></div>
    </div>
  );
}
