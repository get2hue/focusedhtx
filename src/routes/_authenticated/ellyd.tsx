import { IconHint } from "@/components/trio/IconHint";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, Children, useState, type ReactNode } from "react";
import { usePinch } from "@/hooks/use-pinch";
import { type ChartView, clampStretch, clampView, followView, isDefaultView, panView, stretchRange, zoomView, MIN_VIEW_BARS, maxViewSpan } from "@/lib/chart-view";
import { computePriceTicks } from "@/lib/chart-math";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Star } from "lucide-react";
import { IPAD_PORTRAIT_MAX, useBelow, useIpadMode } from "@/lib/ipad-mode";
import { BackToTop, BriefNotice, IpadToggle, PageSelect, ThemeBulb, usePageTheme, SideTag, useCrispBox, PageMenu } from "@/components/PageChrome";
import { BreakBars, LevelPill, type BreakLevels } from "@/components/BreakBars";
import { ChartBackgroundPicker } from "@/components/ChartBackgroundPicker";
import { ChartInvertButton } from "@/components/ChartInvertButton";
import { TickerIcon } from "@/components/TickerIcon";
import { INVERT_BG, INVERT_CANDLE, INVERT_LINES, invertEdge, invertY, useChartInvert } from "@/lib/chart-invert";
import { chartBackground, DEFAULT_CHART_BG, isChartBg, outlinedCandles, type ChartBgId } from "@/lib/chart-bg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { customMarketSymbol } from "@/lib/market-symbol";
import { onPriceHeal } from "@/lib/data-heartbeat";
import { etfWatchOrder, readinessOf, steadyOrder, WATCH_PAGE_SIZE, watchPage, type Readiness, type Slot } from "@/lib/elly/watch-page";
import { alignedDir, knownMoverHistory, liftAligned, loadMoverHistory, MOVER_HISTORY, lineRange, moverLineScale, moverLineValues, trendsOf, withLive, type Trend, type Trends } from "@/lib/elly/mover-timeframes";
import { filterMovers, type MoverStage, type MoverSort } from "@/lib/elly/mover-filters";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BEST_SORTS, intradayMomentum, sortBest, type BestSort } from "@/lib/elly/best-sort";
import { DEFAULT_SETTINGS, EARLY_SETTINGS, ELLY_CONFIG, type LevelSet, type Settings } from "@/lib/elly/config";
import { knownDayRanges, loadDaily, loadDayRanges, loadFiveMinute, loadGapFeeds } from "@/lib/elly/data";
import { foldTick, useLiveTicks, type Tick } from "@/lib/live-ticks";
import { gapOf, rankMovers, rankPicks, type DayRange, type Gap, type Mover, type Pick } from "@/lib/elly/gaps";
import { earlyRead, earlyScan, type EarlyRead } from "@/lib/elly/early";
import { boardPlan, screenRanks } from "@/lib/elly/board";
import { caughtOf, firstBreak, leadRank, reviewDay, type Caught } from "@/lib/elly/review";
import { byTrend, trendRead, type TrendRead } from "@/lib/elly/trend";
import { bestOf, boardOf, confirmRipe, entryRead, groupBest, readyRead, marketRead, rankLive, rankRipe, rankWatch, SETUP_TYPES, steadyBest, strengthOf, whyOf, type EntryRead, type Live, type ReadyRead, type Ripe, type SetupType, type Why } from "@/lib/elly/live";
import { tally, trackKey, VERDICTS, type Judged, type Seen, type Verdict } from "@/lib/elly/track";
import { useSetupTracking, type TrackDay } from "@/hooks/use-setup-tracking";
import { belongsToBoard, isNewDay, lanesOpen, lastOpen, lastStart } from "@/lib/elly/session";
import { Switch } from "@/components/ui/switch";
import { EARLY_CORE, MAG7_BOARD, SCAN_UNIVERSE, capOf } from "@/lib/elly/universe";
import { dataDate } from "@/lib/data-date";
import { analyze, clock, et, rankBoard, type Analysis, type Dir, type EBar, type State } from "@/lib/elly/engine";

const TITLE = "EllyD — LE Model live board";
const DESCRIPTION = "Every morning's trade list from the whole stock list, then live 10-minute entries: four levels, the break, the pullback and the plan.";

export const Route = createFileRoute("/_authenticated/ellyd")({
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
  component: EllyPage,
});

const WATCH_KEY = "ellyd.watch", SOUND_KEY = "focused.sound", SORT_KEY = "ellyd.boardSort", NEW_DAY_KEY = "ellyd.newDay", RESTART_KEY = "ellyd.restartAt", BG_KEY = "ellyd.chartBg", SHUT_KEY = "ellyd.watchShut";
/** The open the cached board belongs to; a later open starts it again. */
let lastEpoch = 0;
const SORTS = [["SIGNAL", "Best first"], ["MOVE", "Biggest move"], ["GAP", "Biggest gap"], ["AZ", "A–Z"]] as const;
type ListSort = (typeof SORTS)[number][0];
const SHOWS = [["ALL", "All"], ["NOW", "At the pullback"], ["LONG", "Calls"], ["SHORT", "Puts"], ["ALMOST", "Almost"]] as const;
type Show = (typeof SHOWS)[number][0];
const PINNED = ["SPY", "QQQ"];
const LIST_PER_PAGE = 15;
/** The dropdown at the top of the page: the curated list by side, or every setup. */
const VIEWS = [["ALL", "Both"], ["MAG7", "Mag 7 + AVGO"], ["ETF", "ETFs · bullish / bearish"], ["LONG", "Calls"], ["SHORT", "Puts"], ["EVERY", "All setups"]] as const;
/** The watchlist's one-tap view chips, in reading order (same values as `VIEWS`). */
const VIEW_CHIPS = [["ALL", "Both", ""], ["LONG", "▲ Calls", "text-long"], ["SHORT", "▼ Puts", "text-short"], ["ETF", "ETFs", ""], ["MAG7", "Mag 7", ""], ["EVERY", "All setups", ""]] as const;
const CAPS = [["ALL", "All sizes"], ["LARGE", "Large cap"], ["SMALL", "Small cap"]] as const;
/** How many cards sit in one row of "What to trade today" at this screen width (matches its grid classes). */
function useCardCols(): number {
  const [cols, setCols] = useState(3);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 768px)"), mid = window.matchMedia("(min-width: 640px)");
    const sync = () => setCols(wide.matches ? 3 : mid.matches ? 2 : 1);
    sync();
    wide.addEventListener("change", sync); mid.addEventListener("change", sync);
    return () => { wide.removeEventListener("change", sync); mid.removeEventListener("change", sync); };
  }, []);
  return cols;
}
/** The tickers in view refresh this often while the market is open; the whole list every FULL_EVERY of these. */
/** The open chart's own prices: pulled this often while the market trades (the feed is kept ten seconds upstream). */
const CHART_MS = 10_000;
/** In the ETFs view the three index funds lead their list, whatever their move. */
const FAST_MS = 15_000, FULL_EVERY = 4, FULL_EVERY_CLOSED = 20, FAST_MAX = 40;
const isMarketLive = () => { const n = et(Date.now() / 1000); return n.dow >= 1 && n.dow <= 5 && n.min >= ELLY_CONFIG.pmStart && n.min < ELLY_CONFIG.close; };
const MAX_EXTRA = 30;
/** Tickers opened from the watch list or the day's movers stay on the board for this visit only. */
const MAX_PEEK = 8;
const REFRESH_MS = 60_000;
const WORKERS = 6;
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
/** The sheet's core rules only; nothing on this page changes them. */
const CORE: Settings = DEFAULT_SETTINGS;
/** The same rules read a second time on the first broken level alone: the early lanes only, never the main signal. */
const EARLY: Settings = EARLY_SETTINGS;
/** Page arrows: round and orange, on every pager of this page. */
const ARROW = "grid size-8 shrink-0 place-items-center rounded-full bg-brand text-on-brand shadow-box disabled:opacity-35";
type Feed = { five: EBar[]; daily: EBar[]; at: number };
/** A feed is read once: the board is worked out again only for the tickers whose prices changed. */
const analysed = new WeakMap<Feed, Analysis>(), analysedEarly = new WeakMap<Feed, Analysis>();
// Trend reads per feed, so a refresh that keeps a feed keeps its reads.
const trendReads = new WeakMap<Feed, Map<string, TrendRead | null>>();
/** A finished day never changes, so each ticker is replayed once per day. */
const caughtCache = new Map<string, Caught[]>();
const LEVEL_WORD = { PMH: "premarket high", PML: "premarket low", PDH: "yesterday's high", PDL: "yesterday's low" } as const;
type Movers = { bull: Mover[]; bear: Mover[] };
/** Feeds and the morning scan are kept while the tab is open, so coming back to this page shows the board at once. */
let lastFeeds: Record<string, Feed> = {};
let lastGaps: Gap[] = [];
let lastPicks: Pick[] = [];
let lastMovers: Movers = { bull: [], bear: [] };
let lastLive: Live[] = [];
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}%`;

const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
const TRIGGER_WORD = { L: "L entry · level retest held", E: "E entry · 8 EMA tap", "3M": "3-minute open entry" } as const;

/** Before the bell: the side a ticker is set up for, from where the premarket price sits against yesterday's range. */
function preSide(a: Analysis): Dir | null {
  if (!a.premarket || a.price == null) return null;
  if (a.levels.PDH != null && a.price > a.levels.PDH) return "LONG";
  return a.levels.PDL != null && a.price < a.levels.PDL ? "SHORT" : null;
}

/** The few words on a board chip: what to do with this ticker right now. */
function chipWord(a: Analysis): string {
  const pre = preSide(a);
  if (pre) return `${pre === "LONG" ? "Calls" : "Puts"} setup`;
  const side = a.dir === "LONG" ? "calls" : "puts";
  if (a.state === "TRIGGERED") return `Buy ${side}`;
  if (a.state === "READY") return `Ready · ${side}`;
  if (a.state === "WATCH") return `${side} only`;
  return a.state === "DONE" ? "Done" : "No trade";
}

/** Today's newest entry on a ticker whose trade is over, and how it ended. */
const enteredAt = (a: Analysis) => a.state === "TRIGGERED" ? undefined : a.alerts.filter((x) => x.kind === "TRIGGER").at(-1);
const lastOutcome = (a: Analysis) => a.alerts.filter((x) => x.kind !== "STATE").at(-1)?.text ?? a.reason;

/** One line of the list: a ticker, what to do with it now and where. */
type Row = {
  symbol: string; name: string; dir: Dir | null; price: number | null; changePct: number | null; gapPct: number | null;
  /** 0 entry fired · 1 at the pullback · 2 tapping the 8 EMA · 3 passes, wait · 4 one gate short · 5 no setup. */
  rank: number; kind: "BUY" | "NOW" | "WAIT" | "ALMOST" | "NONE"; word: string; detail: string;
  /** SPY, QQQ or a ticker added by hand: always listed. */
  mine: boolean; base: number;
};
function rowOf(symbol: string, base: number, mine: boolean, a: Analysis | undefined, r: Ripe | undefined, l: Live | undefined, p: Pick | undefined, g: Gap | undefined, dayMove: number | undefined): Row | null {
  if (!a && !r && !l && !p) return null;
  const price = g?.price ?? a?.price ?? null;
  const head = { symbol, name: g?.name ?? "", price, changePct: g ? ((g.price - g.prev) / g.prev) * 100 : dayMove ?? null, gapPct: g?.gapPct ?? null, mine, base };
  if (a?.state === "TRIGGERED" && a.plan) {
    return { ...head, dir: a.plan.dir, rank: 0, kind: "BUY", word: `Buy ${a.plan.dir === "LONG" ? "calls" : "puts"}`, detail: `In at $${money(a.plan.entry)} · Stop $${money(a.plan.stop)} · Target 1 $${money(a.plan.t1)}` };
  }
  if (r) {
    const long = r.dir === "LONG", lv = r.live, was = a ? enteredAt(a) : undefined;
    if (was) head.name = `Entered ${clock(was.t)} ET earlier${head.name ? ` · ${head.name}` : ""}`;
    const guide = lv ? `${lv.stop != null ? ` · Stop ≈ $${money(lv.stop)}` : ""}${lv.target != null ? ` · Target 1 ≈ $${money(lv.target)}` : ""}` : "";
    const at = lv ? `${lv.setup === "L" ? `${lv.triggerName} retest` : "8 EMA tap"} $${money(lv.trigger)}` : "";
    if (r.status === "FRESH") return { ...head, dir: r.dir, rank: 1, kind: "NOW", word: "At the pullback", detail: `${at}${guide}` };
    if (r.status === "TAP") return { ...head, dir: r.dir, rank: 2, kind: "NOW", word: "Tapping 8 EMA", detail: `Wait for the ${long ? "higher low" : "rejection wick"} at the 8 EMA $${money(lv?.ema8)}` };
    if (r.status === "WAIT") return { ...head, dir: r.dir, rank: 3, kind: "WAIT", word: "Wait for pullback", detail: `Extended ${Math.abs(lv?.fromPct ?? 0).toFixed(1)}% — let it come back to ${at}` };
    return { ...head, dir: r.dir, rank: 3, kind: "WAIT", word: "Wait for the open", detail: r.pick ? `${Math.abs(r.pick.thruPct).toFixed(1)}% ${long ? "above" : "below"} yesterday's ${long ? "high" : "low"} $${money(r.pick.level)}` : "" };
  }
  if (a?.state === "READY" && a.dir) return { ...head, dir: a.dir, rank: 1, kind: "NOW", word: "Get ready", detail: a.reason };
  if (l) return { ...head, dir: l.dir, rank: 4, kind: "ALMOST", word: "One gate short", detail: `${l.miss} · ${l.dir === "LONG" ? "PDH" : "PDL"} $${money(l.pd)} · ${l.dir === "LONG" ? "PMH" : "PML"} $${money(l.pm)}` };
  if (p && p.tier === "WATCH") {
    const long = p.dir === "LONG";
    return { ...head, dir: p.dir, rank: 4, kind: "ALMOST", word: "Close to a break", detail: `${Math.abs(p.thruPct).toFixed(1)}% ${long ? "under" : "over"} yesterday's ${long ? "high" : "low"} $${money(p.level)}` };
  }
  if (!a) return null;
  const entered = enteredAt(a);
  if (entered) return { ...head, dir: entered.dir, rank: 5, kind: "NONE", word: `Entered ${clock(entered.t)}`, detail: lastOutcome(a) };
  return { ...head, dir: a.dir ?? preSide(a), rank: 5, kind: "NONE", word: chipWord(a), detail: a.reason };
}

type Check = { label: string; ok: boolean | null; note: string };
/** The gate as a checklist, read straight from the analysis: out of the middle, an outside day, and the 8 EMA agreeing. */
function gateChecks(a: Analysis, levelSet: LevelSet): Check[] {
  const { PMH, PML, PDH, PDL } = a.levels, p = a.price;
  const out: Check[] = [];
  if (levelSet !== "PD_ONLY") {
    if (PMH == null || PML == null || p == null) out.push({ label: "Out of the middle", ok: null, note: "No premarket levels yet" });
    else if (p > PMH) out.push({ label: "Out of the middle", ok: true, note: `Above PMH ${money(PMH)}` });
    else if (p < PML) out.push({ label: "Out of the middle", ok: true, note: `Below PML ${money(PML)}` });
    else out.push({ label: "Out of the middle", ok: false, note: `Between PML ${money(PML)} and PMH ${money(PMH)} — no trade` });
  }
  const side: Analysis["dir"] = a.dayType === "OUTSIDE_BULL" ? "LONG" : a.dayType === "OUTSIDE_BEAR" ? "SHORT" : a.dir;
  if (a.dayType == null) out.push({ label: "Outside day", ok: null, note: "Decided after the 09:30 open" });
  else if (a.dayType === "INSIDE") out.push({ label: "Outside day", ok: false, note: `Still inside PDL ${money(PDL)} – PDH ${money(PDH)} — chop` });
  else if (a.dayType === "OUTSIDE_BOTH") out.push({ label: "Outside day", ok: true, note: "Broke both PDH and PDL today" });
  else out.push({ label: "Outside day", ok: true, note: a.dayType === "OUTSIDE_BULL" ? `Broke PDH ${money(PDH)} — calls only` : `Broke PDL ${money(PDL)} — puts only` });
  if (!side || p == null || a.ema8 == null) out.push({ label: "8 EMA agrees", ok: null, note: `8 EMA ${money(a.ema8)} — needs a direction first` });
  else {
    const above = p > a.ema8, ok = (side === "LONG") === above;
    // Price sitting on the 8 EMA is the pullback the sheet waits for, not a failed gate.
    if (Math.abs(p - a.ema8) <= p * ELLY_CONFIG.readyPct) out.push({ label: "8 EMA agrees", ok: true, note: `Price is at the 8 EMA ${money(a.ema8)} — this is the pullback` });
    else out.push({ label: "8 EMA agrees", ok, note: `Price is ${above ? "above" : "below"} the 8 EMA ${money(a.ema8)}${ok ? "" : ` — no ${side === "LONG" ? "calls" : "puts"}`}` });
  }
  return out;
}

function beep(loud: boolean) {
  try {
    const ctx = new AudioContext();
    for (let i = 0; i < (loud ? 3 : 1); i++) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = loud ? 1040 : 820;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.28);
      osc.stop(ctx.currentTime + i * 0.28 + 0.18);
    }
    window.setTimeout(() => void ctx.close(), 1500);
  } catch { /* sound is optional */ }
}

async function pooled<T>(items: readonly T[], work: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => { while (next < items.length) await work(items[next++]!); };
  await Promise.all(Array.from({ length: Math.min(WORKERS, items.length) }, worker));
}

function EllyPage() {
  const ipad = useIpadMode().on;
  const [dark, toggleTheme] = usePageTheme();
  const [chartBg, setChartBg] = useState<ChartBgId>(DEFAULT_CHART_BG);
  const [epoch, setEpoch] = useState(() => lastOpen(Date.now() / 1000));
  // New Day: the time the page was cleared by hand; it stays empty until the next open.
  const [clearedAt, setClearedAt] = useState(0);
  // New Day pressed while the market trades: the lists restart from live prices and the switch stays on until the next
  // premarket start (or until it is switched off), so the press is visible.
  const [restartedAt, setRestartedAt] = useState(0);
  const restarted = restartedAt > 0 && lastStart(Date.now() / 1000, ELLY_CONFIG.pmStart) <= restartedAt;
  const [, setDayStart] = useState(() => lastStart(Date.now() / 1000, ELLY_CONFIG.pmStart));
  const boardActive = !isNewDay(clearedAt, Date.now() / 1000);
  const shown = useRef(boardActive), epochRef = useRef(epoch);
  shown.current = boardActive; epochRef.current = epoch;
  const [extras, setExtras] = useState<string[]>([]);
  // One sound switch for every page (the key is shared with Focused); it starts off.
  const [sound, setSound] = useState(false);
  const [ready, setReady] = useState(false);
  const [feeds, setFeeds] = useState<Record<string, Feed>>(() => lastFeeds);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [updatedAt, setUpdatedAt] = useState("");
  const [picked, setPicked] = useState("");
  const [draft, setDraft] = useState("");
  const [chartDraft, setChartDraft] = useState("");
  const [chartError, setChartError] = useState("");
  const [tradeFolded, setTradeFolded] = useState(false);
  // The switch on "What to trade today": the entries the rules fired on the newest finished session, replayed.
  const [review, setReview] = useState(false);
  // Leaders first: orders the live lanes by who broke earliest and moved the most; Previous day always uses it.
  const [leaders, setLeaders] = useState(false);
  // Results view: list only the entries with this tracking verdict (called live, missed…).
  const [trackPick, setTrackPick] = useState<Verdict | null>(null);
  const [watchShow, setWatchShow] = useState<"ALL" | Readiness>("ALL");
  // Calls, Puts and Saved each page on their own.
  const [watchAt, setWatchAt] = useState<Record<string, number>>({});
  // Tapping Calls or Puts folds that list so the other one moves up; tapping it again brings it back.
  const [watchFolded, setWatchFolded] = useState<"LONG" | "SHORT" | null>(null);
  // The whole watchlist folds to a strip so the chart takes the width.
  const [watchShut, setWatchShut] = useState(false);
  const [note, setNote] = useState("");
  const [canNotify, setCanNotify] = useState(false);
  const [gaps, setGaps] = useState<Gap[]>(() => lastGaps);
  const [picks, setPicks] = useState<Pick[]>(() => lastPicks);
  const [movers, setMovers] = useState<Movers>(() => lastMovers);
  const [live, setLive] = useState<Live[]>(() => lastLive);
  const [peek, setPeek] = useState<string[]>([]);
  const [scanFailed, setScanFailed] = useState(false);
  const inFlight = useRef(new Set<string>());
  const pending = useRef(0);
  const [checking, setChecking] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  // The board: the two index funds, this morning's picks, then anything added by hand.
  const trade = useMemo(() => picks.filter((p) => p.tier === "TRADE"), [picks]);
  const watch = useMemo(() => picks.filter((p) => p.tier === "WATCH"), [picks]);
  // Ripe now: every stock that passes the sheet's gates, premarket gappers first; they lead the board so entries are called for them.
  const scanAt = useMemo(() => gaps.reduce((m, g) => Math.max(m, g.at), 0), [gaps]);
  const sessionOpen = boardActive && lanesOpen(Date.now() / 1000, scanAt);
  const ripe = useMemo(() => rankRipe(picks, live, ELLY_CONFIG.gapMinPct, sessionOpen), [picks, live, sessionOpen]);
  // The market read: SPY and QQQ against their own premarket range, once the session is open.
  const market = useMemo(() => {
    const idx = PINNED.flatMap((sym) => {
      const f = feeds[sym];
      if (!boardActive || !f || !f.five.some((b) => belongsToBoard(b.t, Date.now() / 1000))) return [];
      const a = analysed.get(f) ?? analyze({ symbol: sym, fiveMin: f.five, daily: f.daily, settings: CORE });
      analysed.set(f, a);
      return a.premarket ? [] : [a];
    });
    return idx.length === PINNED.length ? marketRead(idx.map((a) => ({ symbol: a.symbol, price: a.price, pmh: a.levels.PMH, pml: a.levels.PML, pdh: a.levels.PDH, pdl: a.levels.PDL }))) : null;
  }, [feeds, boardActive, epoch]);
  const tone = market?.tone ?? null;
  // Every stock the scan would list, strongest first: they lead the board so the chart's rules can confirm each one.
  const candidates = useMemo(() => bestOf(ripe, tone, Infinity), [ripe, tone]);
  // The board's places go to the stocks closest to an entry (`boardPlan`): the lanes' own tickers stay, then the picks of a
  // pre-check that runs the rules on every stock's scan closes, then everything past its levels by its distance from the pullback.
  const inLanes = useRef<string[]>([]);
  const pickKey = useMemo(() => {
    const rest = [...new Set([...candidates.map((r) => r.symbol), ...ripe.map((r) => r.symbol), ...boardOf(trade, live, ELLY_CONFIG.boardCount)])];
    if (!sessionOpen) return boardPlan({ sticky: [], ranks: new Map(), live: [], early: [], rest, directions: new Map(ripe.map((r) => [r.symbol, r.dir])) }).join(",");
    const now = Date.now() / 1000, exact = knownDayRanges(gaps.map((g) => g.symbol), et(scanAt).day);
    const early = gaps.flatMap((g) => { const e = earlyScan(g, now, exact[g.symbol]); return e ? [e] : []; });
    return boardPlan({ sticky: inLanes.current, ranks: screenRanks(gaps, exact, now), live, early, rest }).join(",");
  }, [candidates, ripe, trade, live, gaps, sessionOpen, scanAt]);
  const [sort, setSort] = useState<ListSort>("SIGNAL");
  const [show, setShow] = useState<Show>("ALL");
  const [listPage, setListPage] = useState(0);
  const [bestPage, setBestPage] = useState(0);
  const [bestSide, setBestSide] = useState<"ALL" | Dir>("ALL");
  // The top dropdown: the curated list (both sides, calls or puts) or the whole "All setups" list moved up here.
  const [bestView, setBestView] = useState<(typeof VIEWS)[number][0]>("ALL");
  const [bestSort, setBestSort] = useState<BestSort>("STRENGTH");
  const [bestCap, setBestCap] = useState<(typeof CAPS)[number][0]>("ALL");
  const [moversFolded, setMoversFolded] = useState(false);
  const [moversSide, setMoversSide] = useState<"ALL" | "LONG" | "SHORT">("ALL");
  const [moversStage, setMoversStage] = useState<MoverStage>("BREAKS");
  const [moversSort, setMoversSort] = useState<MoverSort>("MOVE");
  const [moversCap, setMoversCap] = useState<"ALL" | "SMALL" | "LARGE">("ALL");
  // What the break bars read: the scan row and the exchange's daily range of every ticker (display only).
  const gapBy = useMemo(() => new Map(gaps.map((g) => [g.symbol, g])), [gaps]);
  const dayRanges: Record<string, DayRange | undefined> = knownDayRanges(gaps.map((g) => g.symbol), et(scanAt).day);
  const moversRows = filterMovers(gaps, [...movers.bull, ...movers.bear], knownDayRanges(gaps.map((g) => g.symbol), et(scanAt).day), moversStage, moversSide, moversCap, moversSort);
  const [watchOrder, setWatchOrder] = useState<{ scope: string; slots: Slot<Ripe>[] }>({ scope: "", slots: [] });
  const [shortlist, setShortlist] = useState<{ scope: string; keys: string[] }>({ scope: "", keys: [] });
  const [bestGroup, setBestGroup] = useState<"ALL" | SetupType>("ALL");
  const cardCols = useCardCols();
  const [pulledAt, setPulledAt] = useState(0);
  const [marketLive, setMarketLive] = useState(isMarketLive);
  const found = useRef(new Map(lastGaps.map((g) => [g.symbol, g])));
  const settled = useRef(lastGaps.length > 0), scanning = useRef(false);
  const onScreen = useRef<string[]>([]), pickedRef = useRef(""), mag7Ref = useRef(false);
  mag7Ref.current = bestView === "MAG7";
  const detailRef = useRef<HTMLDivElement>(null);
  const watchlist = useMemo(() => boardActive ? [...new Set([...PINNED, ...EARLY_CORE, ...(pickKey ? pickKey.split(",") : []), ...extras, ...peek, ...(picked ? [picked] : []), ...(bestView === "MAG7" ? MAG7_BOARD : [])])] : [], [pickKey, extras, peek, picked, boardActive, bestView]);

  useEffect(() => {
    const sync = () => { const now = Date.now() / 1000; setEpoch(lastOpen(now)); setDayStart(lastStart(now, ELLY_CONFIG.pmStart)); };
    const timer = window.setInterval(sync, 1000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", sync); document.removeEventListener("visibilitychange", sync); };
  }, []);

  // Each 09:30 ET open starts a fresh board; after the close the day's tickers stay until then.
  useEffect(() => {
    const same = lastEpoch === 0 || lastEpoch === epoch;
    lastEpoch = epoch;
    if (!same) wipe();
  }, [epoch]);
  const wipe = () => {
    lastFeeds = {}; lastGaps = []; lastPicks = []; lastLive = []; lastMovers = { bull: [], bear: [] };
    found.current.clear(); settled.current = false; seen.current = null;
    setFeeds({}); setGaps([]); setPicks([]); setLive([]); setMovers(lastMovers);
    setPicked(""); setPeek([]); setListPage(0); setBestPage(0); setPulledAt(0); setUpdatedAt(""); setFailed([]);
  };

  useEffect(() => {
    try {
      const w: unknown = JSON.parse(window.localStorage.getItem(WATCH_KEY) ?? "null");
      if (Array.isArray(w)) setExtras([...new Set(w.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !PINNED.includes(s)))].slice(0, MAX_EXTRA));
      setSound(window.localStorage.getItem(SOUND_KEY) === "on");
      setClearedAt(Number(window.localStorage.getItem(NEW_DAY_KEY)) || 0);
      setRestartedAt(Number(window.localStorage.getItem(RESTART_KEY)) || 0);
      const saved = window.localStorage.getItem(SORT_KEY);
      if (SORTS.some(([k]) => k === saved)) setSort(saved as ListSort);
      const bg = window.localStorage.getItem(BG_KEY);
      if (isChartBg(bg)) setChartBg(bg);
      setWatchShut(window.localStorage.getItem(SHUT_KEY) === "1");
      setCanNotify(typeof Notification !== "undefined" && Notification.permission === "granted");
    } catch { /* keep the defaults */ }
    setReady(true);
  }, []);
  const store = (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* storage is optional */ } };
  const saveExtras = (list: string[]) => { setExtras(list); store(WATCH_KEY, JSON.stringify(list)); };
  const changeChartBg = (bg: ChartBgId) => { setChartBg(bg); store(BG_KEY, bg); };

  const lastTicks = useRef(new Map<string, Tick>());
  // Each ticker shows the moment its prices arrive; a ticker already being loaded is not asked for twice.
  const refresh = useCallback(async (list: string[], asTheyCome: boolean) => {
    const requestEpoch = epochRef.current;
    if (!shown.current) return;
    const todo = list.filter((s) => !inFlight.current.has(s));
    if (!todo.length) return;
    for (const s of todo) inFlight.current.add(s);
    pending.current++;
    setBusy(true);
    const stamp = () => setUpdatedAt(new Date().toLocaleTimeString("en-US", { hour12: false, timeZone: "America/New_York" }));
    const put = (add: Record<string, Feed>) => {
      if (epochRef.current !== requestEpoch) return;
      // A full pull can carry an older last price than the tick already drawn: the newer real tick stays on the forming candle.
      for (const [sym, f] of Object.entries(add)) {
        const tick = lastTicks.current.get(sym), last = f.five.at(-1);
        if (tick && last && last.t % 300 !== 0) { const five = foldTick(f.five, tick, 300, 0); if (five !== f.five) add[sym] = { ...f, five: five as EBar[] }; }
      }
      lastFeeds = { ...lastFeeds, ...add }; setFeeds(lastFeeds); stamp();
    };
    const got: Record<string, Feed> = {}, bad: string[] = [];
    await pooled(todo, async (sym) => {
      try {
        const [five, daily] = await Promise.all([loadFiveMinute(sym), loadDaily(sym)]);
        const feed = { five, daily, at: Date.now() };
        if (asTheyCome) put({ [sym]: feed }); else got[sym] = feed;
      } catch { bad.push(sym); }
      inFlight.current.delete(sym);
    });
    if (!asTheyCome && Object.keys(got).length) put(got);
    setFailed((old) => [...old.filter((s) => !todo.includes(s)), ...bad]);
    if (--pending.current === 0) setBusy(false);
  }, []);

  // Self-heal: a feed the heartbeat repaired is read again at once.
  useEffect(() => onPriceHeal((d) => { if (watchlist.includes(d.symbol)) void refresh([d.symbol], false); }), [watchlist, refresh]);
  // Opening the page or adding a ticker loads only what is missing or old; the timer refreshes the whole board.
  useEffect(() => {
    if (!ready) return;
    void refresh(watchlist.filter((s) => { const f = lastFeeds[s]; return !f || Date.now() - f.at > REFRESH_MS / 2; }), true);
    // While the market is open the board keeps refreshing in a background tab too, so an entry still chimes.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible" || isMarketLive()) void refresh(watchlist, false); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [ready, watchlist, refresh]);

  // The scan: the whole list every minute while the market is open (every five when it is closed), and
  // the tickers in view every few seconds in between. Each pull folds the new prices into the same map,
  // so the lists are always worked out from the newest price of every stock.
  // Stocks that look like setups get yesterday's exact high and low from the exchange's daily bar first.
  const publish = useCallback((all: boolean) => {
    const now = Date.now() / 1000;
    const list = [...found.current.values()].filter((g) => belongsToBoard(g.at, now));
    const today = et(list.reduce((m, g) => Math.max(m, g.at), 0)).day;
    const rough = rankPicks(list), roughMovers = rankMovers(list, now), roughLive = rankLive(list, now);
    const check = [...new Set([
      ...rough,
      ...roughMovers.bull.slice(0, ELLY_CONFIG.moverVerify),
      ...roughMovers.bear.slice(0, ELLY_CONFIG.moverVerify),
      ...roughLive,
    ].map((p) => p.symbol))];
    const exact: Record<string, DayRange | undefined> = knownDayRanges(check, today);
    const waiting = check.length - Object.keys(exact).length;
    // Only stocks checked against the exchange's daily bar are listed; `all` lets the feed's own range stand in for any the exchange did not answer.
    const byCheck = check.flatMap((sym) => { const g = found.current.get(sym); return g ? [g] : []; });
    const checked = all || waiting === 0 ? byCheck : byCheck.filter((g) => exact[g.symbol]);
    const day = rankMovers(checked, now, exact);
    lastGaps = list;
    lastPicks = rankPicks(checked, exact);
    lastMovers = { bull: day.bull.slice(0, ELLY_CONFIG.moverVerify), bear: day.bear.slice(0, ELLY_CONFIG.moverVerify) };
    lastLive = rankLive(checked, now, exact);
    setGaps(lastGaps);
    setPicks(lastPicks);
    setMovers(lastMovers);
    setLive(lastLive);
    setPulledAt(Date.now());
    return { check, today, waiting };
  }, []);
  const pull = useCallback(async (symbols: readonly string[]) => {
    if (!shown.current) return;
    for (const f of await loadGapFeeds(symbols)) { const g = gapOf(f); if (g && belongsToBoard(g.at, Date.now() / 1000)) found.current.set(g.symbol, g); }
  }, []);
  const fullScan = useCallback(async () => {
    if (scanning.current || !shown.current) return;
    scanning.current = true;
    try {
      await pull(SCAN_UNIVERSE);
      const r = publish(false);
      if (r.waiting > 0) {
        setChecking(true);
        await loadDayRanges(r.check, r.today);
        publish(true);
      }
      settled.current = true;
      setScanFailed(false);
    } catch { setScanFailed(true); }
    setChecking(false);
    scanning.current = false;
  }, [pull, publish]);
  useEffect(() => {
    if (!ready) return;
    void fullScan();
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks++;
      const open = isMarketLive();
      if (document.visibilityState !== "visible" && !open) return;
      setMarketLive(open);
      if (ticks % (open ? FULL_EVERY : FULL_EVERY_CLOSED) === 0) { void fullScan(); return; }
      if (!open || scanning.current) return;
      if (mag7Ref.current) void refresh(MAG7_BOARD, false);
      if (onScreen.current.length) void pull(onScreen.current.slice(0, FAST_MAX)).then(() => { if (!scanning.current) publish(settled.current); }).catch(() => { /* the next pull tries again */ });
    }, FAST_MS);
    return () => window.clearInterval(timer);
  }, [ready, epoch, boardActive, fullScan, pull, publish, refresh]);
  // The open chart is live: its candles and price are pulled on their own short timer, scan running or not.
  useEffect(() => {
    if (!ready) return;
    const timer = window.setInterval(() => { if (isMarketLive() && pickedRef.current && !mag7Ref.current) void refresh([pickedRef.current], false); }, CHART_MS);
    return () => window.clearInterval(timer);
  }, [ready, refresh]);
  // Between pulls the open chart's forming candle follows the newest price every few seconds.
  useLiveTicks(bestView === "MAG7" ? MAG7_BOARD : picked ? [picked] : [], (ticks) => {
    const add: Record<string, Feed> = {};
    for (const [sym, tick] of ticks) {
      lastTicks.current.set(sym, tick);
      const f = lastFeeds[sym];
      if (!f) continue;
      const five = foldTick(f.five, tick, 300, f.at);
      if (five !== f.five) add[sym] = { ...f, five: five as EBar[] };
    }
    if (!Object.keys(add).length) return;
    lastFeeds = { ...lastFeeds, ...add };
    setFeeds(lastFeeds);
  });
  /** Opens a ticker's chart; one that is not on the board joins it for this visit only. */
  const openChart = (sym: string) => {
    if (!watchlist.includes(sym)) setPeek((list) => [...list.filter((x) => x !== sym), sym].slice(-MAX_PEEK));
    setPicked(sym);
    detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // A filter or sort is an explicit choice: open its leading match instead of leaving an unrelated chart selected.
  const chooseMovers = (next: { side?: typeof moversSide; stage?: MoverStage; sort?: MoverSort; cap?: typeof moversCap }) => {
    const side = next.side ?? moversSide, stage = next.stage ?? moversStage, sortBy = next.sort ?? moversSort, cap = next.cap ?? moversCap;
    if (next.side) setMoversSide(next.side);
    if (next.stage) setMoversStage(next.stage);
    if (next.sort) setMoversSort(next.sort);
    if (next.cap) setMoversCap(next.cap);
    const matches = filterMovers(gaps, [...movers.bull, ...movers.bear], knownDayRanges(gaps.map((g) => g.symbol), et(scanAt).day), stage, side, cap, sortBy);
    const first = orderMovers(matches)[0];
    if (first) openChart(first.symbol);
  };

  const rows = useMemo(() => rankBoard(watchlist.flatMap((sym) => {
    const f = feeds[sym];
    if (!f || !f.five.some((b) => belongsToBoard(b.t, Date.now() / 1000))) return [];
    const a = analysed.get(f) ?? analyze({ symbol: sym, fiveMin: f.five, daily: f.daily, settings: CORE });
    analysed.set(f, a);
    return [a];
  })), [feeds, watchlist, epoch]);
  const bySymbol = useMemo(() => new Map(rows.map((r) => [r.symbol, r])), [rows]);
  // After the close the lanes have nothing left to offer, so the card shows how the day's setups ended (until New Day or the next premarket).
  const reviewDayNow = reviewDay(feeds["SPY"]?.five ?? [], Date.now() / 1000);
  const dayDone = !marketLive && sessionOpen && reviewDayNow != null && reviewDayNow === et(scanAt).day;
  const showReview = review || dayDone;
  const reviewOf = useMemo(() => {
    if (!showReview) return null;
    const day = reviewDay(feeds["SPY"]?.five ?? [], Date.now() / 1000);
    if (!day) return { day: "", list: [] as Caught[] };
    const list = watchlist.flatMap((sym) => {
      const f = feeds[sym], key = `${sym}:${day}`;
      if (!f) return [];
      const hit = caughtCache.get(key) ?? caughtOf(sym, f.five, f.daily, day);
      caughtCache.set(key, hit);
      return hit;
    });
    return { day, list: leadRank(list, (c) => c.brokeAt, (c) => c.dayPct) };
  }, [showReview, feeds, watchlist]);
  /** The early pass of a board ticker (worked out once per feed), for its chart panel. */
  const earlyOf = (a: Analysis): Analysis | undefined => {
    const f = feeds[a.symbol];
    if (!f) return undefined;
    const ea = analysedEarly.get(f) ?? analyze({ symbol: a.symbol, fiveMin: f.five, daily: f.daily, settings: EARLY });
    analysedEarly.set(f, ea);
    return ea;
  };
  // Each chip's move today (from yesterday's close in the daily bars) and its premarket gap from the scan.
  const dayPct = useMemo(() => {
    const out = new Map<string, number>();
    for (const r of rows) {
      const daily = feeds[r.symbol]?.daily ?? [], today = r.updated == null ? "" : et(r.updated).day;
      let prev: number | undefined;
      for (let i = daily.length - 1; i >= 0; i--) { const b = daily[i]; if (b && et(b.t).day < today) { prev = b.c; break; } }
      if (prev && r.price != null) out.set(r.symbol, ((r.price - prev) / prev) * 100);
    }
    return out;
  }, [rows, feeds]);
  const triggers = useMemo(() => rows.flatMap((r) => r.alerts.filter((a) => a.kind === "TRIGGER")).sort((a, b) => b.t - a.t), [rows]);
  // A picked ticker whose prices are still on their way shows as loading, never as another ticker's chart.
  const pickedLoading = picked !== "" && !bySymbol.has(picked) && watchlist.includes(picked) && !failed.includes(picked) && !feeds[picked];
  const selected = picked ? bySymbol.get(picked) : rows[0];
  const momentum = useMemo(() => new Map(gaps.map((g) => [g.symbol, intradayMomentum(g)])), [gaps]);
  // Only what the chart confirms is listed: each candidate is re-read through the chart's own rules,
  // then ranked again. The single best of them feeds the live banner.
  const { topList, dropped, unchecked } = useMemo(() => {
    const ok: Ripe[] = []; let no = 0, wait = 0;
    const onBoard = new Set(watchlist);
    for (const r of candidates) {
      if (r.status !== "PRE" && !onBoard.has(r.symbol)) continue;
      const c = confirmRipe(r, bySymbol.get(r.symbol));
      if (c === "PENDING") wait++; else if (c) ok.push(c); else no++;
    }
    return { topList: bestOf(ok, tone, Infinity), dropped: no, unchecked: wait };
  }, [candidates, bySymbol, tone, watchlist]);
  // The watchlist is wider than the shortlist: every ripe stock the chart confirms, not only those strong enough for "What to trade today".
  const { watchAll, watchAwaiting } = useMemo(() => {
    const ok: Ripe[] = [], waiting = new Set<string>(), onBoard = new Set(watchlist);
    for (const r of ripe) {
      if (r.status !== "PRE" && !onBoard.has(r.symbol)) continue;
      const c = confirmRipe(r, bySymbol.get(r.symbol));
      if (c === "PENDING") waiting.add(`${r.symbol}:${r.dir}`); else if (c) ok.push(c);
    }
    return { watchAll: rankWatch(ok, tone), watchAwaiting: waiting };
  }, [ripe, watchlist, bySymbol, tone]);
  // Every fund of the list by its move on the day, biggest gain first: where the money is going.
  const etfRows = useMemo(() => gaps.filter((g) => capOf(g.symbol) === "FUND" && g.prev > 0)
    .map((g) => ({ symbol: g.symbol, name: g.name, price: g.price, dayPct: ((g.price - g.prev) / g.prev) * 100 }))
    .sort((a, b) => b.dayPct - a.dayPct), [gaps]);
  // The chart's open trades, read against the clock and the price: still enterable, or too late to chase.
  const openTrades = useMemo(() => {
    const out = new Map<string, EntryRead>();
    for (const a of rows) { const e = entryRead(a); if (e && (bestSide === "ALL" || e.dir === bestSide) && (bestCap === "ALL" || capOf(a.symbol) === bestCap)) out.set(a.symbol, e); }
    return out;
  }, [rows, bestSide, bestCap]);
  // The early read of every board ticker: the same engine on the first broken level alone, beside the core analysis.
  const earlyReads = useMemo(() => {
    const out = new Map<string, EarlyRead>();
    if (!sessionOpen) return out;
    for (const a of rows) {
      const f = feeds[a.symbol];
      if (!f || openTrades.has(a.symbol) || (bestCap !== "ALL" && capOf(a.symbol) !== bestCap)) continue;
      const ea = analysedEarly.get(f) ?? analyze({ symbol: a.symbol, fiveMin: f.five, daily: f.daily, settings: EARLY });
      analysedEarly.set(f, ea);
      const r = earlyRead(a, ea);
      if (r && (bestSide === "ALL" || r.dir === bestSide)) out.set(a.symbol, r);
    }
    return out;
  }, [rows, feeds, openTrades, bestSide, bestCap, sessionOpen]);
  // The three lanes follow the trade, not the gate: Enter now = an entry the rules fired that can still be taken (both levels
  // through, or an early one on the first level, marked Early); Get ready = at its pullback with no entry yet; Trend starting =
  // trend formed but away from its pullback, then the heads-ups. "Moved" keeps the core entries that are past taking.
  type Entered = [symbol: string, e: EntryRead, early: boolean];
  const entered = useMemo(() => [...openTrades].map(([symbol, e]): Entered => [symbol, e, false])
    .sort((a, b) => b[1].at - a[1].at || a[0].localeCompare(b[0])), [openTrades]);
  const enterNow = useMemo(() => [...entered.filter(([, e]) => !e.late), ...[...earlyReads].flatMap(([symbol, r]): Entered[] => (r.stage === "ENTER" && r.entry ? [[symbol, r.entry, true]] : []))]
    .sort((a, b) => b[1].at - a[1].at || a[0].localeCompare(b[0])), [entered, earlyReads]);
  const tooLate = useMemo(() => entered.filter(([, e]) => e.late), [entered]);
  // Trend starting: everything with one level broken (early entry, then at its pullback, then away from it, nearest first),
  // then the heads-ups still in the middle (nearest their break first). None of it is past yesterday's level yet.
  const starting = useMemo(() => { const order = ["ENTER", "READY", "TREND", "TURN"]; return [...earlyReads].filter(([, r]) => r.stage === "TREND" || r.stage === "TURN")
    .sort((a, b) => order.indexOf(a[1].stage) - order.indexOf(b[1].stage) || a[1].awayPct - b[1].awayPct || a[0].localeCompare(b[0])); }, [earlyReads]);
  // From the last-entry time the rules give no new setup, so Get ready and Trend starting are empty by rule, and say so.
  const lastEntry = ELLY_CONFIG.call.lastEntryMin, lastEntryText = `${Math.floor(lastEntry / 60)}:${String(lastEntry % 60).padStart(2, "0")} ET`;
  const entriesShut = sessionOpen && rows.some((a) => a.updated != null && et(a.updated).min >= lastEntry);
  // The banner never names a setup whose entry has already run.
  const topPick = topList.find((r) => !rows.some((a) => a.symbol === r.symbol && a.state === "TRIGGERED") && strengthOf(r, tone).score >= (r.status === "PRE" ? ELLY_CONFIG.best.minScorePre : ELLY_CONFIG.best.minScore)) ?? null;
  const shortlistScope = `${epoch}:${clearedAt}:${boardActive}:${sessionOpen}:${bestSide}:${bestCap}:${bestSort === "GAPPED"}`;
  // The watchlist keeps its order through refreshes: only a new setup, or one whose readiness changed, is placed by the sort.
  const watchScope = `${shortlistScope}:${bestSort}`;
  const watchSlots = useMemo(() => {
    const sorted = sortBest(watchAll.filter((r) => (bestSide === "ALL" || r.dir === bestSide) && (bestCap === "ALL" || capOf(r.symbol) === bestCap) && (bestSort !== "GAPPED" || r.gapper)), bestSort, momentum)
      .map((row): Slot<Ripe> => ({ key: `${row.symbol}:${row.dir}`, sig: row.status === "WAIT" || row.status === "PRE" ? row.status : "READY", row }));
    return steadyOrder(watchOrder.scope === watchScope ? watchOrder.slots : [], sorted, watchAwaiting);
  }, [watchAll, bestSide, bestCap, bestSort, momentum, watchOrder, watchScope, watchAwaiting]);
  useEffect(() => {
    const id = (slots: Slot<Ripe>[]) => slots.map((x) => `${x.key}:${x.sig}`).join(",");
    if (watchOrder.scope !== watchScope || id(watchSlots) !== id(watchOrder.slots)) setWatchOrder({ scope: watchScope, slots: watchSlots });
  }, [watchSlots, watchOrder, watchScope]);
  const ripeWatchlist = useMemo(() => watchSlots.map((x) => x.row), [watchSlots]);
  // The open chart never changes by itself: once the watchlist has a ticker with prices, the top one becomes the
  // picked one, and a picked ticker stays on the board (see `watchlist`) after it leaves the ripe list.
  // From then on only the user's tap moves the selection.
  const firstShown = ripeWatchlist.find((r) => bySymbol.has(r.symbol))?.symbol ?? "";
  useEffect(() => { if (!picked && firstShown) setPicked(firstShown); }, [picked, firstShown]);
  const bestMatches = useMemo(() => {
    // Open trades sit in the Enter now / Too late lanes, so the shortlist's slots go to setups that have not fired yet.
    const ranked = bestOf(topList.filter((r) => !openTrades.has(r.symbol) && (bestSide === "ALL" || r.dir === bestSide) && (bestCap === "ALL" || capOf(r.symbol) === bestCap) && (bestSort !== "GAPPED" || r.gapper)), tone, Infinity);
    return steadyBest(shortlist.scope === shortlistScope ? shortlist.keys : [], ranked);
  }, [topList, openTrades, bestSide, bestCap, bestSort, tone, shortlist, shortlistScope]);
  useEffect(() => {
    const keys = bestMatches.map((r) => `${r.symbol}:${r.dir}`);
    if (shortlist.scope !== shortlistScope || keys.join(",") !== shortlist.keys.join(",")) setShortlist({ scope: shortlistScope, keys });
  }, [bestMatches, shortlist, shortlistScope]);
  // The groups always lead with their strongest ticker, whatever order the cards below are sorted in.
  const bestGroups = useMemo(() => groupBest(sortBest(bestMatches, bestSort === "GAPPED" ? "GAPPED" : "STRENGTH", momentum)), [bestMatches, bestSort, momentum]);
  const callouts = useMemo(() => sortBest(bestMatches, bestSort === "GAPPED" ? "GAPPED" : "STRENGTH", momentum), [bestMatches, bestSort, momentum]);
  const prePicks = callouts.filter((r) => r.status === "PRE"), waiting = callouts.filter((r) => r.status === "WAIT");
  // Get ready comes from the chart's 10-minute candles alone: READY by the engine and still beyond both levels on the newest price. Shortlist order first, then nearest to the pullback.
  const getReady = useMemo(() => {
    const rank = new Map(callouts.map((r, i) => [r.symbol, i]));
    const core = rows.flatMap((a): [string, ReadyRead, boolean][] => { const r = readyRead(a); return r && (bestSide === "ALL" || r.dir === bestSide) && (bestCap === "ALL" || capOf(a.symbol) === bestCap) ? [[a.symbol, r, false]] : []; });
    // The early pass at its first pullback (one level broken) is a pullback to get ready for too, marked Early.
    const early = [...earlyReads].flatMap(([symbol, r]): [string, ReadyRead, boolean][] => (r.stage === "READY" ? [[symbol, { dir: r.dir, watch: r.watch.name === "8 EMA" ? "EMA" : "LEVEL", name: r.watch.name, at: r.watch.at, t1: r.t1, awayPct: r.awayPct }, true]] : []));
    return [...core, ...early]
      .sort((a, b) => (rank.get(a[0]) ?? 999) - (rank.get(b[0]) ?? 999) || a[1].awayPct - b[1].awayPct || a[0].localeCompare(b[0]));
  }, [rows, callouts, earlyReads, bestSide, bestCap]);
  // Leaders first, live: when the rules first gave the ticker its side, and its move that way since the open.
  const leadOf = (symbol: string, dir: Dir) => {
    const a = bySymbol.get(symbol), open = a?.candles[0]?.o;
    return { at: a ? firstBreak(earlyOf(a) ?? a, dir) : null, move: a?.price != null && open ? ((dir === "LONG" ? 1 : -1) * (a.price - open) / open) * 100 : 0 };
  };
  // The trend read of a lane row (`trend.ts`): how much of yesterday, the gap and the morning backs it. Order and label only.
  const trendOf = (symbol: string, dir: Dir, at?: number): TrendRead | null => {
    const f = feeds[symbol];
    if (!f) return null;
    let known = trendReads.get(f);
    if (!known) trendReads.set(f, known = new Map());
    const key = `${dir}:${at ?? ""}`;
    if (!known.has(key)) known.set(key, trendRead(f.five, f.daily, dir, at));
    return known.get(key) ?? null;
  };
  const lead = <T extends [string, { dir: Dir; at?: number }, ...unknown[]]>(list: T[]): T[] => {
    // Best-backed first; an entry is read as of its own candle, a setup as of the newest price.
    if (!leaders) return byTrend(list, (x) => trendOf(x[0], x[1].dir, typeof x[1].at === "number" && x[1].at > 1e9 ? x[1].at : undefined));
    const info = new Map(list.map((x) => [x, leadOf(x[0], x[1].dir)]));
    return leadRank(list, (x) => info.get(x)?.at ?? null, (x) => info.get(x)?.move ?? 0);
  };
  const enterShown = lead(enterNow), readyShown = lead(getReady), startShown = lead(starting);
  // After the close the same three lanes hold the day's record, leaders first: full-setup entries, tickers that ended at their
  // pullback with no entry, and early (one level) entries.
  const dayLanes = useMemo(() => {
    if (!showReview || !reviewOf) return null;
    const keep = (symbol: string, dir: Dir) => (bestSide === "ALL" || dir === bestSide) && (bestCap === "ALL" || capOf(symbol) === bestCap);
    const list = reviewOf.list.filter((c) => keep(c.symbol, c.dir));
    // A past day keeps no end-of-day chart state, so its Get ready lane is not known.
    const ready = !dayDone ? [] : rows.flatMap((a): [string, ReadyRead][] => { const r = readyRead(a, true); return r && keep(a.symbol, r.dir) ? [[a.symbol, r]] : []; });
    const info = new Map(ready.map((x) => [x, leadOf(x[0], x[1].dir)]));
    return { day: reviewOf.day, today: reviewOf.day !== "" && reviewOf.day === et(scanAt).day, list, full: list.filter((c) => !c.early), early: list.filter((c) => c.early), ready: leadRank(ready, (x) => info.get(x)?.at ?? null, (x) => info.get(x)?.move ?? 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showReview, dayDone, reviewOf, rows, bestSide, bestCap, scanAt]);
  // Tracking: what the lanes list right now is recorded (first time per lane), and a finished day's entries are judged against it.
  const laneSeen = useMemo((): Seen[] => [
    ...enterNow.map(([symbol, e, early]): Seen => ({ symbol, dir: e.dir, lane: early ? "START_ENTER" : "ENTER", entryAt: e.at })),
    ...tooLate.map(([symbol, e]): Seen => ({ symbol, dir: e.dir, lane: "LATE" })),
    ...getReady.map(([symbol, g, early]): Seen => ({ symbol, dir: g.dir, lane: early ? "START" : "READY" })),
    ...starting.map(([symbol, r]): Seen => ({ symbol, dir: r.dir, lane: "START" })),
  ], [enterNow, tooLate, getReady, starting]);
  const nowET = et(Date.now() / 1000);
  const tracking = useSetupTracking({ today: nowET.day, live: marketLive && sessionOpen && !review && nowET.min >= ELLY_CONFIG.open && et(scanAt).day === nowET.day, seen: laneSeen,
    review: reviewOf && reviewOf.day ? reviewOf : null });
  const ripeBySymbol = useMemo(() => new Map(watchAll.map((r) => [r.symbol, r])), [watchAll]);
  const groupOn = bestGroups.some((g) => g.type === bestGroup) ? bestGroup : "ALL";
  const best = useMemo(() => { const rows = sortBest(bestMatches, bestSort, momentum); return groupOn === "ALL" ? rows : rows.filter((r) => whyOf(r, tone).type === groupOn); }, [bestMatches, bestSort, momentum, groupOn, tone]);
  const bestPerPage = ELLY_CONFIG.best.rows * cardCols;
  const bestPages = Math.max(1, Math.ceil(best.length / bestPerPage)), bestAt = Math.min(bestPage, bestPages - 1);
  const visibleBest = best.slice(bestAt * bestPerPage, (bestAt + 1) * bestPerPage);
  // One list: every stock that passes the gates, SPY and QQQ, hand-added tickers and any open entry.
  const table = useMemo(() => {
    const ripeBy = new Map(ripe.map((r) => [r.symbol, r])), liveBy = new Map(live.map((l) => [l.symbol, l]));
    const pickBy = new Map(picks.map((p) => [p.symbol, p]));
    const mine = new Set([...PINNED, ...extras, ...peek]);
    const almost = sessionOpen ? live.filter((l) => l.tier === "WATCH").map((l) => l.symbol) : watch.map((p) => p.symbol);
    const open = rows.filter((a) => a.state === "TRIGGERED" || a.state === "READY").map((a) => a.symbol);
    const out = new Map<string, Row>();
    // Every board ticker the rules give a side to (calls only, puts only) or already entered today is listed too.
    const sided = rows.filter((a) => a.state === "WATCH" || enteredAt(a)).map((a) => a.symbol);
    [...new Set([...ripe.map((r) => r.symbol), ...open, ...mine, ...almost, ...sided])].forEach((sym, base) => {
      const row = rowOf(sym, base, mine.has(sym), bySymbol.get(sym), ripeBy.get(sym), liveBy.get(sym), pickBy.get(sym), gapBy.get(sym), dayPct.get(sym));
      if (row) out.set(sym, row);
    });
    return out;
  }, [ripe, live, picks, gapBy, watch, rows, bySymbol, dayPct, extras, peek, sessionOpen]);
  const query = draft.trim().toUpperCase();
  const listed = useMemo(() => {
    const size = (n: number | null) => Math.abs(n ?? 0);
    return [...table.values()]
      .filter((r) => (query ? r.symbol.includes(query)
        : show === "NOW" ? r.rank <= 2
        : show === "ALMOST" ? r.rank === 4
        : (r.rank !== 4 || r.mine) && (show === "ALL" || r.dir === show)))
      .sort((a, b) => (sort === "MOVE" ? size(b.changePct) - size(a.changePct) : sort === "GAP" ? size(b.gapPct) - size(a.gapPct) : sort === "AZ" ? a.symbol.localeCompare(b.symbol) : a.rank - b.rank) || a.base - b.base);
  }, [table, query, show, sort]);
  const listPages = Math.max(1, Math.ceil(listed.length / LIST_PER_PAGE)), listAt = Math.min(listPage, listPages - 1);
  const nowCount = useMemo(() => [...table.values()].filter((r) => r.rank <= 2).length, [table]);
  const dated = useMemo(() => dataDate(gaps.map((g) => g.at), pulledAt), [gaps, pulledAt]);
  const lastSession = scanAt > 0 && et(scanAt).day !== et(Date.now() / 1000).day;
  const buildingBoard = boardActive && marketLive && gaps.length === 0 && !scanFailed;
  // The tickers in view are the ones refreshed every few seconds.
  const everyView = bestView === "EVERY";
  inLanes.current = [...new Set([...enterNow.map(([symbol]) => symbol), ...getReady.map(([symbol]) => symbol), ...starting.filter(([, r]) => r.stage === "ENTER" || r.stage === "READY").map(([symbol]) => symbol)])];
  onScreen.current = boardPlan({
    sticky: [...PINNED, ...(topPick ? [topPick.symbol] : [])], ranks: new Map(), live: [], early: [], count: FAST_MAX,
    rest: [...enterNow.map(([symbol]) => symbol), ...getReady.map(([symbol]) => symbol), ...starting.map(([symbol]) => symbol), ...best.map((r) => r.symbol), ...(everyView ? listed : []).map((r) => r.symbol)],
    directions: new Map([...table.values()].flatMap((r): [string, Dir][] => r.dir ? [[r.symbol, r.dir]] : [])),
  });
  pickedRef.current = selected?.symbol ?? "";
  // The newest entry is announced while it is fresh (its 5-minute bar plus the freshness window).
  const nowSec = Date.now() / 1000;
  // Only while that trade is still open: an entry that has since stopped out is not announced.
  const fresh = triggers.find((a) => nowSec - a.t <= ELLY_CONFIG.freshSec + 300 && bySymbol.get(a.symbol)?.state === "TRIGGERED" && bySymbol.get(a.symbol)?.alerts.filter((x) => x.kind === "TRIGGER").at(-1) === a);

  useEffect(() => {
    if (!rows.length) return;
    const first = seen.current == null;
    const known = seen.current ?? new Set<string>();
    seen.current = known;
    for (const a of triggers) {
      const key = `${a.symbol}-${a.t}`;
      if (known.has(key)) continue;
      known.add(key);
      if (Date.now() / 1000 - a.t > ELLY_CONFIG.freshSec + 300) continue;
      if (sound && !first) beep(Boolean(a.plan?.aPlus));
      if (canNotify) { try { new Notification(a.text, { body: a.plan ? `Stop ${money(a.plan.stop)} · Target 1 ${money(a.plan.t1)}` : "" }); } catch { /* notifications are optional */ } }
    }
  }, [triggers, rows.length, sound, canNotify]);

  // The live banner chimes when a different stock becomes the best setup sitting at its pullback.
  const callKey = marketLive && topPick && (topPick.status === "FRESH" || topPick.status === "TAP") ? `${topPick.symbol}-${topPick.dir}` : "";
  const lastCall = useRef<string | null>(null);
  useEffect(() => {
    const first = lastCall.current == null;
    if (lastCall.current === callKey) return;
    lastCall.current = callKey;
    if (callKey && !first && sound) beep(false);
  }, [callKey, sound]);

  const viewCustomChart = () => {
    const result = customMarketSymbol.safeParse(chartDraft.trim().toUpperCase());
    if (!result.success) { setChartError("Enter a valid ticker, like AAPL or BRK-B."); return; }
    if (!extras.includes(result.data) && extras.length >= MAX_EXTRA) { setChartError("Your watchlist is full — remove a ticker first."); return; }
    saveExtras([...new Set([...extras, result.data])]);
    setChartError("");
    setChartDraft("");
    openChart(result.data);
    void refresh([result.data], true);
  };
  /** The star on a mover: saves it to the watchlist, or takes it off again. */
  const toggleSaved = (symbol: string) => {
    if (extras.includes(symbol)) { saveExtras(extras.filter((x) => x !== symbol)); return; }
    if (extras.length >= MAX_EXTRA) { setNote("Your watchlist is full — remove a ticker first."); return; }
    saveExtras([...extras, symbol]);
    setNote(`${symbol} added to your watchlist`);
  };
  const askNotify = async () => {
    if (typeof Notification === "undefined") { setNote("This browser has no notifications"); return; }
    setCanNotify((await Notification.requestPermission()) === "granted");
  };
  const pill = (on: boolean) => `rounded-full border shadow-box px-3 py-1 text-[13px] font-semibold ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`;
  const top = "rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold shadow-box";
  const box = "rounded-lg border-[1.5px] border-edge bg-card shadow-box";

  // The ticker search sits in the watchlist header; with the watchlist folded it moves to the chart card.
  const searchBox = <form className="shrink-0" onSubmit={(e) => { e.preventDefault(); viewCustomChart(); }}>
                  <Input value={chartDraft} onChange={(e) => { setChartDraft(e.target.value); setChartError(""); }} maxLength={15} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="+ Ticker" aria-label="Add watchlist ticker" aria-invalid={Boolean(chartError)} className="h-7 w-[5.5rem] rounded-full border-pill bg-background px-3 text-xs shadow-none" />
                </form>;
  const cardSearch = watchShut ? <span className="ml-auto grid justify-items-end gap-1">{searchBox}{chartError && <span role="alert" className="text-xs text-short">{chartError}</span>}</span> : null;
  return (
    <div className={`min-h-dvh bg-background text-foreground ${ipad ? "ipad-workspace" : ""}`}>
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="ellyd" />
        <p className="order-last min-w-0 basis-full text-[12px] text-muted-foreground sm:text-[12.5px] lg:order-none lg:flex-1 lg:basis-0" role="status">
          {!boardActive ? "New Day · cleared until 04:00 ET premarket" : restarted ? `New Day · restarted ${clock(restartedAt)} ET${updatedAt ? ` · updated ${updatedAt} ET` : ""}` : updatedAt ? `Updated ${updatedAt} ET · every 15s when open` : "Loading prices…"}
          {boardActive && dated && <span data-testid="data-date" className="font-semibold text-foreground"> · Prices {dated.label} · {dated.onDay === dated.total ? `all ${dated.total} tickers` : `${dated.onDay} of ${dated.total} tickers`}</span>}
        </p>
              <PageMenu>
          <label className={`flex cursor-pointer items-center gap-2 ${top}`}>
            New Day
            <Switch checked={!boardActive || restarted} aria-label="New Day" onCheckedChange={(on) => {
              // With the market closed the page empties until the next premarket; while it is trading, New Day starts the lists again from live prices.
              if (on && isMarketLive()) { const at = Math.floor(Date.now() / 1000); wipe(); setRestartedAt(at); store(RESTART_KEY, String(at)); setNote("New Day — lists restarted from live prices"); void fullScan(); return; }
              if (!on && restarted) { setRestartedAt(0); store(RESTART_KEY, "0"); return; }
              const at = on ? Math.floor(Date.now() / 1000) : 0; setClearedAt(at); store(NEW_DAY_KEY, String(at));
            }} />
          </label>
          <button type="button" aria-pressed={sound} onClick={() => { setSound(!sound); store(SOUND_KEY, sound ? "off" : "on"); }} className={top}>Sound {sound ? "on" : "off"}</button>
          {!canNotify && <button type="button" onClick={() => void askNotify()} className={`hidden sm:block ${top}`}>Notify me</button>}
          <IpadToggle />
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" onClick={() => { void refresh(watchlist, false); void fullScan(); }} disabled={busy} className={`disabled:opacity-50 sm:px-4 ${top}`}>Refresh</button>
        </PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1360px] gap-4 px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
        {!boardActive ? <p role="status" className="py-8 text-center text-muted-foreground">New Day — page cleared. The new day's stocks arrive when premarket starts at 04:00 ET; switch New Day off to bring the last session back.</p> : <>
        <div className="ipad-live-call grid min-h-[52px] [&>*]:content-center"><LiveCall fresh={fresh?.plan && topList.some((r) => r.symbol === fresh.symbol && strengthOf(r, tone).score >= ELLY_CONFIG.best.minScore) ? fresh : null} top={marketLive && topPick && (topPick.status === "FRESH" || topPick.status === "TAP") ? topPick : null} row={topPick ? table.get(topPick.symbol) ?? null : null} market={market} live={marketLive} onOpen={openChart} box={box} /></div>

        <section aria-label="What to trade today" className={`grid gap-3 p-3 sm:p-4 ${box}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="min-w-0 text-xl font-extrabold leading-8">What to trade today</h2>
            {tradeFolded && <div role="group" aria-label="Best tickers summary" className="order-3 flex w-full flex-wrap items-center gap-1.5 md:order-none md:w-auto md:flex-1">{enterNow.map(([symbol, e]) => <Button key={symbol} variant="ghost" size="sm" onClick={() => openChart(symbol)} title={`${symbol} · ${e.dir === "LONG" ? "Calls" : "Puts"} · Enter now`} className={`h-7 rounded-md px-2 text-xs font-bold text-background ${e.dir === "LONG" ? "bg-long hover:bg-long" : "bg-short hover:bg-short"}`}><span aria-hidden>{e.dir === "LONG" ? "▲" : "▼"}</span>{symbol}</Button>)}{best.map((r) => <Button key={r.symbol} variant="ghost" size="sm" onClick={() => openChart(r.symbol)} title={`${r.symbol} · ${r.dir === "LONG" ? "Calls" : "Puts"} · ${r.status === "WAIT" ? "Wait for pullback" : "At the pullback"}`} className={`h-7 rounded-md px-2 text-xs font-bold ${r.dir === "LONG" ? "bg-long/10 text-long" : "bg-short/10 text-short"}`}><span aria-hidden>{r.dir === "LONG" ? "▲" : "▼"}</span>{r.symbol}</Button>)}{!best.length && !enterNow.length && <span className="text-xs text-muted-foreground">No confirmed top setup yet</span>}</div>}
              {!tradeFolded && !showReview && <span role="note" aria-label="Bubble legend" data-testid="gate-legend" className="order-3 flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-8 text-muted-foreground md:order-none md:w-auto md:flex-1 md:flex-nowrap md:justify-end md:whitespace-nowrap" title="One bubble per gate, in this order. Filled = passed, hollow = not yet.">
                {(sessionOpen ? [["Yesterday", "Outside yesterday's range"], ["Premarket", "Out of the premarket range"], ["8 EMA", "8 EMA agrees"], ["Moving", "Still moving its way"]] : [["Yesterday", "Premarket beyond yesterday's range"], ["Gap", "Gapped or holding its side"]]).map(([label, full], i) => (
                  <span key={label} title={full} className="inline-flex items-center gap-1"><span aria-hidden className="grid size-3.5 place-items-center rounded-full bg-muted-foreground text-[9px] font-bold leading-none text-background">{i + 1}</span>{label}</span>
                ))}
                <span className="inline-flex items-center gap-1"><span aria-hidden className="size-2.5 rounded-full bg-muted-foreground" />pass<span aria-hidden className="ml-1 size-2.5 rounded-full border border-muted-foreground" />no</span>
              </span>}
            {!showReview && <Button type="button" variant="outline" size="sm" aria-pressed={leaders} onClick={() => setLeaders(!leaders)} title="Order the lanes by who broke first and moved the most" className={`ml-auto h-8 shrink-0 rounded-full px-3 text-[12.5px] font-semibold ${leaders ? "border-brand bg-brand text-on-brand hover:bg-brand hover:text-on-brand" : "border-pill"}`}>Leaders first</Button>}
            {dayDone ? <span data-testid="day-done" className="ml-auto flex h-8 shrink-0 items-center rounded-full border border-pill px-3 text-[12.5px] font-semibold">Session closed · today’s results</span> : <label className={`${review ? "ml-auto " : ""}flex h-8 shrink-0 items-center gap-2 whitespace-nowrap text-[12.5px] font-semibold`} title="Show the entries the rules fired on the last finished day">
              <Switch checked={review} onCheckedChange={(on) => { setReview(on); if (on) setTradeFolded(false); }} aria-label="Previous day setups" />Previous day
            </label>}
            <Button type="button" variant="ghost" size="icon" aria-label={tradeFolded ? "Expand What to trade today" : "Fold What to trade today"} title={tradeFolded ? "Expand What to trade today" : "Fold What to trade today"} aria-expanded={!tradeFolded} aria-controls="trade-today-details" onClick={() => setTradeFolded(!tradeFolded)} className="size-8 shrink-0">{tradeFolded ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex basis-full flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-muted-foreground">
              <LiveClock at={pulledAt} live={marketLive} />
              <span>
              {gaps.length === 0 ? (scanFailed ? "The scan did not load — trying again shortly" : buildingBoard ? `Building today's board — checking all ${SCAN_UNIVERSE.length} stocks…` : `Scanning all ${SCAN_UNIVERSE.length}…`)
                : `· ${lastSession ? `${et(scanAt).day} · ` : ""}${sessionOpen ? showReview ? (dayDone ? "today\u2019s results" : "previous day") : `${enterNow.length} enter · ${getReady.length} ready · ${starting.length} starting` : `${best.length} premarket picks`}${unchecked ? ` · ${unchecked} checking` : ""}`}
              </span>
            </div>
          </div>
          <div id="trade-today-details" hidden={tradeFolded} className="grid content-start gap-3">
          {dayLanes && (() => {
            const WORD = { T1: "Target 1 hit", STOP: "Stopped", OPEN: "Open at close" } as const;
            const verdictOf = (c: Caught) => tracking.verdicts?.get(trackKey(c.symbol, c.dir));
            const only = (list: Caught[]) => trackPick && tracking.verdicts ? list.filter((c) => verdictOf(c)?.verdict === trackPick) : list;
            const row = (c: Caught) => <LaneRow key={`${c.symbol}:${c.dir}`} symbol={c.symbol} long={c.dir === "LONG"} on={picked === c.symbol} stage={c.early ? "TREND" : "ENTER"} early={c.early} result={c.result} off={!dayLanes.today} onOpen={() => openChart(c.symbol)}
              right={`broke ${clock(c.brokeAt)} · in ${clock(c.at)}`}
              line={`In $${money(c.entry)} · Stop $${money(c.stop)} · T1 $${money(c.t1)}`}
              sub={`${verdictOf(c) ? `${trackWord(verdictOf(c)!)} · ` : ""}${WORD[c.result]} · best ${pct(c.bestPct)} · day ${pct(c.dir === "LONG" ? c.dayPct : -c.dayPct)}`} />;
            const n = (r: Caught["result"]) => dayLanes.list.filter((c) => c.result === r).length;
            return (<>
              <p role="status" data-testid="day-count" className="text-[13px] text-muted-foreground">
                {!dayLanes.day ? "No finished day in the prices yet." : <><span className="font-bold text-foreground">{dayLanes.day}</span> · {dayLanes.list.length} entries, leaders first · {n("T1")} hit Target 1 · {n("STOP")} stopped · {n("OPEN")} open{dayLanes.today ? "" : " · charts show today"}</>}
              </p>
              {dayLanes.day && <TrackBar rows={dayLanes.list.flatMap((c) => { const j = verdictOf(c); return j ? [{ ...j, result: c.result }] : []; })} state={!tracking.loaded ? "loading" : tracking.verdicts ? "ok" : "none"} pick={trackPick} onPick={setTrackPick} history={tracking.history} />}
              <div role="group" aria-label="Finished day's setups by lane" data-testid="day-lanes" className="grid grid-cols-1 items-start gap-2 md:grid-cols-3">
                <TradeLane title="Enter now" hint="Past both levels · entered that day · leaders first" empty="No full-setup entry that day." lead rest>{only(dayLanes.full).map(row)}</TradeLane>
                <TradeLane title="Get ready" hint="Past both levels at the close · no entry · leaders first" empty={dayDone ? "Nothing ended at a pullback." : "Not kept for a past day."} rest>
                  {dayLanes.ready.map(([symbol, g]) => {
                    const long = g.dir === "LONG", ripeRow = ripeBySymbol.get(symbol);
                    return <LaneRow key={symbol} symbol={symbol} long={long} on={picked === symbol} stage="READY" onOpen={() => openChart(symbol)}
                      right={`$${money(bySymbol.get(symbol)?.price)}`} {...(ripeRow ? { gates: whyOf(ripeRow, tone).gates } : {})}
                      line={`Ended at ${g.watch === "LEVEL" ? `${g.name} retest` : "8 EMA tap"} $${money(g.at)}`}
                      sub={`${g.awayPct.toFixed(2)}% away · no entry today`} />;
                  })}
                </TradeLane>
                <TradeLane title="Trend starting" hint="One level broken · early entries · leaders first" empty="No early entry that day." rest>{only(dayLanes.early).map(row)}</TradeLane>
              </div>
            </>);
          })()}
          {!showReview && (
            <div className="grid gap-2">
            <div role="group" aria-label="Live setup callouts" className="grid grid-cols-1 items-start gap-2 md:grid-cols-3">
              <TradeLane title="Enter now" hint={`Entry fired · last ${ELLY_CONFIG.call.freshMin} min · still near the entry`} empty={buildingBoard ? "Building today's board…" : "No entry to take right now."} lead rest={entriesShut}>
                {enterShown.map(([symbol, e, early]) => {
                  const long = e.dir === "LONG";
                  return <LaneRow key={symbol} symbol={symbol} long={long} on={picked === symbol} stage="ENTER" onOpen={() => openChart(symbol)} early={early} trend={trendOf(symbol, e.dir, e.at)}
                    right={`${clock(e.at)} · ${Math.round(e.ageMin)}m ago`}
                    line={`${e.nth > 1 ? "Re-entry" : "In"} $${money(e.entry)} · Stop $${money(e.stop)} · T1 $${money(e.t1)}`}
                    sub={`Now $${money(bySymbol.get(symbol)?.price)} · ${e.ranPct <= 0 ? "at the entry or better" : `${Math.round(e.ranPct)}% to T1`}`} />;
                })}
              </TradeLane>
              <TradeLane title={sessionOpen ? "Get ready" : "Premarket picks"} hint={sessionOpen ? "At the pullback · no entry yet" : "Wait for the open and the break"} rest={entriesShut} empty={buildingBoard ? "Building today's board…" : entriesShut ? `No new setups after ${lastEntryText}.` : sessionOpen ? "Nothing at a pullback." : "No premarket pick."}>
                {sessionOpen ? readyShown.map(([symbol, g, early]) => {
                  const long = g.dir === "LONG", ripeRow = ripeBySymbol.get(symbol);
                  return <LaneRow key={symbol} symbol={symbol} long={long} on={picked === symbol} stage="READY" onOpen={() => openChart(symbol)} early={early} trend={trendOf(symbol, g.dir)}
                    right={`$${money(bySymbol.get(symbol)?.price)}`} {...(ripeRow ? { gates: whyOf(ripeRow, tone).gates } : {})}
                    line={`Watch ${g.watch === "LEVEL" ? `${g.name} retest` : "8 EMA tap"} $${money(g.at)}`}
                    sub={`${g.awayPct.toFixed(2)}% away${g.t1 != null ? ` · T1 $${money(g.t1)} (${long ? "HOD" : "LOD"})` : ""}`} />;
                }) : prePicks.map((r) => {
                  const long = r.dir === "LONG";
                  return <LaneRow key={r.symbol} symbol={r.symbol} long={long} on={picked === r.symbol} stage="READY" onOpen={() => openChart(r.symbol)} trend={trendOf(r.symbol, r.dir)}
                    right={`$${money(r.price)}`} gates={whyOf(r, tone).gates}
                    line={r.pick ? `${Math.abs(r.pick.thruPct).toFixed(1)}% ${long ? "above" : "below"} yesterday's ${long ? "high" : "low"} $${money(r.pick.level)}` : "Premarket pick"}
                    sub={`Gap ${pct(r.gapPct)}`} />;
                })}
              </TradeLane>
              <TradeLane title="Trend starting" hint="Trend formed · wait for the pullback" rest={entriesShut} empty={buildingBoard ? "Building today's board…" : entriesShut ? `No new setups after ${lastEntryText}.` : sessionOpen ? "No trend starting." : "Starts after the open."}>
                {startShown.map(([symbol, r]) => {
                  const long = r.dir === "LONG", turn = r.stage === "TURN";
                  return <LaneRow key={symbol} symbol={symbol} long={long} on={picked === symbol} stage={turn ? "TURN" : "TREND"} onOpen={() => openChart(symbol)} early={!turn} trend={trendOf(symbol, r.dir)}
                    right={`$${money(bySymbol.get(symbol)?.price)}`}
                    line={turn ? `Heads-up: ${long ? "off the low, over" : "off the high, under"} the 8 EMA`
                      : r.entry ? `Early in $${money(r.entry.entry)} · ${clock(r.entry.at)} · stop $${money(r.entry.stop)}`
                      : r.stage === "READY" ? `Early pullback: ${r.watch.name} $${money(r.watch.at)} (${r.awayPct.toFixed(2)}%)`
                      : `Broke ${LEVEL_WORD[r.broke?.name ?? "PML"]} $${money(r.broke?.price)} at ${r.broke ? clock(r.broke.at) : ""}`}
                    sub={turn ? `Needs 10m close ${long ? "above" : "below"} ${r.watch.name} $${money(r.watch.at)}`
                      : r.entry || r.stage === "READY" ? `Needs 10m close ${long ? "above PDH" : "below PDL"}${r.next ? ` $${money(r.next.price)}` : ""}`
                      : `Pullback: ${r.watch.name} $${money(r.watch.at)} (${r.awayPct.toFixed(2)}%)${r.next ? ` · next ${r.next.name} $${money(r.next.price)}` : ""}`} />;
                })}
              </TradeLane>
            </div>
            {(
              <div role="group" aria-label="Extended, wait for the pullback" data-testid="extended" className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-start gap-x-2 text-[12px] text-muted-foreground">
                <span className="font-bold leading-6" title="Passes every gate but is away from its pullback: wait">Extended {waiting.length}</span>
                <div className="grid h-6 grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-1.5 overflow-hidden">
                {waiting.slice(0, ELLY_CONFIG.call.lateShown).map((r) => (
                  <Button key={r.symbol} type="button" variant="ghost" size="sm" onClick={() => openChart(r.symbol)} title={`${r.symbol} ${r.dir === "LONG" ? "calls" : "puts"}: passes every gate but is away from its pullback${r.live ? ` (${r.live.setup === "L" ? `${r.live.triggerName} retest` : "the 8 EMA"} $${money(r.live.trigger)})` : ""}. No entry until it comes back.`}
                    className="h-6 w-full justify-start gap-1 rounded-md border border-pill px-1.5 text-[11.5px] font-semibold text-muted-foreground">
                    <span aria-hidden className={r.dir === "LONG" ? "text-long" : "text-short"}>{r.dir === "LONG" ? "▲" : "▼"}</span>{r.symbol}
                    <span className="ml-auto font-normal tabular-nums">{pct(r.changePct)}</span>
                  </Button>
                ))}
                {waiting.length === 0 && <span className="leading-6">None</span>}
                </div>
              </div>
            )}
            {(
              <div role="group" aria-label="Too late to chase" data-testid="too-late" className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-start gap-x-2 text-[12px] text-muted-foreground">
                <span className="font-bold leading-6" title="Already moved: don't chase">Moved {tooLate.length}</span>
                <div className="grid h-6 grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-1.5 overflow-hidden">
                {tooLate.slice(0, ELLY_CONFIG.call.lateShown).map(([symbol, e]) => (
                  <Button key={symbol} type="button" variant="ghost" size="sm" onClick={() => openChart(symbol)} title={`${symbol} ${e.dir === "LONG" ? "calls" : "puts"}: in at $${money(e.entry)} at ${clock(e.at)} ET. ${e.late === "T1" ? "Target 1 already reached" : e.late === "STOP" ? "Price is at its stop" : e.late === "BACK" ? `Price is back ${e.dir === "LONG" ? "under" : "over"} a level it broke` : e.late === "AGAIN" ? "It was already entered this way earlier today; this is a re-entry" : e.late === "EOD" ? "The entry came in the last 15 minutes of the session" : e.late === "RAN" ? `${Math.round(e.ranPct)}% of the way to Target 1` : `Entry was ${Math.round(e.ageMin)} minutes ago`}. Wait for the next pullback.`}
                    className="h-6 w-full justify-start gap-1 rounded-md border border-pill px-1.5 text-[11.5px] font-semibold text-muted-foreground">
                    <span aria-hidden className={e.dir === "LONG" ? "text-long" : "text-short"}>{e.dir === "LONG" ? "▲" : "▼"}</span>{symbol}
                    <span className="ml-auto font-normal tabular-nums">{e.late === "T1" ? "T1 hit" : e.late === "STOP" ? "at stop" : e.late === "BACK" ? "back in" : e.late === "AGAIN" ? "again" : e.late === "EOD" ? "late" : e.late === "RAN" ? `ran ${Math.round(e.ranPct)}%` : clock(e.at)}</span>
                  </Button>
                ))}
                {tooLate.length === 0 && <span className="leading-6">None</span>}
                </div>
              </div>
            )}
            </div>
          )}
          </div>
        </section>

        <div ref={detailRef} className={`ipad-selected-workspace grid scroll-mt-3 items-stretch gap-4 ${watchShut ? "md:grid-cols-[2.75rem_minmax(0,1fr)]" : "md:grid-cols-[270px_minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)]"}`}>
          {watchShut ? (
            <aside aria-label="My watchlist" data-shut className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-edge bg-card px-3 py-1.5 shadow-box md:flex-col md:justify-start md:px-1 md:py-2">
              <Button variant="ghost" size="icon" aria-label="Show the watchlist" title="Show the watchlist" aria-expanded={false} onClick={() => { setWatchShut(false); store(SHUT_KEY, "0"); }} className="order-last size-8 shrink-0 text-brand md:order-none"><ChevronRight aria-hidden className="hidden size-5 md:block" /><ChevronDown aria-hidden className="size-5 md:hidden" /></Button>
              <span className="text-sm font-bold md:[writing-mode:vertical-rl]">Watchlist</span>
            </aside>
          ) : (
          <aside aria-label="My watchlist" className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-edge bg-card shadow-box">
            <div className="grid gap-2 border-b border-divider p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                <h2 className="flex min-w-0 items-baseline gap-2 overflow-hidden text-base font-bold">Watchlist<span data-testid="watch-count" data-ripe={ripe.length} data-shortlist={topList.length} className="min-w-0 truncate text-xs font-semibold tabular-nums text-muted-foreground">{bestView === "ETF" ? `${etfRows.length} ETFs` : everyView ? `${listed.length} setups` : `${ripeWatchlist.length} ripe`}</span></h2>
                {searchBox}
                <Button variant="ghost" size="icon" aria-label="Fold the watchlist" title="Fold the watchlist so the chart is bigger" aria-expanded onClick={() => { setWatchShut(true); store(SHUT_KEY, "1"); }} className="-mr-1 size-7 shrink-0 text-brand"><ChevronLeft aria-hidden className="hidden size-5 md:block" /><ChevronUp aria-hidden className="size-5 md:hidden" /></Button>
              </div>
              {chartError && <p role="alert" className="text-xs text-short">{chartError}</p>}
              {/* One tap per choice: no dropdown to open before deciding. */}
              <div role="group" aria-label="Show which tickers" className="grid grid-cols-3 gap-1">
                {VIEW_CHIPS.map(([value, label, tone]) => { const on = bestView === value; return (
                  <button key={value} type="button" aria-pressed={on} onClick={() => {
                    setBestView(value);
                    if (value === "MAG7" || value === "ETF") setBestSide("ALL"); else if (value !== "EVERY") setBestSide(value);
                    setBestPage(0); setWatchAt({});
                  }} className={`h-8 rounded-md border px-1 text-xs font-bold ${on ? "border-brand bg-brand text-on-brand" : `border-pill bg-card hover:bg-muted ${tone}`}`}>{label}</button>
                ); })}
              </div>
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                <div role="group" aria-label="Company size" className="flex rounded-md border border-pill p-0.5">
                  {CAPS.map(([value, label]) => <button key={value} type="button" aria-pressed={bestCap === value} title={label} onClick={() => { setBestCap(value); setBestPage(0); setWatchAt({}); }} className={`rounded px-2 py-1 text-[11px] font-semibold ${bestCap === value ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted"}`}>{value === "ALL" ? "All" : value === "LARGE" ? "Large" : "Small"}</button>)}
                </div>
                <Select value={bestSort} onValueChange={(value) => {
                  const option = BEST_SORTS.find(([key]) => key === value);
                  if (!option) return;
                  setBestSort(option[0]);
                  setBestPage(0); setWatchAt({});
                }}>
                  <SelectTrigger aria-label="Sort qualifying tickers" className="h-8 w-full min-w-0 rounded-md border-pill bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>{BEST_SORTS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {(() => {
              // Every confirmed ticker is listed, ten to a page in each section (its own pager): compact rows that say what to do now.
              const etf = bestView === "ETF", etfOf = new Map(etfRows.map((g) => [g.symbol, g]));
              const setupOf = new Map((etf || everyView ? watchAll : ripeWatchlist).map((r) => [r.symbol, r]));
              // All setups: every ticker the rules give a side to, best first, in the same Calls / Puts lists.
              const all = etf ? etfRows.map((g) => g.symbol) : everyView ? listed.map((r) => r.symbol) : [...new Set([...ripeWatchlist.map((r) => r.symbol), ...extras, ...(picked && bySymbol.has(picked) ? [picked] : [])])];
              const stateOf = (symbol: string): { key: Readiness | "INFO"; word: string } | null => {
                const r = everyView ? table.get(symbol) : undefined;
                if (r) return { key: r.rank <= 2 ? "NOW" : r.rank === 3 ? "WAIT" : "INFO", word: r.word };
                return readinessOf(setupOf.get(symbol)?.status, bySymbol.get(symbol)?.state);
              };
              const count = (k: Readiness) => all.filter((x) => stateOf(x)?.key === k).length;
              const sideOf = (symbol: string) => etf ? ((etfOf.get(symbol)?.dayPct ?? 0) >= 0 ? "LONG" : "SHORT") : (everyView ? table.get(symbol)?.dir : undefined) ?? setupOf.get(symbol)?.dir ?? bySymbol.get(symbol)?.dir ?? "SAVED";
              const shown = all.filter((x) => (etf || watchShow === "ALL" || stateOf(x)?.key === watchShow) &&
                (etf || bestSide === "ALL" || sideOf(x) === bestSide || sideOf(x) === "SAVED"));
              const groupOf = (direction: string) => {
                if (etf) return direction === "LONG" || direction === "SHORT" ? etfWatchOrder(etfRows, direction).map((r) => r.symbol) : [];
                return shown.filter((x) => sideOf(x) === direction);
              };
              return <>
                {!etf && <div role="group" aria-label="Show which setups" className="grid grid-cols-3 gap-1 border-b border-divider p-2">
                  {([["ALL", "All", all.length], ["NOW", "Act now", count("NOW")], ["WAIT", "Waiting", count("WAIT")]] as const).map(([key, label, n]) =>
                    <button key={key} type="button" aria-pressed={watchShow === key} onClick={() => { setWatchShow(key); setWatchAt({}); }} className={`grid rounded-md border px-1 py-1.5 text-center leading-tight ${watchShow === key ? "border-brand bg-brand text-on-brand" : "border-pill bg-card text-foreground hover:bg-muted"}`}>
                      <span className="text-base font-extrabold tabular-nums">{n}</span><span className={`text-[11px] font-semibold ${watchShow === key ? "text-on-brand" : "text-muted-foreground"}`}>{label}</span>
                    </button>)}
                </div>}
                <div className="relative min-h-[28rem] flex-1">
                <div data-testid="watch-scroll" className="absolute inset-0 overflow-y-auto px-2 pb-2">
              {([ ["LONG", etf ? "Bullish ETFs" : "Calls"], ["SHORT", etf ? "Bearish ETFs" : "Puts"], ["SAVED", everyView ? "No side yet" : "Saved tickers"] ] as ["LONG" | "SHORT" | "SAVED", string][]).map(([direction, label]) => {
                const symbols = groupOf(direction);
                if (!symbols.length && direction === "SAVED") return null;
                const shut = watchFolded === direction;
                const pages = Math.max(1, Math.ceil(symbols.length / WATCH_PAGE_SIZE)), at = Math.min(watchAt[direction] ?? 0, pages - 1);
                const turn = (to: number) => setWatchAt((was) => ({ ...was, [direction]: to }));
                return <section key={direction} aria-label={`${label} watchlist`}>
                  <h3 className={`sticky top-0 z-10 mb-1 flex items-center justify-between border-b border-divider bg-card px-3 py-2 text-xs font-bold ${direction === "LONG" ? "text-long" : direction === "SHORT" ? "text-short" : "text-muted-foreground"}`}>{direction === "SAVED" ? <><span>{label}</span><span className="tabular-nums">{symbols.length}</span></> : <button type="button" aria-expanded={!shut} aria-label={`${shut ? "Show" : "Fold"} ${label} list`} onClick={() => setWatchFolded(shut ? null : direction)} className="-mx-3 -my-2 flex flex-1 items-center justify-between gap-2 rounded-md px-3 py-2 hover:bg-muted"><span>{direction === "LONG" ? "▲ " : "▼ "}{label}</span><span className="flex items-center gap-1 tabular-nums">{symbols.length}{shut ? <ChevronDown aria-hidden className="size-3.5" /> : <ChevronUp aria-hidden className="size-3.5" />}</span></button>}</h3>
                  {/* Populated lists keep six rows' room; an empty side is one quiet line, not a blank panel. */}
                  {!shut && <div className={direction === "SAVED" || !symbols.length ? "" : "min-h-[19.5rem]"}>{!symbols.length && <p className="px-3 py-2 text-xs text-muted-foreground">{etf ? "None right now." : watchShow === "ALL" ? `No ${everyView ? "" : "ripe "}${label.toLowerCase()}.` : `No ${label.toLowerCase()} here right now.`}</p>}{watchPage(symbols, at).map((symbol) => {
                const row = bySymbol.get(symbol);
                const fund = etf ? etfOf.get(symbol) : undefined;
                const change = fund?.dayPct ?? dayPct.get(symbol) ?? (everyView ? table.get(symbol)?.changePct ?? undefined : undefined);
                const setup = setupOf.get(symbol);
                const on = (picked || selected?.symbol) === symbol;
                const gates = setup ? whyOf(setup, tone).gates : [];
                const st = etf ? null : stateOf(symbol);
                const long = etf ? direction === "LONG" : (setup?.dir ?? row?.dir) === "LONG";
                const levels = barLevels(row, gapBy.get(symbol), dayRanges[symbol]), barPrice = row?.price ?? fund?.price ?? gapBy.get(symbol)?.price ?? null;
                const away = setup?.status === "WAIT" && setup.live ? `${Math.abs(setup.live.fromPct).toFixed(1)}% extended` : "";
                return <Button key={symbol} variant="ghost" aria-pressed={on} data-testid="watch-row" onClick={() => openChart(symbol)} className={`mb-0.5 grid h-[3.125rem] w-full grid-cols-[24px_minmax(0,1fr)_auto] content-center gap-x-2 gap-y-0.5 overflow-hidden rounded-md px-3 py-1.5 text-left ${on ? "bg-brand text-on-brand hover:bg-brand hover:text-on-brand" : "bg-transparent"}`}>
                  <span className="row-span-2 self-center"><TickerIcon symbol={symbol} /></span>
                  <span className="flex min-w-0 items-center gap-2"><span className="font-bold">{symbol}</span>{st ? <span data-state={st.key} className={`truncate rounded-full px-2 py-px text-[11px] font-bold ${on ? "border border-on-brand text-on-brand" : st.key === "NOW" ? `text-background ${long ? "bg-long" : "bg-short"}` : "border border-pill text-muted-foreground"}`}>{st.word}</span> : <span className={`truncate text-[11px] ${on ? "text-on-brand" : "text-muted-foreground"}`}>{etf ? "" : extras.includes(symbol) ? "Saved" : "Open chart"}</span>}</span>
                  <span className="flex items-baseline gap-1.5 text-right font-semibold tabular-nums">{money(row?.price ?? fund?.price ?? (everyView ? table.get(symbol)?.price : undefined))}<span className={`text-[11px] font-semibold tabular-nums ${on ? "text-on-brand" : change == null ? "" : change >= 0 ? "text-long" : "text-short"}`}>{change != null ? `${change >= 0 ? "+" : ""}${change.toFixed(2)}%` : ""}</span></span>
                  <span data-testid="watch-bars" title={[gates.map((g) => `${g.ok ? "✓" : "–"} ${g.label}`).join(" · "), away, fund?.name].filter(Boolean).join(" · ")} className="col-span-2 flex h-3 min-w-0 items-center">{levels && barPrice != null && <LevelPill price={barPrice} levels={levels} dir={etf ? (direction === "SHORT" ? "SHORT" : "LONG") : setup?.dir ?? row?.dir ?? null} plain={on} />}</span>
                </Button>;
                  })}</div>}
                  {!shut && symbols.length > 0 && (pages > 1 || direction !== "SAVED") && <nav aria-label={`${label} pages`} aria-hidden={pages < 2} className={`flex items-center justify-center gap-3 py-2 ${pages > 1 ? "" : "invisible"}`}>
                    <IconHint word="Previous page"><Button variant="ghost" size="icon" aria-label={`Previous ${label} page`} disabled={at === 0} onClick={() => turn(at - 1)} className={ARROW}><ChevronLeft className="size-4" /></Button></IconHint>
                    <span className="text-xs tabular-nums text-muted-foreground">{at + 1} / {pages}</span>
                    <IconHint word="Next page"><Button variant="ghost" size="icon" aria-label={`Next ${label} page`} disabled={at === pages - 1} onClick={() => turn(at + 1)} className={ARROW}><ChevronRight className="size-4" /></Button></IconHint>
                  </nav>}
                </section>;
              })}
              
                </div>
                </div>
              </>;
            })()}
          </aside>
          )}
          <div aria-label="Selected ticker chart" className="grid min-w-0 [&>div]:h-full">
          {bestView === "MAG7" ? (
            <div aria-label="Mag 7 and AVGO charts" className="grid min-w-0 content-start gap-3 min-[1100px]:grid-cols-2">
              {MAG7_BOARD.map((sym) => {
                const a = bySymbol.get(sym);
                return a ? <Detail key={sym} a={a} early={earlyOf(a)} box={box} levelSet={CORE.levelSet} dark={dark} bg={chartBg} onBg={changeChartBg} frames={false} tools={sym === MAG7_BOARD[0] ? cardSearch : null} />
                  : <div key={sym} role="status" className={`grid min-h-[20rem] place-items-center p-5 text-[15px] text-muted-foreground ${box}`}>{failed.includes(sym) ? `No prices for ${sym}.` : feeds[sym] ? `No current-session prices for ${sym}.` : `Loading ${sym}'s chart…`}</div>;
              })}
            </div>
          ) : selected ? <Detail a={selected} early={earlyOf(selected)} box={box} levelSet={CORE.levelSet} dark={dark} bg={chartBg} onBg={changeChartBg} tools={cardSearch} {...(extras.includes(selected.symbol) ? { onRemove: () => { saveExtras(extras.filter((x) => x !== selected.symbol)); setPicked(""); } } : {})} /> : <div role="status" className={`min-h-[40rem] p-5 text-[15px] text-muted-foreground lg:min-h-[62rem] ${box}`}>{cardSearch && <span className="mb-3 flex">{cardSearch}</span>}{picked && failed.includes(picked) ? `No prices for ${picked}. Check the ticker and press Enter to try again.` : pickedLoading ? `Loading ${picked}'s chart…` : picked && feeds[picked] ? `No current-session prices for ${picked}.` : busy || !ready ? "Loading prices…" : "No prices came back. Press Refresh to try again."}</div>}
          </div>
        </div>

        <section aria-label="Bullish and bearish today" className="overflow-hidden border-y border-divider bg-card">
          <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-lg font-bold">Session movers</h2>
            <p className="text-[12.5px] text-muted-foreground">
              {gaps.length === 0 ? `Scanning all ${SCAN_UNIVERSE.length}…`
                : et(scanAt).min < ELLY_CONFIG.open + 10 ? "Starts after the first 10-minute candle closes at 09:40 ET."
                : `${moversStage === "GAPS" ? "Premarket gaps 1%+" : moversStage === "LEVELS" ? "Price beyond yesterday's range" : "Confirmed 10m breaks beyond both levels"} · ${moversRows.length} matches · ${clock(scanAt)} ET`}
            </p>
          </div>
          <IconHint word={moversFolded ? "Expand session movers" : "Fold session movers"}><Button variant="ghost" size="icon" className="shrink-0 text-brand" aria-label={moversFolded ? "Expand session movers" : "Fold session movers"} aria-expanded={!moversFolded} aria-controls="session-movers-body" onClick={() => setMoversFolded((value) => !value)}>{moversFolded ? <ChevronDown className="size-5" /> : <ChevronUp className="size-5" />}</Button></IconHint>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-divider px-4 py-3 sm:px-5" role="group" aria-label="Movers filters">
            {([['GAPS', 'Gaps'], ['LEVELS', 'Levels'], ['BREAKS', 'Breaks']] as const).map(([value, label]) => <Button key={value} size="sm" variant="ghost" aria-pressed={moversStage === value} onClick={() => chooseMovers({ stage: value })} className={moversStage === value ? "bg-brand text-on-brand hover:bg-brand/90 hover:text-on-brand" : ""}>{label}</Button>)}
            <Select value={moversSort} onValueChange={(value) => { if (value === "MOVE" || value === "SCORE" || value === "GAP") chooseMovers({ sort: value }); }}><SelectTrigger aria-label="Sort session movers" className="h-8 w-36 rounded-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="MOVE">Day move</SelectItem><SelectItem value="SCORE">Score</SelectItem><SelectItem value="GAP">Gap %</SelectItem></SelectContent></Select>
            <Select value={moversCap} onValueChange={(value) => { if (value === "ALL" || value === "SMALL" || value === "LARGE") chooseMovers({ cap: value }); }}><SelectTrigger aria-label="Movers market cap" className="h-8 w-36 rounded-full"><SelectValue placeholder="Market cap" /></SelectTrigger><SelectContent>{CAPS.map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select>
            <Button size="sm" variant="ghost" onClick={() => chooseMovers({ side: "ALL" })} aria-pressed={moversSide === "ALL"} className={moversSide === "ALL" ? "bg-brand text-on-brand hover:bg-brand/90 hover:text-on-brand" : ""}>All</Button>
            <Button size="sm" variant="ghost" onClick={() => chooseMovers({ side: "LONG" })} aria-pressed={moversSide === "LONG"} className={moversSide === "LONG" ? "bg-long text-on-brand hover:bg-long/90 hover:text-on-brand" : "text-long"}>▲ Bullish</Button>
            <Button size="sm" variant="ghost" onClick={() => chooseMovers({ side: "SHORT" })} aria-pressed={moversSide === "SHORT"} className={moversSide === "SHORT" ? "bg-short text-on-brand hover:bg-short/90 hover:text-on-brand" : "text-short"}>▼ Bearish</Button>
          </div>
          <div id="session-movers-body" hidden={moversFolded} className="min-w-0 px-4 pb-4 sm:px-5">
            <MoverList key={`${moversSide}:${moversStage}:${moversSort}:${moversCap}`} stage={moversStage} title={moversSide === "ALL" ? "Session" : moversSide === "LONG" ? "Bullish" : "Bearish"} list={moversRows} gaps={gaps} ranges={dayRanges} picked={selected?.symbol ?? ""} onOpen={openChart} saved={extras} onStar={toggleSaved} bg={chartBg} />
            <section aria-label="Starred watchlist" className="mt-4 border-t border-divider pt-3">
              <h3 className="flex items-center gap-2 text-sm font-bold"><Star aria-hidden className="size-4 text-brand" fill="currentColor" />Watchlist <span className="text-xs font-semibold tabular-nums text-muted-foreground">{extras.length}</span></h3>
              {extras.length === 0 ? <p className="mt-1 text-[13px] text-muted-foreground">Tap a star on any ticker above to keep it here.</p> : (
                <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {extras.map((symbol) => {
                    const g = gaps.find((x) => x.symbol === symbol);
                    const price = bySymbol.get(symbol)?.price ?? g?.price ?? null;
                    const change = dayPct.get(symbol) ?? (g && g.prev > 0 ? (g.price / g.prev - 1) * 100 : null);
                    const on = (picked || selected?.symbol) === symbol;
                    return <li key={symbol} className={`flex items-center rounded-md border border-divider ${on ? "bg-muted" : "bg-background"}`}>
                      <Button variant="ghost" onClick={() => openChart(symbol)} aria-pressed={on} aria-label={`${symbol} — open its chart`} className="flex h-auto min-w-0 flex-1 justify-between gap-2 px-3 py-2">
                        <span className="flex min-w-0 items-center gap-2"><TickerIcon symbol={symbol} /><span className="font-bold">{symbol}</span></span>
                        <span className="grid gap-0.5 text-right text-xs tabular-nums"><span className="font-semibold">{price != null ? `$${money(price)}` : "—"}</span>{change != null && <span className={change >= 0 ? "text-long" : "text-short"}>{pct(change)}</span>}</span>
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => toggleSaved(symbol)} aria-label={`Remove ${symbol} from watchlist`} title="Remove from watchlist" className="size-9 shrink-0 text-brand hover:text-brand"><Star aria-hidden className="size-5" fill="currentColor" /></Button>
                    </li>;
                  })}
                </ul>
              )}
            </section>
          </div>
        </section>

        </>}
        <p className="max-w-[80ch] text-[13px] text-muted-foreground">
          Alerts only: this page never places a trade and has no economic calendar. While the market is open the tickers on screen refresh every 15 seconds and the whole list every minute; prices may run behind the exchange, and 10-minute candles are built from 5-minute bars.
        </p>
      </main>
      <BriefNotice text={note || (failed.length ? `No prices for ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` +${failed.length - 3}` : ""}` : "")} />
      <BackToTop />
    </div>
  );
}

/** How long ago the list's prices came in, and during the session the time left on the 10-minute candle. */
function LiveClock({ at, live }: { at: number; live: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const into = (et(now / 1000).min - ELLY_CONFIG.open) * 60 + (Math.floor(now / 1000) % 60);
  const open = live && into >= 0 && into < (ELLY_CONFIG.close - ELLY_CONFIG.open) * 60;
  const ago = Math.max(0, Math.round((now - at) / 1000));
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 tabular-nums" role="status">
      <span aria-hidden="true" className={`inline-block size-2 rounded-full ${live ? "animate-pulse bg-long" : "bg-muted-foreground"}`} />
      <span className="font-bold text-foreground">{live ? "Live" : "Market closed"}</span>
      {at > 0 && <span>· updated {ago < 60 ? `${ago}s` : mmss(ago)} ago</span>}
      {open && <span>· 10m close {mmss(600 - (into % 600))}</span>}
    </span>
  );
}

function Detail({ a, early, box, levelSet, dark, bg, onBg, onRemove, frames = true, tools = null }: { a: Analysis; early?: Analysis | undefined; box: string; levelSet: LevelSet; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void; onRemove?: () => void; frames?: boolean; tools?: ReactNode }) {
  const [detailsFolded, setDetailsFolded] = useState(true);
  // iPad: a compact action ticket; full explanations remain available on request.
  const ipad = useIpadMode().on;
  // The early read speaks only while the core rules call no trade, so the panel never contradicts the lanes.
  const er = early && a.state === "CHOP" ? earlyRead(a, early) : null;
  const pre = preSide(a), side0 = a.dir ?? er?.dir ?? pre;
  const calls = side0 !== "SHORT", side = calls ? "calls" : "puts";
  const tone = calls ? "text-long" : "text-short";
  const live = a.state === "TRIGGERED" && a.plan;
  const head = a.state === "DONE" ? "Done for the day"
    : live ? `Buy ${side} — in at ${money(a.plan?.entry)}`
    : a.state === "READY" ? `Get ready — ${side}`
    : a.state === "WATCH" ? `${calls ? "Calls" : "Puts"} only — wait for the pullback`
    : er?.entry ? `Early ${side} — in at ${money(er.entry.entry)}${er.entry.late ? " (already moved)" : ""}`
    : er?.stage === "READY" ? `Early ${side} — get ready`
    : er?.stage === "TREND" ? `Early ${side} — trend starting, wait for the pullback`
    : er?.stage === "TURN" ? `Heads-up — ${side} only on a 10-minute close ${calls ? "above" : "below"} ${money(er.watch.at)}`
    : pre ? `${calls ? "Calls" : "Puts"} setup — wait for the open`
    : "No trade";
  const earlyNote = !er ? "" : er.broke ? `Early read: the ${LEVEL_WORD[er.broke.name]} ${money(er.broke.price)} broke at ${clock(er.broke.at)} ET${er.next ? `; the ${LEVEL_WORD[er.next.name]} ${money(er.next.price)} is still ahead` : ""}${er.entry ? `. Stop ${money(er.entry.stop)} · Target 1 ${money(er.entry.t1)}` : `. Pullback to watch: ${er.watch.name} ${money(er.watch.at)}`}. Full rules: ${a.reason}`
    : `Not a trade yet: still between the premarket high and low. Full rules: ${a.reason}`;
  const outline = `border-2 bg-background ${calls ? "border-long text-long" : "border-short text-short"}`;
  const banner = live ? (calls ? "bg-long text-background" : "bg-short text-background")
    : a.state === "READY" ? "bg-ready text-background"
    : a.state === "WATCH" || pre || er ? outline
    : "bg-muted text-foreground";
  const tile = "rounded-lg border border-divider bg-background px-3 py-2";
  const call = <>
      <div role="status" className={`rounded-lg px-4 py-3 shadow-box ${banner}`}>
        <p className="text-[22px] font-bold leading-tight sm:text-[26px]">{head}</p>
        <p className="text-[14px] font-semibold opacity-90">{live && a.plan ? `${TRIGGER_WORD[a.plan.trigger]} · ${a.reason}` : earlyNote || a.reason}</p>
      </div>

      {live && a.plan && (
        <div className="grid gap-2">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              ["In at", money(a.plan.entry), calls ? "Calls" : "Puts"],
              ["Stop", money(a.plan.stop), `previous 10m candle ${calls ? "low" : "high"}, trailed`],
              ["Target 1", money(a.plan.t1), `${calls ? "new high" : "new low"} of day · ${a.plan.scaleOut}`],
              ["Runner target", money(a.plan.t2), "the next level"],
            ] as const).map(([label, value, hint]) => (
              <div key={label} className={tile}><dt className="text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground">{label}</dt><dd className={`text-[20px] font-bold tabular-nums ${tone}`}>{value}</dd><dd className="text-[11.5px] text-muted-foreground">{hint}</dd></div>
            ))}
          </dl>
          <p className="text-[13px] text-muted-foreground">After Target 1 the stop on the rest goes to breakeven. Exit the runner only when price spends 5 minutes on the wrong side of the 8 EMA — wicks and taps don't count.</p>
        </div>
      )}
      {!live && a.dir && (a.state === "WATCH" || a.state === "READY") && (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className={tile}><p className="text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground">L entry</p><p className="text-[14px] font-semibold">{a.broken ? `Price comes back to ${a.broken.name} ${money(a.broken.price)} and the retest ${calls ? "holds" : "rejects"}` : "A retest of the broken level that holds"}</p></div>
          <div className={tile}><p className="text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground">E entry</p><p className="text-[14px] font-semibold">Price taps the 8 EMA {money(a.ema8)} — in on the {calls ? "first higher low" : "rejection wick"}</p></div>
          <p className="text-[13px] text-muted-foreground sm:col-span-2">Never the break itself, never at the {calls ? "high" : "low"} of day, never floating away from the 8 EMA.</p>
        </div>
      )}
  </>;
  const checks = gateChecks(a, levelSet);
  return (
    <section aria-label={`${a.symbol} detail`} className={`ipad-detail flex min-w-0 flex-col gap-4 p-3 sm:p-5 ${box} border-l-[5px] ${side0 ? (calls ? "border-l-long" : "border-l-short") : "border-l-edge"}`}>
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 pl-1">
        <h2 className="flex items-center gap-2 text-2xl font-bold"><TickerIcon symbol={a.symbol} />{a.symbol}</h2>
        <span className="text-2xl font-bold tabular-nums">{money(a.price)}</span>
        {side0 && <SideTag long={calls} word={calls ? "Calls" : "Puts"} />}
        {tools}
        {onRemove && <button type="button" onClick={onRemove} className={`${tools ? "" : "ml-auto"} rounded-full border border-pill bg-card px-3 py-1 text-[12.5px] font-semibold text-muted-foreground shadow-box`}>Remove from board</button>}
      </div>

      {ipad && <div role="status" data-testid="ipad-call" className={`rounded-lg border border-divider border-l-4 bg-background px-3 py-2 ${side0 ? calls ? "border-l-long" : "border-l-short" : "border-l-edge"}`}>
        <p className={`text-base font-bold leading-tight ${side0 ? tone : "text-foreground"}`}>{head}</p>
        <p className="mt-1 text-[12px] text-muted-foreground">{a.reason}</p>
        {live && a.plan ? <dl className="mt-2 grid grid-cols-4 gap-3">{([["Entry", a.plan.entry], ["Stop", a.plan.stop], ["Target 1", a.plan.t1], ["Runner", a.plan.t2]] as const).map(([label, value]) => <div key={label}><dt className="text-[10px] font-bold uppercase text-muted-foreground">{label}</dt><dd className="text-base font-bold tabular-nums">{money(value)}</dd></div>)}</dl>
          : a.dir && (a.state === "WATCH" || a.state === "READY") ? <p className="mt-1 text-[13px] font-semibold">{a.broken && <>Retest {a.broken.name} {money(a.broken.price)} · </>}8 EMA tap {money(a.ema8)} · wait for {calls ? "the first higher low" : "a rejection wick"}</p> : null}
      </div>}
      <div className="flex items-center justify-between gap-3 border-y border-divider py-2">
        <p className="min-w-0 truncate text-sm font-semibold" title={ipad ? undefined : head}>{ipad ? `The gate · ${checks.filter((c) => c.ok).length} of ${checks.length} passed` : head}</p>
        <IconHint word={detailsFolded ? "Expand trade details" : "Fold trade details"}><Button variant="ghost" size="icon" className="shrink-0 text-brand" aria-label={detailsFolded ? "Expand trade details" : "Fold trade details"} aria-expanded={!detailsFolded} aria-controls={`trade-details-${a.symbol}`} onClick={() => setDetailsFolded((value) => !value)}>{detailsFolded ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}</Button></IconHint>
      </div>
      <div id={`trade-details-${a.symbol}`} hidden={detailsFolded}>
      <div className="grid gap-4">
      {call}
      <ul aria-label="The gate" className="grid gap-2 sm:grid-cols-3">
        {checks.map((c) => (
          <li key={c.label} className={`flex gap-2.5 ${tile}`}>
            <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[12px] font-bold text-background ${c.ok == null ? "bg-muted-foreground" : c.ok ? "bg-long" : "bg-short"}`}>{c.ok == null ? "–" : c.ok ? "✓" : "✕"}</span>
            <span className="min-w-0"><span className="block text-[13.5px] font-bold">{c.label}<span className="sr-only">: {c.ok == null ? "not yet known" : c.ok ? "passed" : "failed"}</span></span><span className="block text-[12.5px] text-muted-foreground">{c.note}</span></span>
          </li>
        ))}
      </ul>
      </div>
      </div>

      <LevelsChart a={a} dark={dark} bg={bg} onBg={onBg} {...(er?.entry && early ? { extra: early.alerts } : {})} />
      {frames && <FrameCharts symbol={a.symbol} price={a.price} bg={bg} onBg={onBg} />}
    </section>
  );
}


/** The four levels behind a ticker's break bars: the chart's own (exact) when its candles are loaded, else the
 * exchange's daily range with the scan's premarket range, else the scan's 5-minute stand-ins. Display only. */
function barLevels(a: Analysis | undefined, g: Gap | undefined, exact: DayRange | null | undefined): BreakLevels | null {
  if (a && a.levels.PDH != null && a.levels.PDL != null) return a.levels;
  if (!g) return null;
  const PDH = exact?.pdh ?? g.yHi, PDL = exact?.pdl ?? g.yLo;
  return PDH == null || PDL == null ? null : { PDH, PDL, PMH: g.pmHi, PML: g.pmLo };
}

/** The gates a listed ticker was run through, one bubble each: filled = passed. Hover or long-press names them. */
function GateBubbles({ gates, long, on = false }: { gates: Why["gates"]; long: boolean; on?: boolean }) {
  if (!gates.length) return null;
  return (
    <span className="mt-0.5 flex shrink-0 items-center gap-1" data-testid="gate-bubbles" title={gates.map((g) => `${g.ok ? "✓" : "–"} ${g.label}: ${g.detail}`).join("\n")}>
      {gates.map((g) => <span key={g.label} aria-hidden data-ok={g.ok} className={`size-2.5 rounded-full ${g.ok ? (on ? "bg-on-brand" : long ? "bg-long" : "bg-short") : on ? "border border-on-brand" : "border border-muted-foreground"}`} />)}
      <span className="sr-only">{gates.filter((g) => g.ok).length} of {gates.length} gates pass</span>
    </span>
  );
}

/** The visible mover order, including the all-three-timeframes lift, shared by rows and filter selection. */
function orderMovers(list: Mover[]) {
  const bySymbol = new Map(list.map((m) => [m.symbol, m]));
  return liftAligned(list, (symbol) => {
    const m = bySymbol.get(symbol), history = knownMoverHistory(symbol);
    return m && history ? trendsOf(history, m.price) : null;
  });
}

/** One side of the day's movers: each stock with its move, the levels it closed beyond and today's session as a line. */
function MoverList({ title, list: filtered, gaps, ranges, picked, onOpen, stage, saved, onStar, bg }: { title: string; list: Mover[]; gaps: Gap[]; ranges: Record<string, DayRange | undefined>; picked: string; onOpen: (symbol: string) => void; stage: MoverStage; saved: string[]; onStar: (symbol: string) => void; bg: ChartBgId }) {
  const [page, setPage] = useState(0);
  // The lines redraw and the top setups move up as each stock's history (days and weeks of it) arrives.
  const [, setHistoryTick] = useState(0);
  const trends = (m: Mover) => { const h = knownMoverHistory(m.symbol); return h ? trendsOf(h, m.price) : null; };
  // Tapping a colour in the key lists only the tickers with a line chart of that colour (any of the three); display only.
  const [hue, setHue] = useState<Trend | null>(null);
  const ordered = orderMovers(filtered);
  const hasHue = (m: Mover) => { const t = trends(m); return t ? t.m15 === hue || t.h1 === hue || t.h4 === hue : false; };
  const list = hue ? ordered.filter(hasHue) : ordered;
  const waiting = hue ? ordered.filter((m) => !knownMoverHistory(m.symbol)).length : 0;
  const per = ELLY_CONFIG.moversPerPage, pages = Math.max(1, Math.ceil(list.length / per)), at = Math.min(page, pages - 1);
  const shown = list.slice(at * per, at * per + per);
  const lineFor = (m: Mover, frame: keyof Trends) => {
    const h = knownMoverHistory(m.symbol);
    return h ? withLive(h[frame === "m15" ? "today" : frame], m.price) : [];
  };
  // A colour filter has to read every row's three lines, so it loads them all; otherwise only the ranked and shown rows.
  const loadKey = [...new Set([...(hue ? filtered : filtered.slice(0, MOVER_HISTORY.rankCount)), ...shown].map((m) => m.symbol))].join(",");
  useEffect(() => {
    if (!loadKey) return;
    let live = true;
    void loadMoverHistory(loadKey.split(",")).then(() => { if (live) setHistoryTick((n) => n + 1); });
    return () => { live = false; };
  }, [loadKey]);
  const COLS = "grid-cols-[1.25rem_repeat(3,minmax(0,1fr))] sm:grid-cols-[2rem_minmax(7.5rem,0.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(8rem,0.8fr)]";
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-1">
      <div className="flex items-center border-b border-divider text-xs font-semibold text-muted-foreground"><div className={`grid min-w-0 flex-1 items-center gap-3 px-1 py-2 ${COLS}`}><span>#</span><span className="max-sm:col-span-3">Ticker</span><span className="text-center max-sm:col-start-2">15min</span><span className="text-center">1hr</span><span className="text-center">4hr</span><span className="hidden text-right sm:block">Levels</span></div><span aria-hidden className="w-9 shrink-0" /></div>
      <div role="group" aria-label="Show line charts by colour" className="flex flex-wrap items-center gap-1.5 pt-1.5 text-xs text-muted-foreground">
        {([["UP", "Green", "bullish", "text-long", "bg-long"], ["DOWN", "Red", "bearish", "text-short", "bg-short"], ["FLAT", "Orange", "neither", "text-brand", "bg-brand"]] as const).map(([key, name, word, text, fill]) =>
          <button key={key} type="button" aria-pressed={hue === key} title={hue === key ? "Show every ticker again" : `Show only tickers with a ${name.toLowerCase()} (${word}) line chart`} onClick={() => { setHue(hue === key ? null : key); setPage(0); }} className={`rounded-full border px-2.5 py-1 font-semibold ${hue === key ? `border-transparent ${fill} text-on-brand` : "border-pill bg-card hover:bg-muted"}`}><span className={hue === key ? "" : text}>{name}</span> {word}</button>)}
        <span data-testid="hue-note" className="min-w-0 max-w-full truncate">{hue ? `${list.length} with ${hue === "UP" ? "a green" : hue === "DOWN" ? "a red" : "an orange"} line${waiting ? ` · checking ${waiting} more…` : ""}` : "Tap a colour to list its line charts. All three the same colour leads."}</span>
      </div>
      {list.length === 0 && <p className="py-2 text-[13.5px] text-muted-foreground">{hue && waiting ? "Checking the line charts…" : `No matching ${title.toLowerCase()} tickers.`}</p>}
      <ol className="divide-y divide-divider">
        {shown.map((m, index) => {
          const up = m.dir === "LONG", tone = up ? "text-long" : "text-short", t = trends(m), agreed = alignedDir(t), top = agreed !== null;
          return (
          <li key={m.symbol} data-side={up ? "bull" : "bear"} data-top={top} className={`flex items-center ${picked === m.symbol ? "bg-muted" : ""}`}>
            <Button variant="ghost" onClick={() => onOpen(m.symbol)} aria-pressed={picked === m.symbol} aria-label={`${m.symbol} ${pct(m.changePct)} — open its chart`} className={`grid h-auto min-h-28 min-w-0 flex-1 items-center gap-x-3 rounded-none px-1 py-4 text-left whitespace-normal ${COLS}`}>
              <span className="text-xs tabular-nums text-muted-foreground">#{at * per + index + 1}</span>
              <span className="min-w-0 max-sm:col-span-3">
                <span className={`flex items-center gap-2 text-lg font-bold ${tone}`}><TickerIcon symbol={m.symbol} /><span>{up ? "▲" : "▼"} {m.symbol}</span></span>
                <span className="mt-1 block text-xs tabular-nums">${money(m.price)} <span className={tone}>{pct(m.changePct)}</span></span>
                {top && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold text-on-brand ${agreed === "LONG" ? "bg-long" : "bg-short"}`}>Top setup · all {agreed === "LONG" ? "bullish" : "bearish"}</span>}
              </span>
              {(["m15", "h1", "h4"] as const).map((frame) => (
                <span key={frame} className={`block w-full min-w-0 py-1 [&_svg]:!size-auto ${frame === "m15" ? "max-sm:col-start-2" : ""}`}><MoverLine symbol={m.symbol} points={lineFor(m, frame)} frame={frame} trend={t?.[frame] ?? "FLAT"} bg={bg} /></span>
              ))}
              <span className="col-start-2 -col-end-1 mt-1 min-w-0 sm:col-auto sm:mt-0 sm:text-right">{stage === "GAPS" && <span className={`mb-1 block text-xs font-bold ${tone}`}>Gap {pct(gaps.find((g) => g.symbol === m.symbol)?.gapPct ?? 0)}</span>}{(() => { const lv = barLevels(undefined, gaps.find((g) => g.symbol === m.symbol), ranges[m.symbol]); return lv ? <span data-testid="mover-bars" className="block sm:ml-auto sm:max-w-[13rem]"><BreakBars price={m.price} levels={lv} fit pairs /></span> : <span className={`block text-xs font-bold ${tone}`}>{stage === "LEVELS" ? up ? "Above PDH" : "Below PDL" : up ? "Above PDH + PMH" : "Below PDL + PML"}</span>; })()}<span className="mt-1 block text-xs tabular-nums text-muted-foreground">{stage === "BREAKS" ? "Since" : "Updated"} {clock(m.since)} ET</span></span>
            </Button>
            <Button variant="ghost" size="icon" onClick={() => onStar(m.symbol)} aria-pressed={saved.includes(m.symbol)} aria-label={saved.includes(m.symbol) ? `Remove ${m.symbol} from watchlist` : `Add ${m.symbol} to watchlist`} title={saved.includes(m.symbol) ? "Remove from watchlist" : "Add to watchlist"} className={`size-9 shrink-0 ${saved.includes(m.symbol) ? "text-brand hover:text-brand" : "text-muted-foreground"}`}><Star aria-hidden className="size-5" {...(saved.includes(m.symbol) ? { fill: "currentColor" } : {})} /></Button>
          </li>
          );
        })}
      </ol>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-1 text-[13px] font-semibold">
          <IconHint word="Previous page"><Button variant="ghost" size="icon" aria-label={`Previous ${title} movers`} className={ARROW} disabled={at === 0} onClick={() => setPage(at - 1)}><ChevronLeft aria-hidden className="size-5" strokeWidth={3} /></Button></IconHint>
          <span className="tabular-nums text-muted-foreground">{at + 1} / {pages}</span>
          <IconHint word="Next page"><Button variant="ghost" size="icon" aria-label={`Next ${title} movers`} className={ARROW} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight aria-hidden className="size-5" strokeWidth={3} /></Button></IconHint>
        </div>
      )}
    </div>
  );
}

/** Fit the session's own movement; distant breakout levels must not flatten the line. */
/** The picked ticker's 15min, 1hr and 4hr line charts, each in its own trend colour (the Session movers colours). */
function FrameCharts({ symbol, price, bg, onBg }: { symbol: string; price: number | null | undefined; bg: ChartBgId; onBg: (bg: ChartBgId) => void }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => { void loadMoverHistory([symbol]).then(() => { if (live) setTick((n) => n + 1); }); };
    load();
    const id = window.setInterval(load, MOVER_HISTORY.keepMs + 1000);
    return () => { live = false; window.clearInterval(id); };
  }, [symbol]);
  const history = knownMoverHistory(symbol), t = history && price != null ? trendsOf(history, price) : null, agreed = alignedDir(t);
  const FRAMES = [["m15", "15min"], ["h1", "1hr"], ["h4", "4hr"]] as const;
  return (
    <section aria-label={`${symbol} 15min, 1hr and 4hr line charts`} className="mt-3 flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold">Trend by timeframe</h3>
        {agreed && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold text-background ${agreed === "LONG" ? "bg-long" : "bg-short"}`}>All {agreed === "LONG" ? "bullish" : "bearish"}</span>}
        <p className="text-[12px] text-muted-foreground sm:ml-auto"><span className="font-bold text-long">Green</span> bullish · <span className="font-bold text-short">Red</span> bearish · <span className="font-bold text-brand">Orange</span> neither</p>
        <ChartBackgroundPicker value={bg} onChange={onBg} />
      </div>
      <div className="grid content-start gap-3 sm:grid-cols-3">
        {FRAMES.map(([frame, label]) => {
          const trend = t?.[frame] ?? "FLAT";
          return (
            <div key={frame} className="elly-timeframe-box grid min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-1 rounded-md bg-chart-warm p-2">
              <div className="flex h-4 items-center justify-between gap-2 text-xs font-bold">
                <span>{label}</span>
                {t && <span className={trend === "UP" ? "text-long" : trend === "DOWN" ? "text-short" : "text-brand"}>{trend === "UP" ? "▲ Bullish" : trend === "DOWN" ? "▼ Bearish" : "Neither"}</span>}
              </div>
              <MoverLine symbol={symbol} points={history && price != null ? withLive(history[frame === "m15" ? "today" : frame], price) : []} frame={frame} trend={trend} bg={bg} tall />
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MoverLine({ symbol, points: pts, frame, trend, bg, tall = false }: { symbol: string; points: number[]; frame: keyof Trends; trend: Trend; bg: ChartBgId; tall?: boolean }) {
  // Drawn at the box's own size on the screen's pixel grid: a stretched drawing smeared the line.
  const [holder, W, snap, boxH] = useCrispBox<HTMLSpanElement>(240, 40);
  // Every line chart uses the page's background choice and carries the chart frame.
  const { toneCls, surface } = chartBackground(bg);
  const H = boxH || 112, name = frame === "m15" ? "15min" : frame === "h1" ? "1hr" : "4hr";
  // Each chart is fitted to its own line, and prints the highest and lowest price it reached (wide charts only).
  const values = moverLineValues(pts), scale = moverLineScale(pts), range = W >= 140 ? lineRange(pts) : null, first = pts[0] ?? 0;
  const priceText = (p: number) => p >= 1000 ? p.toFixed(0) : p >= 100 ? p.toFixed(1) : p.toFixed(2);
  const x = (i: number) => 4 + (i / Math.max(1, (values.length - 1) * 1.30)) * (W - 8);
  const y = (p: number) => 10 + ((scale.hi - p) / (scale.hi - scale.lo)) * (H - 20);
  const word = trend === "UP" ? "bullish" : trend === "DOWN" ? "bearish" : "neither bullish nor bearish";
  const startY = Math.round(y(0)) + 0.5;
  const hiY = range && first > 0 ? y((range.hi / first - 1) * 100) : 0, loY = range && first > 0 ? y((range.lo / first - 1) * 100) : 0, midY = (hiY + loY) / 2;
  return (
    <span ref={holder} className={`relative block w-full min-w-0 ${tall ? "h-40 sm:h-60" : "h-24 sm:h-28"}`}>
      {pts.length < 2 ? <span style={surface} className={`absolute inset-0 block animate-pulse rounded-md bg-chart-surface ${toneCls} border border-chart-frame`} role="img" aria-label={`Loading ${symbol} ${name} chart`} /> : (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ ...snap, ...surface, position: "absolute" }} className={`block rounded-md bg-chart-surface ${toneCls}`} role="img" data-frame={frame} data-trend={trend} data-points={pts.length} data-scale={`${scale.lo.toFixed(2)}:${scale.hi.toFixed(2)}`} aria-label={`${symbol} ${name} line chart, ${word}`}>
          <title>{symbol} {frame === "m15" ? "15-minute closes from the latest session's opening price" : frame === "h1" ? "hourly closes over about the last two weeks" : "4-hour closes over the last month"}, regular sessions only, ending at the newest price — {word}; fitted to this chart's own highest and lowest price; the dashed line is its first price.</title>
          <line x1={4} x2={range ? W - 44 : W - 4} y1={startY} y2={startY} strokeDasharray="5 5" strokeWidth={1} shapeRendering="crispEdges" className="stroke-muted-foreground/50" />
          <path d={values.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ")} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" className={trend === "UP" ? "stroke-long" : trend === "DOWN" ? "stroke-short" : "stroke-brand"} />
          {range && <g data-testid="line-range" fontSize={10} textAnchor="end" className="fill-muted-foreground tabular-nums">
            <text data-hi={range.hi} x={W - 6} y={Math.min(hiY, midY - 7) + 3.5}>{priceText(range.hi)}</text>
            <text data-lo={range.lo} x={W - 6} y={Math.max(loY, midY + 7) + 3.5}>{priceText(range.lo)}</text>
          </g>}
          {<rect data-frame-outline x={1} y={1} width={W - 2} height={H - 2} rx={4} fill="none" strokeWidth={1} pointerEvents="none" className="stroke-chart-frame" />}
        </svg>
      )}
    </span>
  );
}

/** The top bar: closed (only the collapsed market read) until a top-quality setup is at its pullback or its entry fires; then it becomes the live call. */
function LiveCall({ fresh, top, row, market, onOpen, box }: {
  fresh: { symbol: string; dir: Dir | null; text: string; t: number; plan?: { stop: number | null; t1: number | null; t2: number | null } | null } | null;
  top: Ripe | null; row: Row | null; market: ReturnType<typeof marketRead>; live: boolean; onOpen: (symbol: string) => void; box: string;
}) {
  const [folded, setFolded] = useState(true);
  const toneClass = market?.tone === "UP" ? "text-long" : market?.tone === "DOWN" ? "text-short" : "text-ready";
  const marketWhy = market && <><p className="text-[13.5px]"><span className="font-bold">Why </span>{market.why}</p><p className="text-[13.5px]"><span className="font-bold">How to handle </span>{market.how}</p></>;
  const symbol = fresh?.symbol ?? top?.symbol ?? "";
  const long = (fresh?.dir ?? top?.dir) !== "SHORT";
  const l = top?.live ?? null;
  // What to look at, from where the price is against the pullback.
  const call = fresh
    ? { head: fresh.text, watch: `Entry ${clock(fresh.t)} ET · Stop ${money(fresh.plan?.stop)} · Target 1 ${money(fresh.plan?.t1)} · Runner target ${money(fresh.plan?.t2)}` }
    : !top ? null
    : top.status === "TAP" ? { head: `${top.symbol} — tapping the 8 EMA`, watch: `Watch for the ${long ? "first higher low" : "rejection wick"} at the 8 EMA $${money(l?.ema8)} — that candle is the entry, not the tap itself` }
    : { head: `${top.symbol} — at the pullback`, watch: l ? `Watch ${l.setup === "L" ? `the ${l.triggerName} retest` : "the 8 EMA tap"} at $${money(l.trigger)}: in on the ${long ? (l.setup === "L" ? "retest holding" : "first higher low") : (l.setup === "L" ? "retest rejecting" : "rejection wick")}${l.stop != null ? ` · Stop ≈ $${money(l.stop)}` : ""}${l.target != null ? ` · Target 1 ≈ $${money(l.target)}` : ""}` : row?.detail ?? "" };
  if (!call) {
    return market ? (
      <details aria-label="Market read" data-call="none" className={`grid gap-0.5 border-l-[6px] p-3 sm:px-4 ${box} ${market.tone === "UP" ? "border-l-long" : market.tone === "DOWN" ? "border-l-short" : "border-l-ready"}`}>
        <summary className={`cursor-pointer text-[17px] font-extrabold uppercase tracking-[0.18em] ${toneClass}`}>{market.title}</summary>
        {marketWhy}
      </details>
    ) : null;
  }
  return (
    <section aria-label="Live call" aria-live="polite" data-call={fresh ? "entry" : top?.status}
      className={`grid gap-1.5 rounded-lg p-3 text-background shadow-box sm:px-4 ${long ? "bg-long" : "bg-short"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[11.5px] font-extrabold uppercase tracking-[0.14em] opacity-90">{fresh ? "Enter now" : "Top setup now"}</span>
        {folded && <span className="text-[14px] font-bold">{symbol} · {long ? "Calls" : "Puts"}</span>}
        {market && <span className="ml-auto text-[12.5px] font-extrabold uppercase tracking-[0.16em]">{market.title}</span>}
        <Button type="button" variant="ghost" size="icon" aria-label={folded ? "Expand live banner" : "Fold live banner"} title={folded ? "Expand live banner" : "Fold live banner"} aria-expanded={!folded} aria-controls="live-call-details" onClick={() => setFolded(!folded)} className="size-7 shrink-0 text-background hover:bg-background/15 hover:text-background">
          {folded ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </Button>
      </div>
      <div id="live-call-details" hidden={folded}>
      <button type="button" onClick={() => onOpen(symbol)} className="grid gap-1 text-left" aria-label={`${call.head}. Open its chart`}>
        <span className="flex flex-wrap items-center gap-2">
          {!fresh && <span className="rounded-full bg-background px-2.5 py-0.5 text-[12.5px] font-extrabold uppercase tracking-wide text-foreground">{long ? "▲ Calls" : "▼ Puts"}</span>}
          <span className="text-[19px] font-extrabold leading-tight sm:text-[23px]">{call.head}</span>
          {!fresh && top && <span className="text-[15px] font-bold tabular-nums">${money(top.price)} <span className="text-[12.5px]">{pct(top.changePct)}</span></span>}
        </span>
        <span className="text-[14px] font-semibold">{call.watch}</span>
      </button>
      {market && (
        <details className="text-[13px] opacity-95">
          <summary className="cursor-pointer font-semibold">Market: {market.title.toLowerCase()} — why and how to handle</summary>
          {marketWhy}
        </details>
      )}
      </div>
    </section>
  );
}

/** One column of "What to trade today": what to do with the tickers in it. */
/** `rest`: the day's entries are over, so nothing more will arrive and the lane gives up its reserved room. */
function TradeLane({ title, hint, empty, lead = false, rest = false, children }: { title: string; hint: string; empty: string; lead?: boolean; rest?: boolean; children: ReactNode }) {
  const [page, setPage] = useState(0);
  const items = Children.toArray(children), count = items.length, per = ELLY_CONFIG.call.perLane;
  const pages = Math.max(1, Math.ceil(count / per)), at = Math.min(page, pages - 1), isEmpty = count === 0;
  return (
    <section aria-label={title} data-lane={title} className={`grid min-w-0 content-start gap-1.5 rounded-lg border-[1.5px] p-2 ${lead && count > 0 ? "border-brand" : "border-edge"}`}>
      <h3 className="grid gap-0.5 px-1">
        <span className="flex items-baseline gap-2"><span className={`whitespace-nowrap text-[13px] font-extrabold uppercase tracking-wide ${lead && count > 0 ? "text-brand" : ""}`}>{title}</span><span data-testid="lane-count" className="text-[13px] font-bold tabular-nums text-muted-foreground">{count}</span></span>
        <span className="truncate text-[11px] font-normal text-muted-foreground" title={hint}>{hint}</span>
      </h3>
      {/* Populated lanes keep their rows' room; an empty lane uses one short status instead of blank card slots. */}
      <div data-rest={rest || undefined} data-empty={isEmpty || undefined} className={`grid content-start gap-1.5 sm:grid-cols-2 md:grid-cols-1 ${isEmpty ? "min-h-[2.5rem]" : rest ? "" : "sm:min-h-[9.375rem] md:min-h-[27.125rem] lg:min-h-[19.125rem]"}`}>
        {count === 0 ? <p className="px-1 py-2 text-[12.5px] text-muted-foreground sm:col-span-2 md:col-span-1">{empty}</p> : items.slice(at * per, (at + 1) * per)}
      </div>
      {<nav aria-label={`${title} pages`} aria-hidden={pages < 2} className={`flex items-center justify-center gap-3 pt-1 ${pages > 1 ? "" : rest || isEmpty ? "hidden" : "invisible max-sm:hidden"}`}>
        <IconHint word="Previous page"><button type="button" aria-label={`Previous ${title} page`} className={ARROW} disabled={at === 0} onClick={() => setPage(at - 1)}><ChevronLeft aria-hidden className="size-5" strokeWidth={3} /></button></IconHint>
        <span role="status" className="text-xs tabular-nums text-muted-foreground">{at + 1} / {pages}</span>
        <IconHint word="Next page"><button type="button" aria-label={`Next ${title} page`} className={ARROW} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight aria-hidden className="size-5" strokeWidth={3} /></button></IconHint>
      </nav>}
    </section>
  );
}

const TRACK_WORD: Record<Verdict, string> = { CALLED: "Called live", LATE: "Late", SEEN: "Listed, no call", MISSED: "Missed", AWAY: "Page closed" };
const TRACK_HINT: Record<Verdict, string> = {
  CALLED: "The entry showed in Enter now (or as an early entry in Trend starting) while it could still be taken",
  LATE: "Only a later entry was called, or it first showed as too late to chase",
  SEEN: "Listed in Get ready or Trend starting, but its entry was never called",
  MISSED: "The page was open and never listed it",
  AWAY: "The page was not open when it fired, so it is not counted as missed",
};
const trackWord = (j: Judged) => `${TRACK_WORD[j.verdict]}${j.delayMin != null && j.verdict !== "MISSED" ? ` +${Math.round(j.delayMin)}m` : ""}`;

/** Tracking of a finished day: how many of its entries the lanes called live, with a tap to list only one kind, and the past days. */
function TrackBar({ rows, state, pick, onPick, history }: { rows: (Judged & { result: Caught["result"] })[]; state: "loading" | "none" | "ok"; pick: Verdict | null; onPick: (v: Verdict | null) => void; history: TrackDay[] }) {
  const t = tally(rows), share = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "—");
  const called = rows.filter((r) => r.verdict === "CALLED" && r.delayMin != null), delay = called.length ? called.reduce((sum, r) => sum + (r.delayMin ?? 0), 0) / called.length : null;
  return (
    <div data-testid="track-bar" data-state={state} className="grid gap-1.5 rounded-lg border-[1.5px] border-edge p-2 text-[12.5px]">
      {state !== "ok" ? <p className="px-1 text-muted-foreground">{state === "loading" ? "Checking what was called live…" : "Live calls were not recorded for this day. They are recorded while this page is open in market hours."}</p> : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="px-1 font-bold">Called live {t.CALLED} of {t.watched} <span className="font-normal text-muted-foreground">({share(t.CALLED, t.watched)}) · Target 1 winners {t.winnersCalled} of {t.winners}{delay != null ? ` · ${delay.toFixed(1)}m after the entry` : ""}</span></span>
          <span role="group" aria-label="List one kind of entry" className="ml-auto flex flex-wrap items-center gap-1.5">
            {VERDICTS.map((v) => (
              <Button key={v} type="button" variant="outline" size="sm" data-verdict={v} aria-pressed={pick === v} title={TRACK_HINT[v]} onClick={() => onPick(pick === v ? null : v)}
                className={`h-7 rounded-full px-2.5 text-[12px] font-semibold max-sm:h-9 max-sm:px-3 ${pick === v ? "border-brand bg-brand text-on-brand hover:bg-brand hover:text-on-brand" : "border-pill"}`}>{TRACK_WORD[v]} <span className="tabular-nums">{t[v]}</span></Button>
            ))}
          </span>
        </div>
      )}
      {history.length > 0 && (
        <details className="px-1">
          <summary className="cursor-pointer text-muted-foreground">Past days</summary>
          <div className="overflow-x-auto pt-1.5">
            <table data-testid="track-history" className="w-full min-w-[34rem] text-left tabular-nums">
              <thead className="text-muted-foreground"><tr>{["Day", "Entries", "Called live", "Late", "Listed, no call", "Missed", "Page closed", "T1 winners called", "Delay"].map((h) => <th key={h} className="py-0.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody>{history.map((d) => { const watched = d.entries - d.away; return (
                <tr key={d.day} className="border-t border-divider">
                  <td className="py-0.5 pr-3 font-bold">{d.day}</td><td className="pr-3">{d.entries}</td><td className="pr-3">{d.called} ({share(d.called, watched)})</td><td className="pr-3">{d.late}</td><td className="pr-3">{d.seen}</td><td className="pr-3">{d.missed}</td><td className="pr-3">{d.away}</td><td className="pr-3">{d.winnersCalled} of {d.winners}</td><td className="pr-3">{d.avgDelayMin != null ? `${d.avgDelayMin}m` : "—"}</td>
                </tr>); })}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

/** One ticker in a lane: side, the price that matters, and the one thing to watch. */
function LaneRow({ symbol, long, on, stage, right, line, sub, gates, early = false, trend = null, result, off = false, onOpen }: { symbol: string; trend?: TrendRead | null; long: boolean; on: boolean; stage: "ENTER" | "READY" | "TREND" | "TURN"; right: string; line: string; sub: string; gates?: Why["gates"]; early?: boolean; result?: Caught["result"]; off?: boolean; onOpen: () => void }) {
  return (
    <Button type="button" variant="outline" data-symbol={symbol} data-stage={stage} data-result={result} disabled={off} aria-pressed={on} onClick={onOpen}
      title={`${symbol} · ${line}${sub ? ` · ${sub}` : ""}`}
      className={`@container grid h-[4.5rem] md:max-lg:h-[6.5rem] min-w-0 content-center disabled:opacity-100 justify-stretch gap-0.5 overflow-hidden rounded-md border-[1.5px] border-l-[5px] px-2.5 py-1.5 text-left whitespace-normal ${long ? "border-l-long" : "border-l-short"} ${on ? "border-brand bg-muted" : "border-edge bg-chart-warm"}`}>
      {/* A narrow card drops the bubbles, then the side word, before any price is cut. */}
      <span className="flex h-5 min-w-0 items-center gap-1.5">
        <span className={`shrink-0 text-[16px] font-extrabold leading-none ${long ? "text-long" : "text-short"}`}>{symbol}</span>
        <span className="shrink-0 @max-[11rem]:hidden"><SideTag long={long} word={long ? "Calls" : "Puts"} /></span>
        {gates && <span className="shrink-0 @max-[16rem]:hidden"><GateBubbles gates={gates} long={long} /></span>}
        {early && <span title="Early: one of the two levels is broken so far" className="shrink-0 rounded-sm bg-brand px-1 text-[10px] font-extrabold uppercase leading-4 tracking-wide text-on-brand @max-[15rem]:hidden">Early</span>}
        {trend && <span data-testid="trend-tag" data-grade={trend.grade} title={`Trend read ${trend.score} of ${trend.of}: ${trend.checks.map((c) => `${c.ok == null ? "–" : c.ok ? "✓" : "✗"} ${c.label} (${c.detail})`).join(" · ")}`}
          className={`shrink-0 rounded-sm px-1 text-[10px] font-extrabold uppercase leading-4 tracking-wide @max-[13rem]:hidden ${trend.grade === "STRONG" ? "bg-foreground text-background" : trend.grade === "GOOD" ? "border border-edge text-foreground" : trend.grade === "PLAIN" ? "border border-edge text-muted-foreground" : "border border-short text-short"}`}>{trend.grade === "AGAINST" ? "Against day" : `Trend ${trend.score}/${trend.of}`}</span>}
        <span className="ml-auto shrink-0 text-[12px] font-bold tabular-nums text-muted-foreground">{right}</span>
      </span>
      <span className={`h-[18px] truncate md:max-lg:h-9 md:max-lg:line-clamp-2 md:max-lg:whitespace-normal text-[12.5px] font-bold leading-[18px] tabular-nums ${stage === "TURN" ? "text-muted-foreground" : ""}`}>{line}</span>
      <span className={`h-4 truncate md:max-lg:h-8 md:max-lg:line-clamp-2 md:max-lg:whitespace-normal text-[11.5px] leading-4 tabular-nums ${result === "T1" ? "font-bold text-long" : result === "STOP" ? "font-bold text-short" : "text-muted-foreground"}`}>{sub}</span>
    </Button>
  );
}

/** One of the day's setups to trade: the side, what to do now, the three prices, and how much lines up. */
function BestCard({ n, row, r, why, chart, sinceOpen, on, onOpen }: { n: number; row: Row; r: Ripe; why: Why; chart: string; sinceOpen: number | null; on: boolean; onOpen: () => void }) {
  const strength = why.strength, typeLabel = SETUP_TYPES.find(([key]) => key === why.type)?.[1] ?? "";
  const long = row.dir !== "SHORT", tone = long ? "text-long" : "text-short", l = r.live;
  const bought = row.kind === "BUY";
  const cells: [string, string][] = bought
    ? row.detail.split(" · ").map((part): [string, string] => { const at = part.lastIndexOf(" $"); return [part.slice(0, at), part.slice(at + 1)]; })
    : l ? [[l.setup === "L" ? `${l.triggerName} retest` : "8 EMA tap", `$${money(l.trigger)}`], ["Stop ≈", l.stop == null ? "—" : `$${money(l.stop)}`], ["Target 1 ≈", l.target == null ? "—" : `$${money(l.target)}`]]
    : r.pick ? [[`Yesterday's ${long ? "high" : "low"}`, `$${money(r.pick.level)}`], ["Beyond it", `${Math.abs(r.pick.thruPct).toFixed(1)}%`], ["Score", String(r.pick.score)]] : [];
  const facts = [`Gap ${pct(r.gapPct)}`, sinceOpen == null ? "" : `Since open ${pct(sinceOpen)}`, l ? `${Math.abs(l.fromEmaPct).toFixed(1)}% from 8 EMA` : "", capOf(r.symbol) === "SMALL" ? "Small cap" : ""].filter(Boolean);
  return (
    <li className={`relative flex min-w-0 flex-col rounded-lg border-[1.5px] border-l-[5px] shadow-box ${long ? "border-l-long" : "border-l-short"} ${on ? "border-brand bg-muted" : "border-edge bg-chart-warm"}`}>
      <button type="button" onClick={onOpen} aria-pressed={on} data-kind={row.kind} data-strength={strength.score} data-type={why.type} aria-label={`${row.symbol}: ${long ? "calls" : "puts"}, ${row.word}. Open its chart`}
        className="grid w-full flex-1 content-start gap-2 p-3 pb-2 text-left">
        <span className="flex items-center gap-2">
          <span className="text-[11.5px] font-bold tabular-nums text-muted-foreground">#{n}</span>
          <span className={`text-[20px] font-extrabold leading-none ${tone}`}>{row.symbol}</span>
          <SideTag long={long} word={long ? "Calls" : "Puts"} />
          <span className="ml-auto text-right leading-tight tabular-nums">
            <span className="block text-[15px] font-bold">${money(row.price)}</span>
            <span className={`block text-[12px] font-semibold ${r.changePct >= 0 ? "text-long" : "text-short"}`}>{pct(r.changePct)}</span>
          </span>
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={`text-[15px] font-bold leading-tight ${bought || row.kind === "NOW" ? tone : ""}`}>{row.word}</span>
          <span className="flex shrink-0 items-center gap-1" title={strength.checks.map((c) => `${c.ok ? "✓" : "–"} ${c.label}`).join("\n")}>
            {strength.checks.map((c) => <span key={c.label} aria-hidden className={`size-2 rounded-full ${c.ok ? (long ? "bg-long" : "bg-short") : "bg-divider"}`} />)}
            <span className="ml-0.5 text-[11.5px] font-bold tabular-nums text-muted-foreground">{strength.score}/{strength.of}</span>
          </span>
        </span>
        {cells.length > 0 && (
          <span className="grid min-h-[46px] grid-cols-3 gap-1.5">
            {cells.map(([label, value]) => (
              <span key={label} className="min-w-0 rounded-md bg-muted px-2 py-1">
                <span className="block truncate text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">{label}</span>
                <span className="block truncate text-[14px] font-bold tabular-nums">{value}</span>
              </span>
            ))}
          </span>
        )}
        <span className="line-clamp-2 min-h-[36px] text-[12px] leading-[18px] tabular-nums text-muted-foreground"><span className="font-bold text-foreground">{typeLabel}</span> · {facts.join(" · ")}</span>
      </button>
      <details name="elly-why" className="group border-t border-border px-3 py-2 text-[12px]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
          <span>Why it qualifies</span>
          <span className="tabular-nums">{why.gates.filter((g) => g.ok).length}/{why.gates.length} gates · {strength.score}/{strength.of} lined up <span aria-hidden className="inline-block transition-transform group-open:rotate-180">▾</span></span>
        </summary>
        {/* Opens over the page below, so every card keeps the same size. */}
        <div className="absolute inset-x-0 top-full z-20 mt-1 grid gap-2 rounded-lg border-[1.5px] border-edge bg-card p-3 leading-snug shadow-box">
          <p className="font-semibold">{why.reason}</p>
          {chart && <p><span aria-hidden className={tone}>✓</span> <span className="font-semibold">Confirmed on the chart</span> <span className="text-muted-foreground">— {chart}</span></p>}
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Gates (must pass)</p>
            <ul className="grid gap-0.5">
              {why.gates.map((g) => <li key={g.label} className="grid grid-cols-[1em_minmax(0,1fr)] gap-1.5"><span aria-hidden className={g.ok ? tone : "text-muted-foreground"}>{g.ok ? "✓" : "✕"}</span><span><span className="font-semibold">{g.label}</span> <span className="tabular-nums text-muted-foreground">— {g.detail}</span><span className="sr-only">{g.ok ? " (passes)" : " (fails)"}</span></span></li>)}
            </ul>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Strength (ranks the list)</p>
            <ul className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              {strength.checks.map((c) => <li key={c.label} className={c.ok ? "font-semibold" : "text-muted-foreground"}><span aria-hidden className={c.ok ? tone : ""}>{c.ok ? "✓" : "–"}</span> {c.label}<span className="sr-only">{c.ok ? " (yes)" : " (no)"}</span></li>)}
            </ul>
          </div>
        </div>
      </details>
    </li>
  );
}

/** Today's regular-session 10-minute candles, drawn at the box's real size so they stay tall and sharp. */
function LevelsChart({ a, extra, dark, bg: pickedBg, onBg }: { a: Analysis; extra?: Analysis["alerts"]; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  // The invert icon: the chart upside down on black, candle colours swapped, bright averages (the same switch as Combined).
  const [invert, flipInvert] = useChartInvert("ellyd.invert");
  const bg = invert ? INVERT_BG : pickedBg;
  const { toneCls, surface } = chartBackground(bg);
  const outlined = invert || outlinedCandles(dark, bg);
  const [W, setW] = useState(900);
  // The page can leave the chart a fraction of a screen pixel off the grid (1.5px borders above it), which
  // smears every candle edge. `nudge` shifts the drawing back onto whole screen pixels.
  const [nudge, setNudge] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const fit = () => {
      setW(Math.max(1, Math.floor(el.clientWidth)));
      const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const off = (v: number) => Math.round((Math.round(v * dpr) / dpr - v) * 1000) / 1000;
      const x = off(r.left + window.scrollX), y = off(r.top + window.scrollY);
      setNudge((n) => (n.x === x && n.y === y ? n : { x, y }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(document.body);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
  // iPad layout: a little shorter, so the call above and the whole chart share one screen.
  const ipad = useIpadMode().on;
  const upright = useBelow(IPAD_PORTRAIT_MAX);
  const H = ipad ? (upright ? 480 : 360) : W < 640 ? 520 : 720, padR = 48, padY = 16, padL = W < 640 ? 10 : 16;
  const bars = a.candles;
  // The chart starts locked on the whole day; unlocking allows zoom and pan inside today's candles only.
  const [zoomOn, setZoomOn] = useState(false);
  const [zoom, setZoom] = useState<{ vp: ChartView; def: ChartView } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; vp: ChartView; stretch: number | null } | null>(null);
  // Phones: two fingers zoom the unlocked chart about the point between them.
  const pinch = usePinch<{ vp: ChartView; anchor: number }>();
  // Unlocked, the price scale on the right stretches or squeezes the candles' height (drag it up or down).
  const [stretch, setStretch] = useState(1);
  useEffect(() => { setZoom(null); setStretch(1); }, [a.symbol]);
  const lines = [
    { p: a.levels.PDH, label: "PDH", cls: "stroke-ema-21 fill-ema-21", dash: "" },
    { p: a.levels.PDL, label: "PDL", cls: "stroke-ema-21 fill-ema-21", dash: "" },
    { p: a.levels.PMH, label: "PMH", cls: "stroke-short fill-short", dash: "" },
    { p: a.levels.PML, label: "PML", cls: "stroke-short fill-short", dash: "" },
    ...(a.plan ? [{ p: a.plan.stop, label: "Stop", cls: "stroke-short fill-short", dash: "6 4" }] : []),
  ].filter((l): l is { p: number; label: string; cls: string; dash: string } => l.p != null);
  // Candles share the full width: wide early in the day, narrowing as the session fills in.
  // Use the chart width for the whole session, with just one spare candle slot.
  const slots = Math.max(12, bars.length + 1);
  const def: ChartView = { startIndex: 0, endIndex: slots - 1 };
  const view = zoom ? followView(zoom.vp, zoom.def, def) : def;
  const zoomed = !isDefaultView(view, def);
  const seen = zoomed ? bars.filter((_, i) => i >= Math.floor(view.startIndex) && i <= Math.ceil(view.endIndex)) : bars;
  const dayHigh = bars.length ? Math.max(...bars.map((b) => b.h)) : 0, dayLow = bars.length ? Math.min(...bars.map((b) => b.l)) : 0;
  // The price scale follows the candles in view, so a zoomed stretch fills the height too.
  const hod = seen.length ? Math.max(...seen.map((b) => b.h)) : dayHigh, lod = seen.length ? Math.min(...seen.map((b) => b.l)) : dayLow;
  // The price scale hugs the candles so they fill the height; only a level right beside today's range
  // widens it. Far-off levels do not widen the scale, and the moving lines are clipped at the edge.
  const reach = (hod - lod) * 0.2 || hod * 0.001 || 1;
  const near = lines.filter((l) => l.p <= hod + reach && l.p >= lod - reach);
  const all = [hod, lod, ...near.map((l) => l.p)];
  const room = (Math.max(...all) - Math.min(...all)) * 0.10;
  const [lo, hi] = stretchRange(Math.min(...all) - room, Math.max(...all) + room, stretch);
  const y = (p: number) => padY + invertY(invert, lo, hi, p) * (H - 2 * padY);
  const step = (W - padR - padL) / (view.endIndex - view.startIndex + 1), body = Math.min(18, Math.max(3, step * 0.56));
  // `padL` keeps the first candle off the box edge. Bodies are an odd number of pixels wide so the 1px wick sits dead centre.
  const half = Math.max(1, Math.round((body - 1) / 2));
  const x = (i: number) => padL + (i - view.startIndex + 0.5) * step;
  const path = (value: (b: Analysis["candles"][number]) => number | null) => {
    let d = "", pen = false;
    bars.forEach((b, i) => { const v = value(b); if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `; pen = true; });
    return d;
  };
  const last = bars[bars.length - 1];
  // Scale tags: the four levels only (the stop keeps its dashed line, no tag).
  const labels = near.filter((l) => l.label !== "Stop").map((l) => ({ label: l.label, at: y(l.p), cls: l.cls })).sort((p, q) => p.at - q.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 17) labels[i]!.at = labels[i - 1]!.at + 17;
  const hi_i = bars.findIndex((b) => b.h === dayHigh), lo_i = bars.findIndex((b) => b.l === dayLow);
  // Today's entries, each on the 10-minute candle it fired in.
  // `extra`: the early pass's entries, drawn only while the core rules have none of their own to show.
  const entries = [...a.alerts, ...(extra ?? [])].flatMap((al) => {
    const i = al.kind === "TRIGGER" && al.plan ? bars.findIndex((b) => b.t === Math.floor(al.t / 600) * 600) : -1;
    return i >= 0 && al.plan ? [{ i, id: al.id, t: al.t, plan: al.plan }] : [];
  });
  // Calls sit under their candle pointing up, puts above it pointing down; labels of entries close together are stacked.
  const marks: { id: string; up: boolean; s: number; cx: number; tip: number; ly: number; entry: number; at: string; anchor: "start" | "middle" | "end" }[] = [];
  for (const e of entries) {
    const up = e.plan.dir === "LONG", b = bars[e.i]!, cx = x(e.i), s = up ? 1 : -1;
    const tip = up ? Math.min(H - 40, Math.max(y(b.l), y(b.h)) + 5) : Math.max(40, Math.min(y(b.l), y(b.h)) - 5);
    let ly = tip + s * 14 + (up ? 9 : 0);
    for (const m of marks) if (Math.abs(m.cx - cx) < 130 && Math.abs(m.ly - ly) < 14) ly = m.ly + s * 14;
    marks.push({ id: e.id, up, s, cx, tip, ly, entry: e.plan.entry, at: clock(e.t), anchor: cx < 70 ? "start" : cx > W - padR - 70 ? "end" : "middle" });
  }
  const move = (next: ChartView) => { const vp = clampView(next, def); setZoom(isDefaultView(vp, def) ? null : { vp, def }); };
  const span = view.endIndex - view.startIndex;
  // Wheel zoom needs a non-passive listener (React's onWheel cannot stop the page scrolling).
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  onWheel.current = (e) => {
    if (!zoomOn || !svgRef.current) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    const px = e.clientX - svgRef.current.getBoundingClientRect().left;
    if (px >= W - padR) { setStretch((f) => clampStretch(f * Math.exp(-e.deltaY * unit * 0.0015))); return; }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { move(panView(view, def, (e.deltaX * unit) / step)); return; }
    const anchor = view.startIndex + (e.clientX - svgRef.current.getBoundingClientRect().left - padL) / step - 0.5;
    move(zoomView(view, def, Math.exp(-e.deltaY * unit * 0.0015), anchor));
  };
  const drawn = bars.length >= 2;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => onWheel.current(e);
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, [drawn]);
  // The newest price tag stays on the chart even when a zoomed stretch does not reach that price.
  const tagY = last ? Math.max(11, Math.min(H - 11, y(last.c))) : 0;
  const priceTicks = computePriceTicks({ min: lo, max: hi, span: hi - lo }, Math.floor(H / 65))
    .filter((p) => Math.abs(y(p) - tagY) > 20 && labels.every((l) => Math.abs(y(p) - l.at) > 18));
  const tool = "h-8 min-w-8 rounded-full border border-border bg-muted px-3 text-[13px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-40";
  const clip = `elly-clip-${a.symbol.replace(/[^A-Z0-9]/g, "")}`;
  return (
    <div ref={holder} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 pb-2">
      {bars.length < 2 || !last ? <p style={{ height: H, ...surface }} className={`grid place-items-center rounded-md border border-chart-frame bg-chart-surface shadow-elly-chart p-6 text-center text-[13.5px] text-muted-foreground ${toneCls}`}>The chart starts once the 09:30 ET session has two 10-minute candles.</p> : (
      <svg ref={svgRef} data-inverted={invert || undefined} width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ ...surface, ...(invert ? INVERT_LINES : null), position: "relative", left: nudge.x, top: nudge.y, touchAction: zoomOn ? "pan-y" : undefined }}
        onPointerDown={(e) => { if (!zoomOn || e.button > 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); const left = e.currentTarget.getBoundingClientRect().left; if (pinch.down(e, (midX) => ({ vp: view, anchor: view.startIndex + (midX - left - padL) / step - 0.5 }))) { drag.current = null; return; } const onScale = e.clientX - e.currentTarget.getBoundingClientRect().left >= W - padR; drag.current = { x: e.clientX, y: e.clientY, vp: view, stretch: onScale ? stretch : null }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => { const d = drag.current, two = pinch.move(e); if (two) { if (zoomOn) move(zoomView(two.start.vp, def, two.factor, two.start.anchor)); return; } if (!zoomOn || !d) return; if (d.stretch != null) setStretch(clampStretch(d.stretch * Math.exp((d.y - e.clientY) * 0.006))); else move(panView(d.vp, def, -(e.clientX - d.x) / step)); }}
        onPointerUp={(e) => { pinch.up(e); drag.current = null; }} onPointerCancel={(e) => { pinch.up(e); drag.current = null; }}
        className={`block select-none rounded-md shadow-elly-chart ${zoomOn ? "cursor-grab active:cursor-grabbing" : ""} bg-chart-surface ${toneCls}`} role="img" aria-label={`${a.symbol} 10-minute candles for today's regular session with PDH, PDL, PMH, PML, the 8 EMA, the 21 EMA, VWAP and today's entries`}>
        <defs><clipPath id={clip}><rect x={0} y={0} width={W - padR} height={H} /></clipPath></defs>
        {near.map((l) => <line key={l.label} data-level={l.label} x1={0} x2={l.label === "Stop" ? W - padR : W} y1={Math.round(y(l.p))} y2={Math.round(y(l.p))} strokeWidth={2} strokeDasharray={l.dash} shapeRendering="crispEdges" className={l.cls} />)}
        <g clipPath={`url(#${clip})`}>
        {bars.map((b, i) => {
          const bx = Math.round(x(i)) - half, by = Math.round(Math.min(y(b.o), y(b.c))), bw = half * 2 + 1;
          const bh = Math.max(outlined ? 3 : 2, Math.round(Math.abs(y(b.o) - y(b.c))));
          return (
            <g key={b.t} shapeRendering="crispEdges" className={invert ? (b.c >= b.o ? INVERT_CANDLE.up : INVERT_CANDLE.down) : b.c >= b.o ? "stroke-long fill-long" : "stroke-short fill-short"} style={invert ? invertEdge(b.c >= b.o) : undefined}>
              <rect x={Math.round(x(i))} y={Math.round(Math.min(y(b.h), y(b.l)))} width={1} height={Math.max(1, Math.abs(Math.round(y(b.l)) - Math.round(y(b.h))))} stroke="none" className={outlined ? "fill-candle-edge" : undefined} />
              <rect x={bx} y={by} width={bw} height={bh} stroke="none" className={outlined ? "fill-candle-edge" : undefined} data-edge={outlined || undefined} />
              {outlined && <rect x={bx + 1} y={by + 1} width={bw - 2} height={bh - 2} stroke="none" />}
            </g>
          );
        })}
        <g clipPath={`url(#${clip})`} fill="none" strokeLinejoin="round" strokeLinecap="round" shapeRendering="geometricPrecision">
          <path d={path((b) => b.vwap)} strokeWidth={1.5} strokeDasharray="7 5" className="stroke-vwap" />
          <path d={path((b) => b.e21)} strokeWidth={1.5} className="stroke-ema-21" />
          <path d={path((b) => b.e8)} strokeWidth={2} className="stroke-ema-8" />
        </g>
        <text x={x(hi_i)} y={invert ? Math.min(H - 2, y(dayHigh) + 13) : Math.max(10, y(dayHigh) - 5)} textAnchor="middle" className="fill-muted-foreground text-[10px] font-bold">HOD</text>
        <text x={x(lo_i)} y={invert ? Math.max(10, y(dayLow) - 5) : Math.min(H - 2, y(dayLow) + 13)} textAnchor="middle" className="fill-muted-foreground text-[10px] font-bold">LOD</text>
        {marks.map((m) => (
          <g key={m.id} data-entry={m.up ? "LONG" : "SHORT"} className={m.up ? "fill-long stroke-long" : "fill-short stroke-short"}>
            <circle cx={m.cx} cy={y(m.entry)} r={4.5} strokeWidth={2} className="fill-chart-surface" />
            <path d={`M${m.cx},${m.tip} l-6,${m.s * 10} h12 z`} stroke="none" />
            <text x={m.cx} y={m.ly} textAnchor={m.anchor} strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className="stroke-chart-surface text-[11px] font-bold tabular-nums">{m.up ? "Calls" : "Puts"} {money(m.entry)} · {m.at}</text>
          </g>
        ))}
        </g>
        {priceTicks.map((p) => <text key={p} data-price-tick x={W - 4} y={y(p) + 3} textAnchor="end" className="fill-muted-foreground text-[9px] font-medium tabular-nums">{money(p)}</text>)}
        {labels.map((l) => <g key={l.label}><rect x={W - padR + 1} y={l.at - 8} width={padR - 2} height={16} rx={2} className={l.cls.replace(/stroke-\S+\s*/, "")} /><text x={W - padR / 2} y={l.at + 3} textAnchor="middle" className="fill-white text-[9.5px] font-bold tabular-nums">{l.label}</text></g>)}
        {x(bars.length - 1) < W - padR && y(last.c) === tagY && <line x1={Math.max(0, x(bars.length - 1))} x2={W - padR} y1={tagY} y2={tagY} strokeWidth={1} strokeDasharray="1 3" className="stroke-foreground" />}
        <rect data-price-pill x={W - padR - 5} y={tagY - 9} width={padR + 3} height={18} rx={9} className="fill-foreground" />
        <text x={W - padR / 2 - 3.5} y={tagY + 3.5} textAnchor="middle" className="fill-background text-[8.5px] font-bold tabular-nums">{money(last.c)}</text>
        <rect data-frame x={0.5} y={0.5} width={W - 1} height={H - 1} rx={4} fill="none" strokeWidth={1} pointerEvents="none" className="stroke-chart-frame" />
        {zoomOn && <rect data-testid="price-scale" x={W - padR} y={0} width={padR} height={H} fill="transparent" style={{ touchAction: "none" }} className="cursor-ns-resize" onDoubleClick={() => setStretch(1)}><title>Drag up or down to change the chart's height · double-click to reset</title></rect>}
      </svg>
      )}
      {(
        <div role="group" aria-label={`${a.symbol} chart zoom and pan`} className="flex flex-wrap items-center gap-1">
          <button type="button" disabled={!drawn} aria-pressed={zoomOn} title={zoomOn ? "Lock the chart where it is" : "Unlock to zoom and pan this chart"} onClick={() => setZoomOn((on) => !on)} className={`${tool} ${zoomOn ? "border-brand bg-brand text-on-brand hover:text-on-brand" : ""}`}>{zoomOn ? "Zoom on" : "Zoom locked"}</button>
          <ChartBackgroundPicker value={bg} onChange={onBg} toolClass={tool} />
          <ChartInvertButton on={invert} onToggle={flipInvert} toolClass={`${tool} w-8 px-0!`} />
          {zoomOn && <>
            <button type="button" className={tool} aria-label="Move chart earlier" title="Earlier" disabled={!zoomed || view.startIndex <= def.startIndex + 1e-6} onClick={() => move(panView(view, def, -Math.max(1, span * 0.25)))}>‹</button>
            <button type="button" className={tool} aria-label="Zoom chart out" title="Zoom out" disabled={span >= maxViewSpan(def) - 1e-6} onClick={() => move(zoomView(view, def, 1 / 1.5))}>−</button>
            <button type="button" className={tool} aria-label="Zoom chart in" title="Zoom in" disabled={span <= Math.min(def.endIndex, MIN_VIEW_BARS - 1) + 1e-6} onClick={() => move(zoomView(view, def, 1.5))}>+</button>
            <button type="button" className={tool} aria-label="Move chart later" title="Later" disabled={!zoomed || view.endIndex >= def.endIndex - 1e-6} onClick={() => move(panView(view, def, Math.max(1, span * 0.25)))}>›</button>
            <span className="ml-1 text-[12px] font-semibold text-muted-foreground">Drag the price scale ↕ for height</span>
          </>}
          {(zoomed || stretch !== 1) && <button type="button" className={tool} aria-label="Reset chart to the whole day" title="Back to the whole day" onClick={() => { setZoom(null); setStretch(1); }}>Reset</button>}
        </div>
      )}
      <p data-testid="chart-legend" tabIndex={0} aria-label="Chart legend, scroll horizontally for all labels" className="flex flex-nowrap gap-x-3 overflow-x-auto whitespace-nowrap pb-1 text-[11.5px] font-semibold text-muted-foreground [&>span]:shrink-0">
        <span><span className="text-ema-8">▬</span> 8 EMA</span><span><span className="text-ema-21">▬</span> 21 EMA</span><span><span className="text-vwap">┅</span> VWAP</span><span><span className="text-ema-21">━</span> PDH / PDL</span><span><span className="text-short">━</span> PMH</span><span><span className="text-short">━</span> PML</span><span><span className="text-long">▲</span> calls entry</span><span><span className="text-short">▼</span> puts entry</span><span>10m · 09:30–16:00 ET</span>
      </p>
    </div>
  );
}
