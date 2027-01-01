import { IconHint } from "@/components/trio/IconHint";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { TickerIcon } from "@/components/TickerIcon";
import { ChevronDown, ChevronUp, FlipVertical2, Clock3, Layers, Star, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { crossStore, DRAW_COLORS, isDrawing, MAX_DRAWINGS, type Drawing, type DrawTool } from "@/lib/chart-cross";
import { DEFAULT_CHART_BG, outlinedCandles, type ChartBgId } from "@/lib/chart-bg";
import { BackToTop, BriefNotice, IpadToggle, PageMenu, PageSelect, SideTag, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { useIpadMode } from "@/lib/ipad-mode";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TimeframePicker, type TimeframeFavoriteProps } from "@/components/trio/TimeframePicker";
import { EMPTY_TIMEFRAME_FAVORITES, loadCombinedChartPrefs, saveCombinedChartPrefs, toggleTimeframeFavorite, type CombinedChartPrefs, type TimeframeFavorites } from "@/lib/combined-chart-prefs";
import { LevelRings } from "@/components/trio/LevelRings";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ringSetup, setupRingRead, waitingRead, type RingSetup } from "@/lib/combined-setup-rings";
import { TrioChart, type ChartLevel } from "@/components/trio/TrioChart";
import { combinedMarketStatus } from "@/lib/combined-market-status";
import { dataDate } from "@/lib/data-date";
import { onPriceHeal } from "@/lib/data-heartbeat";
import { ELLY_CONFIG } from "@/lib/elly/config";
import { loadDaily, loadFiveMinute } from "@/lib/elly/data";
import { foldTick, useLiveTicks, type Tick } from "@/lib/live-ticks";
import { clock, et, type EBar } from "@/lib/elly/engine";
import { customMarketSymbol } from "@/lib/market-symbol";
import { loadFiveMinute as loadMonth, loadHalfHour, loadHourly } from "@/lib/potter/data";
import { POTTER_CONFIG } from "@/lib/potter/config";
import { cleanBars, withHalfHours, type Bar } from "@/lib/potter/engine";
import { useIsMobile } from "@/hooks/use-mobile";
import { loadZoneHistory } from "@/lib/zones-data";
import { COMBINED_ZONES_DEFAULT, combinedZonesOff, loadZonePrefs, saveZonePrefs } from "@/lib/zone-prefs";
import type { ZBar } from "@/lib/zones";
import { BreakBars } from "@/components/BreakBars";
import { bringTickerFirst, toggleWatchStar, addCombinedTicker, combinedCardSizes, candleClosesIn, cleanSizes, combinedGroupRead, dayRead, ellyView, focusedLean, focusedLevelLights, focusedView, INITIAL_SIZES, potterView, sizeWord, sortCombinedTickers, type ChartLean, type CombinedSort, type Levels, type Panel, type Sizes } from "@/lib/trio";

const TITLE = "Combined — Focused, EllyD and Potter side by side";
const DESCRIPTION = "One ticker on three charts at once: the Focused chart, the EllyD chart and the Potter box chart, each on the candle size you pick.";

export const Route = createFileRoute("/_authenticated/foelydpot")({
  validateSearch: z.object({ sort: z.string().default("added").catch("added") }),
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
  component: TrioPage,
});

const WATCH_KEY = "foelydpot.watch", PICK_KEY = "foelydpot.picked", SIZE_KEY = "foelydpot.sizes", OPEN_KEY = "foelydpot.open", TAB_KEY = "foelydpot.tab", ZONES_KEY = "foelydpot.zonesOn", BG_KEY = "foelydpot.chartBg", CROSS_KEY = "foelydpot.cross", FAV_KEY = "foelydpot.favs", INVERT_KEY = "foelydpot.invert", DRAW_KEY = "foelydpot.drawings", DRAW_COLOR_KEY = "foelydpot.drawColor";
/** Inverted charts are drawn on the picker's black. */
const INVERT_BG: ChartBgId = "slate";
const PANELS: { panel: Panel; name: string }[] = [{ panel: "focused", name: "Focused" }, { panel: "elly", name: "EllyD" }, { panel: "potter", name: "Potter" }];
const ALL_OPEN: Panel[] = PANELS.map((p) => p.panel);
/** Chart height by how many share the line (fewer open = bigger), and on a phone, where one shows at a time. */
const CHART_H: Record<number, number> = { 1: 760, 2: 700, 3: 640 }, PHONE_H = 520;
/** With a single ticker on the page its charts grow into the screen below them instead of leaving it empty. */
const ROOMY_MAX = 1100, ROOMY_CHROME = 430;
const roomyHeight = (base: number, tickers: number, winH: number) => (tickers === 1 && winH ? Math.min(ROOMY_MAX, Math.max(base, winH - ROOMY_CHROME)) : base);
/** iPad workspace keeps complete comparisons; CSS stacks the charts upright. */
const IPAD_H = 350;
const COLS: Record<number, string> = { 1: "", 2: "md:grid-cols-2", 3: "md:grid-cols-3" };
const isPanel = (v: unknown): v is Panel => ALL_OPEN.includes(v as Panel);
const NO_DRAWINGS: Drawing[] = [];
const START_LIST = ["SPY"], MAX_LIST = 30, LIVE_MS = 10_000;
/** Lines of charts open at once: each one pulls live prices. */
const MAX_ROWS = MAX_LIST;
/** Starred tickers kept in the WL watchlist, on screen or not: ten, and an eleventh replaces the oldest (the user's number). */
const MAX_FAVS = 10;
/** Shows one more ticker; past the limit the one picked longest ago makes room. */
const pickMore = (now: string[], name: string, limit: number) => [...now.filter((s) => s !== name), name].slice(-limit);
/** What a ticker's chip at the top says: price, the day's change and which way each open chart leans. */
type RowRead = { price: number; pct: number | null; levels: Levels; leans: (ChartLean & { note: string })[] };
const MARKET_TONE = { long: "text-long", ready: "text-ready", short: "text-short" };
const LEAN_DOT = { long: "bg-long text-background", short: "bg-short text-background", wait: "bg-muted-foreground/20 text-muted-foreground" };
const change = (pct: number | null) => (pct == null ? null : <span className={pct >= 0 ? "text-long" : "text-short"}>{pct >= 0 ? "▲" : "▼"}{Math.abs(pct).toFixed(2)}%</span>);
type Feed = { symbol: string; five: EBar[]; daily: EBar[]; month: Bar[]; at: number };
const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
/** Each open line of charts listens for its ticker's newest price (one shared download for the page). */
const tickListeners = new Map<string, Set<(tick: Tick) => void>>();
function onTick(symbol: string, fn: (tick: Tick) => void): () => void {
  const set = tickListeners.get(symbol) ?? new Set();
  tickListeners.set(symbol, set.add(fn));
  return () => { set.delete(fn); };
}
const sendTicks = (ticks: Map<string, Tick>) => { for (const [sym, tick] of ticks) for (const fn of tickListeners.get(sym) ?? []) fn(tick); };
const isMarketLive = () => { const n = et(Date.now() / 1000); return n.dow >= 1 && n.dow <= 5 && n.min >= ELLY_CONFIG.pmStart && n.min < ELLY_CONFIG.close; };
const read = (key: string): unknown => { try { return JSON.parse(window.localStorage.getItem(key) ?? "null"); } catch { return null; } };
const save = (key: string, value: unknown) => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ } };
const chip = (on: boolean, compact = false) => `rounded-full ${compact ? "min-w-0 px-1 text-[12px]" : "px-2.5 text-[12.5px]"} py-1 font-semibold tabular-nums ${on ? "bg-brand text-on-brand" : "bg-muted text-muted-foreground hover:text-foreground"}`;

function TrioPage() {
  const { sort: sortParam } = Route.useSearch();
  const navigate = Route.useNavigate();
  const sort: CombinedSort = sortParam === "leading" ? "leading" : "added";
  const changeSort = (next: CombinedSort) => { void navigate({ search: (prev) => ({ ...prev, sort: next }), replace: true }); };
  const [dark, toggleTheme] = usePageTheme();
  const [list, setList] = useState<string[]>(START_LIST);
  // Every picked ticker gets a line of three charts of its own.
  const [picked, setPicked] = useState<string[]>(START_LIST);
  const [front, setFront] = useState<string | null>(null);
  const [sizes, setSizes] = useState<Sizes>(INITIAL_SIZES);
  const [individual, setIndividual] = useState(false);
  const [cardSizes, setCardSizes] = useState<Record<string, Sizes>>({});
  const [capped, setCapped] = useState(true);
  const rowLimit = capped ? 5 : MAX_ROWS;
  const flipIndividual = () => {
    if (!individual) setCardSizes(Object.fromEntries(list.map((s) => [s, { ...sizes }])));
    setIndividual(!individual);
  };
  const flipCap = () => {
    if (!capped) {
      const keep = list.slice(0, 5);
      setList(keep);
      setPicked((now) => now.filter((s) => keep.includes(s)));
    }
    setCapped(!capped);
  };
  const [timeFavorites, setTimeFavorites] = useState<TimeframeFavorites>(EMPTY_TIMEFRAME_FAVORITES);
  const [favoritesReady, setFavoritesReady] = useState(false);
  const prefsRef = useRef<CombinedChartPrefs>({ favorites: EMPTY_TIMEFRAME_FAVORITES, sizes: INITIAL_SIZES, background: DEFAULT_CHART_BG });
  const pendingBackground = useRef<ChartBgId | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [draft, setDraft] = useState("");
  const [controlsOpen, setControlsOpen] = useState(true);
  const [notice, setNotice] = useState("");
  const [stamps, setStamps] = useState<Record<string, { t: number; at: number }>>({});
  const [ready, setReady] = useState(false);
  const prefsCache = useQueryClient();
  const prefsQuery = useQuery({ queryKey: ["combined-chart-prefs"], queryFn: loadCombinedChartPrefs, enabled: ready, retry: 1 });
  const prefsMutation = useMutation({ mutationFn: (prefs: CombinedChartPrefs) => {
    const next = saveQueue.current.catch(() => undefined).then(() => saveCombinedChartPrefs(prefs));
    saveQueue.current = next;
    return next;
  }, onSuccess: (_data, prefs) => prefsCache.setQueryData(["combined-chart-prefs"], prefs), onError: () => setNotice("Your chart preferences could not be saved. Try again.") });
  useEffect(() => {
    if (!prefsQuery.isSuccess || favoritesReady) return;
    const saved = prefsQuery.data ?? { favorites: EMPTY_TIMEFRAME_FAVORITES, sizes, background: DEFAULT_CHART_BG };
    const prefs = { ...saved, background: pendingBackground.current ?? saved.background };
    prefsRef.current = prefs;
    setTimeFavorites(prefs.favorites);
    setSizes(prefs.sizes);
    setChartBg(prefs.background);
    setFavoritesReady(true);
    if (pendingBackground.current !== null) {
      pendingBackground.current = null;
      prefsMutation.mutate(prefs);
    }
  }, [prefsQuery.isSuccess, prefsQuery.data, favoritesReady, sizes]);
  useEffect(() => { if (prefsQuery.isError) setNotice("Your saved chart preferences could not be loaded. Refresh to try again."); }, [prefsQuery.isError]);
  // Charts left open (all three to begin with); on a phone one chart shows at a time, picked by tab.
  const [open, setOpen] = useState<Panel[]>(ALL_OPEN);
  const [tab, setTab] = useState<Panel>("focused");
  // Zones default on here only; the marked preference list keeps explicitly disabled tickers.
  const [zonesOn, setZonesOn] = useState<string[]>([]);
  // The zones choice follows the account: the saved list replaces this device's once, then every change is saved.
  const zonesSaved = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    const key = JSON.stringify([...zonesOn].sort());
    if (zonesSaved.current == null) {
      zonesSaved.current = "";
      void loadZonePrefs("combined").then((saved) => {
        if (saved) { const off = combinedZonesOff(saved); zonesSaved.current = JSON.stringify([...off].sort()); setZonesOn(off); }
        else if (zonesOn.length) { zonesSaved.current = key; void saveZonePrefs("combined", [COMBINED_ZONES_DEFAULT, ...zonesOn]).catch(() => undefined); }
        else zonesSaved.current = key;
      }).catch(() => { zonesSaved.current = null; });
      return;
    }
    if (zonesSaved.current === "" || zonesSaved.current === key) return;
    zonesSaved.current = key;
    void saveZonePrefs("combined", [COMBINED_ZONES_DEFAULT, ...zonesOn]).catch(() => undefined);
  }, [ready, zonesOn]);
  const flipZones = useCallback((name: string) => setZonesOn((on) => (on.includes(name) ? on.filter((s) => s !== name) : [...on, name])), []);
  const [chartBg, setChartBg] = useState<ChartBgId>(DEFAULT_CHART_BG);
  const changeBackground = (background: ChartBgId) => {
    setChartBg(background);
    if (!favoritesReady) { pendingBackground.current = background; return; }
    prefsRef.current = { ...prefsRef.current, background };
    prefsMutation.mutate(prefsRef.current);
  };
  const [reads, setReads] = useState<Record<string, RowRead>>({});
  const onRead = useCallback((name: string, r: RowRead | null) => setReads((old) => { const was = old[name]; if (r ? !!was && JSON.stringify(was) === JSON.stringify(r) : !was) return old; const next = { ...old }; if (r) next[name] = r; else delete next[name]; return next; }), []);
  const phone = useIsMobile();
  const ipad = useIpadMode().on;
  // Only phones use chart tabs; iPad keeps every selected strategy accessible.
  const single = phone && !ipad;
  // The mouse icon by the bulb: one switch for the page, marking the mouse's spot on a ticker's other charts.
  const [crossOn, setCrossOn] = useState(false);
  const flipCross = useCallback(() => setCrossOn((on) => !on), []);
  // Mirrors start off on every visit; switches only change this visit, never a saved preference.
  const [mirror, setMirror] = useState<string[]>([]);
  const flipMirror = useCallback((name: string) => setMirror((on) => (on.includes(name) ? on.filter((s) => s !== name) : [...on, name])), []);
  // The invert icon: every chart upside down on black, candle colours swapped.
  const [invert, setInvert] = useState(false);
  const flipInvert = useCallback(() => setInvert((on) => !on), []);
  // Drawings (rays and rectangles) per ticker, the tool in hand and its colour.
  const [draws, setDraws] = useState<Record<string, Drawing[]>>({});
  const [tool, setTool] = useState<DrawTool | null>(null);
  const [drawColor, setDrawColor] = useState<string>(DRAW_COLORS[0]);
  // The one drawing picked by a click (ids are unique across tickers): the bin and the colour row act on it alone.
  const [pickedDraw, setPickedDraw] = useState<string | null>(null);
  const editDraws = useCallback((name: string, edit: (now: Drawing[]) => Drawing[]) => setDraws((all) => ({ ...all, [name]: edit(all[name] ?? []).slice(-MAX_DRAWINGS) })), []);
  // Starred tickers lead the watchlist, for quick access.
  const [favs, setFavs] = useState<string[]>([]);
  const [wlOpen, setWlOpen] = useState(false);
  // The watchlist stays on one line: a crowded line drops the prices, then the lean dots, before it scrolls.
  const chipsRef = useRef<HTMLUListElement>(null);
  const [chipsW, setChipsW] = useState(0);
  const [fit, setFit] = useState({ key: "", level: 0 });
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setChipsW(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const names = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((s): s is string => typeof s === "string" && customMarketSymbol.safeParse(s).success);
    const saved = names(read(WATCH_KEY)).slice(0, 5), use = saved.length ? saved : START_LIST;
    const was = names(read(PICK_KEY)).filter((s) => use.includes(s)).slice(0, 5);
    setList(use);
    setPicked(was.length ? was : [use[0]!]);
    setSizes(cleanSizes(read(SIZE_KEY)));
    const wasOpen = read(OPEN_KEY), keep = Array.isArray(wasOpen) ? ALL_OPEN.filter((p) => wasOpen.includes(p)) : [];
    if (keep.length) setOpen(keep);
    // Kept whole, also for tickers off this device's list: the choice is shared with the account.
    setZonesOn(combinedZonesOff(read(ZONES_KEY)));
    const wasTab = read(TAB_KEY);
    if (isPanel(wasTab)) setTab(wasTab);
    setCrossOn(read(CROSS_KEY) === true);
    setInvert(read(INVERT_KEY) === true);
    const wasColor = read(DRAW_COLOR_KEY);
    if ((DRAW_COLORS as readonly unknown[]).includes(wasColor)) setDrawColor(wasColor as string);
    const wasDraws = read(DRAW_KEY);
    if (wasDraws && typeof wasDraws === "object") setDraws(Object.fromEntries(Object.entries(wasDraws as Record<string, unknown>).filter(([k]) => use.includes(k)).map(([k, v]) => [k, (Array.isArray(v) ? v : []).filter(isDrawing).slice(-MAX_DRAWINGS)])));
    setFavs(names(read(FAV_KEY)).slice(-MAX_FAVS));
    setReady(true);
  }, []);
  useEffect(() => { if (ready) { save(WATCH_KEY, list); save(PICK_KEY, picked); save(SIZE_KEY, sizes); save(OPEN_KEY, open); save(TAB_KEY, tab); save(ZONES_KEY, [COMBINED_ZONES_DEFAULT, ...zonesOn]); save(BG_KEY, chartBg); save(CROSS_KEY, crossOn); save(FAV_KEY, favs); save(INVERT_KEY, invert); save(DRAW_KEY, draws); save(DRAW_COLOR_KEY, drawColor); } }, [ready, list, picked, sizes, open, tab, zonesOn, chartBg, crossOn, favs, invert, draws, drawColor]);

  // `given`: a ticker picked from the WL watchlist instead of typed.
  const add = (given?: string) => {
    const name = (given ?? draft).trim().toUpperCase();
    if (!name) return;
    if (!customMarketSymbol.safeParse(name).success) { setNotice(`"${name}" is not a ticker.`); return; }
    if (!capped && !list.includes(name) && list.length >= MAX_LIST) { setNotice(`The watchlist holds ${MAX_LIST} tickers.`); return; }
    setNotice("");
    // The newest ticker leads: its charts open at the top of the page, and the ticker that led moves to second.
    const next = addCombinedTicker(list, name, capped, shown[0] ?? null);
    setList(next);
    setFront(name);
    setPicked((now) => pickMore(now.filter((s) => next.includes(s)), name, rowLimit));
    if (given == null) setDraft("");
  };
  const remove = (name: string) => {
    const next = list.filter((s) => s !== name), left = picked.filter((s) => s !== name);
    setList(next);
    setDraws((all) => { const { [name]: _gone, ...rest } = all; return rest; });
    setPicked(left.length ? left : next.slice(0, 1));
  };
  const toggle = (name: string) => {
    setPicked((now) => now.includes(name) ? now : pickMore(now, name, rowLimit));
    setFront(name);
  };
  const onFeed = useCallback((symbol: string, t: number, at: number) => setStamps((old) => (old[symbol]?.t === t && old[symbol]?.at === at ? old : { ...old, [symbol]: { t, at } })), []);
  // The last open chart cannot be closed.
  const flip = useCallback((panel: Panel) => setOpen((now) => (now.includes(panel) ? (now.length > 1 ? now.filter((p) => p !== panel) : now) : ALL_OPEN.filter((p) => p === panel || now.includes(p)))), []);
  const visible = single ? [tab] : open;
  const changeSizes = (next: Sizes) => {
    setSizes(next);
    setCardSizes({});
    if (favoritesReady) { prefsRef.current = { ...prefsRef.current, sizes: next }; prefsMutation.mutate(prefsRef.current); }
  };
  const setSize = (panel: Panel, m: number) => changeSizes({ ...sizes, [panel]: m });
  const onFavorite = (panel: Panel, minutes: number) => {
    if (!favoritesReady) return;
    const favorites = toggleTimeframeFavorite(prefsRef.current.favorites, panel, minutes);
    prefsRef.current = { ...prefsRef.current, favorites };
    setTimeFavorites(favorites);
    prefsMutation.mutate(prefsRef.current);
  };
  const [winH, setWinH] = useState(0);
  useEffect(() => { const read = () => setWinH(window.innerHeight); read(); window.addEventListener("resize", read); return () => window.removeEventListener("resize", read); }, []);
  const shown = bringTickerFirst(sortCombinedTickers(list.filter((s) => picked.includes(s)), reads, sort), front), have = shown.flatMap((s) => (stamps[s] ? [stamps[s]] : []));
  const group = combinedGroupRead(shown, reads);
  useLiveTicks(shown, sendTicks);
  const chips = sortCombinedTickers([...list.filter((s) => favs.includes(s)), ...list.filter((s) => !favs.includes(s))], reads, sort);
  const fitKey = `${chipsW}:${chips.join()}:${shown.map((s) => `${money(reads[s]?.price).length}${reads[s]?.leans.length ?? 0}`).join()}`;
  const tight = fit.key === fitKey ? fit.level : 0;
  useLayoutEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth + 1 && tight < 2) setFit({ key: fitKey, level: tight + 1 });
    else if (fit.key !== fitKey) setFit({ key: fitKey, level: tight });
  }, [fitKey, tight, fit.key]);
  const date = have.length ? dataDate(have.map((x) => x.t), Math.max(...have.map((x) => x.at))) : null;

  return (
    <div className={`combined-page min-h-dvh bg-background text-foreground ${ipad ? "ipad-workspace" : ""}`}>
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="foelydpot" />
        <div className="order-last flex min-w-0 basis-full flex-wrap items-center gap-x-5 gap-y-2 lg:order-none lg:flex-1 lg:basis-0">
          <LiveStatus at={have.length ? Math.max(...have.map((x) => x.at)) : 0} />
          <p data-testid="data-date" className="min-w-0 flex-1 basis-full text-[12px] font-semibold text-muted-foreground sm:basis-0 sm:text-[12.5px]">{date ? date.text.replace(/ · all 1 tickers verified on that date/, "") : "Loading prices…"}</p>
        </div>
        <PageMenu><IpadToggle /><ThemeBulb dark={dark} onToggle={toggleTheme} /></PageMenu>
      </header>
      <BriefNotice text={notice} />

      <main className="mx-auto grid min-w-0 max-w-[1440px]">
        <Collapsible asChild open={controlsOpen} onOpenChange={setControlsOpen}>
        <section aria-label="Tickers" className="relative grid min-w-0 gap-2 rounded-lg border border-edge bg-card p-2.5 pr-12 shadow-box sm:gap-2.5 sm:p-3 sm:pr-12">
          <h1 className="sr-only">Combined: Focused, EllyD and Potter charts side by side</h1>
          <IconHint word="Fold"><CollapsibleTrigger aria-label={controlsOpen ? "Collapse ticker controls" : "Expand ticker controls"} className="absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-full bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand sm:right-2 sm:top-2">
            {controlsOpen ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
          </CollapsibleTrigger></IconHint>
          {!controlsOpen && <ul aria-label="Selected tickers" className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto py-0.5">
            {chips.filter((s) => picked.includes(s)).slice(0, 3).map((s) => {
              const r = reads[s];
              return <li key={s} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] border-brand bg-background px-2 py-[3px] text-[13.5px] font-bold tabular-nums">
                <button type="button" aria-label={`Bring ${s} charts to top`} onClick={() => toggle(s)} className="flex items-center gap-1.5"><TickerIcon symbol={s} /><span>{s}</span></button>
                {r && <><span>{money(r.price)}</span>{change(r.pct)}<span className="hidden sm:inline-flex"><BreakBars price={r.price} levels={r.levels} small /></span></>}
              </li>;
            })}
          </ul>}
          <CollapsibleContent forceMount className={controlsOpen ? "min-w-0" : "hidden"}>
          {/* The whole bar is one line: add, the watchlist (each shown ticker with its price and the three charts' leans), which charts, candle size. */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <form onSubmit={(e) => { e.preventDefault(); add(); }} role="search" className="flex min-w-0 flex-1 basis-full gap-1.5 sm:w-48 sm:flex-none xl:w-56">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a ticker" aria-label="Add a ticker" autoCapitalize="characters" className="min-w-0 flex-1 rounded-full border border-pill bg-background px-3.5 py-1.5 text-[14px] text-foreground" />
              <button type="submit" className="rounded-full bg-foreground px-4 py-1.5 text-[13.5px] font-semibold text-background">Add</button>
            </form>
            <div className="-mr-9 flex min-w-0 flex-1 basis-full items-center gap-1.5 md:order-last">
            <ul aria-label="Watchlist" title={`Tap a ticker to bring its charts to the top · ${shown.length} of up to ${rowLimit} shown · bars: green fills toward a break of yesterday's high, red toward a break of yesterday's low; a dot = broken`} ref={chipsRef} data-tight={tight} className="flex min-w-0 gap-1.5 overflow-x-auto pb-0.5">
              {chips.map((s) => {
                const on = picked.includes(s), r = on ? reads[s] : undefined, fav = favs.includes(s);
                return (
                  <li key={s} data-read={on ? s : undefined} className={`flex shrink-0 items-center rounded-full border-[1.5px] ${on ? "border-brand bg-background text-foreground" : "border-transparent bg-muted text-muted-foreground"}`}>
                    <IconHint word="Favourite"><button type="button" aria-pressed={fav} aria-label={fav ? `Remove ${s} from favourites` : `Save ${s} as a favourite`} onClick={() => setFavs((f) => toggleWatchStar(f, s, MAX_FAVS))} className={`relative grid size-6 place-items-center rounded-full after:absolute after:-inset-1.5 after:content-[''] pointer-coarse:after:-inset-2.5 ${fav ? "text-brand" : "opacity-50 hover:opacity-100"}`}><Star className="size-3.5" aria-hidden {...(fav ? { fill: "currentColor" } : {})} /></button></IconHint>
                    <button type="button" aria-pressed={on} onClick={() => toggle(s)} title={`Bring ${s} charts to top`} className="flex flex-1 items-center gap-1.5 whitespace-nowrap py-[3px] pr-1 text-[13.5px] font-bold tabular-nums">
                      <TickerIcon symbol={s} /><span>{s}</span>
                      {r && <>{tight < 1 && <span>{money(r.price)}</span>}{change(r.pct)}</>}
                      {r && tight < 2 && <BreakBars price={r.price} levels={r.levels} small />}
                    </button>
                    <IconHint word="Remove"><button type="button" aria-label={`Remove ${s} charts`} disabled={list.length < 2} onClick={() => remove(s)} className="relative grid size-6 place-items-center rounded-full after:absolute after:-inset-1.5 after:content-[''] pointer-coarse:after:-inset-2.5 opacity-70 hover:opacity-100 disabled:opacity-25"><X className="size-3.5" aria-hidden /></button></IconHint>
                  </li>
                );
              })}
            </ul>
            {/* WL: every starred ticker, kept even after it leaves the five on screen. The button opens a line of them inside this box. */}
            <IconHint word="Watchlist"><button type="button" aria-expanded={wlOpen} aria-controls="combined-wl" aria-label={`Watchlist: ${favs.length} starred ${favs.length === 1 ? "ticker" : "tickers"}`} onClick={() => setWlOpen(!wlOpen)} className={`inline-flex h-8 shrink-0 items-center gap-0.5 rounded-full border-[1.5px] pl-2.5 pr-1.5 text-[12.5px] font-extrabold ${wlOpen ? "border-brand bg-brand text-on-brand" : "border-pill bg-background text-foreground hover:border-brand"}`}>
              WL<ChevronDown className={`size-4 transition-transform ${wlOpen ? "rotate-180" : ""}`} aria-hidden />
            </button></IconHint>
            </div>
            {wlOpen && <div id="combined-wl" className="flex min-w-0 basis-full flex-wrap items-center gap-1.5 border-t border-divider pt-2 md:order-last">
              {favs.length === 0 ? <p className="text-[13px] text-muted-foreground">Star a ticker above to save it here.</p>
                : <ul aria-label="Starred tickers" className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {favs.map((s) => (
                    <li key={s} className="flex items-center rounded-full border border-pill bg-background">
                      <button type="button" onClick={() => { if (list.includes(s)) toggle(s); else add(s); }} title={list.includes(s) ? `Bring ${s} charts to top` : `Open ${s} charts on top`} className="flex items-center gap-1.5 py-[3px] pl-1.5 pr-1 text-[13.5px] font-bold">
                        <TickerIcon symbol={s} /><span>{s}</span>
                      </button>
                      <button type="button" aria-label={`Remove ${s} from the watchlist`} title="Remove" onClick={() => setFavs((f) => f.filter((x) => x !== s))} className="relative grid size-6 place-items-center rounded-full after:absolute after:-inset-1.5 after:content-[''] pointer-coarse:after:-inset-2.5 text-muted-foreground hover:text-foreground"><X className="size-3.5" aria-hidden /></button>
                    </li>
                  ))}
                </ul>}
            </div>}
            <div role="group" aria-label="Charts shown" className="hidden items-center gap-1 md:flex">
              <span className="mr-1 text-[12.5px] font-semibold text-muted-foreground">Charts</span>
              {PANELS.map(({ panel, name }) => <button key={panel} type="button" aria-pressed={open.includes(panel)} disabled={open.length === 1 && open[0] === panel} title={open.includes(panel) ? `Close the ${name} chart` : `Open the ${name} chart`} onClick={() => flip(panel)} className={chip(open.includes(panel))}>{name}</button>)}
            </div>
            <div role="status" aria-label="Group market read" className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] font-semibold">
              <span className="text-muted-foreground">Group</span>
              {group.priced ? <>
                <span className="whitespace-nowrap">{group.up} up · {group.down} down{group.flat ? ` · ${group.flat} flat` : ""}</span>
                {group.leader && <span className="whitespace-nowrap">Leader {group.leader.symbol} {change(group.leader.pct)}</span>}
                {group.weakest && group.weakest.symbol !== group.leader?.symbol && <span className="whitespace-nowrap">Weakest {group.weakest.symbol} {change(group.weakest.pct)}</span>}
              </> : <span className="text-muted-foreground">Loading prices…</span>}
            </div>
            <div role="group" aria-label="Sort ticker cards" className="flex items-center">
              <button type="button" aria-label="Sort by leading" aria-pressed={sort === "leading"} title="Biggest daily percentage gain first; off keeps added order" onClick={() => changeSort(sort === "leading" ? "added" : "leading")} className={chip(sort === "leading")}>Leading</button>
            </div>
          </div>
          </CollapsibleContent>
        </section>
        </Collapsible>

        {/* Phones: one chart at a time, switched here; the bar stays in reach while scrolling. */}
        <div role="tablist" aria-label="Chart" className={`sticky top-0 z-10 -mx-4 grid grid-cols-3 gap-1 border-b border-edge bg-background px-4 py-1.5 ${single && !phone ? "" : "md:hidden"}`}>
          {PANELS.map(({ panel, name }) => <button key={panel} type="button" role="tab" aria-selected={tab === panel} onClick={() => setTab(panel)} className={`rounded-full py-2 text-[14px] font-bold ${tab === panel ? "bg-brand text-on-brand" : "bg-muted text-muted-foreground"}`}>{name}</button>)}
        </div>

        {shown.map((s) => <TickerRow lead={s === front} timeFavorites={timeFavorites} onFavorite={onFavorite} favoritesReady={favoritesReady} key={s} symbol={s} dark={dark} sizes={combinedCardSizes(sizes, individual, cardSizes[s])} individual={individual} onIndividual={flipIndividual} capped={capped} onCap={flipCap} visible={visible} height={phone ? PHONE_H : ipad ? IPAD_H : roomyHeight(CHART_H[visible.length] ?? 520, shown.length, winH)} onClose={single || visible.length < 2 ? undefined : flip} zonesOn={!zonesOn.includes(s)} onZones={flipZones} mirror={mirror.includes(s)} onMirror={flipMirror} bg={invert ? INVERT_BG : chartBg} mirrorBg={invert ? chartBg : INVERT_BG} onBg={changeBackground} crossOn={crossOn} onCross={flipCross} invert={invert} onInvert={flipInvert} tool={tool} onTool={setTool} drawColor={drawColor} onDrawColor={setDrawColor} drawings={draws[s] ?? NO_DRAWINGS} onDraws={editDraws} pickedDraw={pickedDraw} onPickDraw={setPickedDraw} onRead={onRead} onSize={(panel, m) => { if (individual) setCardSizes((now) => ({ ...now, [s]: { ...(now[s] ?? sizes), [panel]: m } })); else setSize(panel, m); }} onNotice={setNotice} onFeed={onFeed} />)}
      </main>
      <BackToTop />
    </div>
  );
}

/** One ticker's line: its three charts, fed by its own prices. */
function TickerRow({ lead, timeFavorites, onFavorite, favoritesReady, symbol, dark, sizes, individual, onIndividual, capped, onCap, visible, height, onClose, zonesOn, onZones, mirror, onMirror, bg: topBg, mirrorBg, onBg, crossOn, onCross, invert, onInvert, tool, onTool, drawColor, onDrawColor, drawings, onDraws, pickedDraw, onPickDraw, onRead, onSize: setSize, onNotice: setNotice, onFeed }: { /** Just brought to the top: fades in where it lands; the page never scrolls. */ lead: boolean; individual: boolean; onIndividual: () => void; capped: boolean; onCap: () => void; timeFavorites: TimeframeFavorites; onFavorite: TimeframeFavoriteProps["onFavorite"]; favoritesReady: boolean; symbol: string; dark: boolean; /** This line's own zones switch. */ zonesOn: boolean; onZones: (symbol: string) => void; /** The mirror switch: the same charts again underneath, the other way up, on `mirrorBg`. */ mirror: boolean; onMirror: (symbol: string) => void; mirrorBg: ChartBgId; /** The bulb's chart background, one for every chart. */ bg: ChartBgId; onBg: (id: ChartBgId) => void; /** The page's shared-pointer switch. */ crossOn: boolean; onCross: () => void; /** The page's invert switch. */ invert: boolean; onInvert: () => void; /** Drawing: the tool in hand, its colour and this ticker's drawings. */ tool: DrawTool | null; onTool: (tool: DrawTool | null) => void; drawColor: string; onDrawColor: (color: string) => void; drawings: Drawing[]; onDraws: (symbol: string, edit: (now: Drawing[]) => Drawing[]) => void; pickedDraw: string | null; onPickDraw: (id: string | null) => void; onRead: (symbol: string, read: RowRead | null) => void; sizes: Sizes; /** Charts drawn on this line, in page order. */ visible: Panel[]; height: number; onClose: ((panel: Panel) => void) | undefined; onSize: (panel: Panel, m: number) => void; onNotice: (text: string) => void; onFeed: (symbol: string, t: number, at: number) => void }) {
  const [mine, setFeed] = useState<Feed | null>(null);
  // This ticker's shared pointer: the mouse on one of its charts is marked on its others.
  const pointer = useMemo(crossStore, []);
  useEffect(() => { if (!crossOn) pointer.set(null); }, [crossOn, pointer]);
  const cross = (id: Panel) => ({ on: crossOn, onToggle: onCross, store: pointer, id });
  const draw = {
    tool, onTool, items: drawings, picked: pickedDraw, onPick: onPickDraw,
    // The colour row sets the next drawing's colour, and recolours the picked drawing when it is this ticker's.
    color: drawings.find((d) => d.id === pickedDraw)?.color ?? drawColor,
    onColor: (c: string) => { onDrawColor(c); if (pickedDraw) onDraws(symbol, (now) => now.map((d) => (d.id === pickedDraw ? { ...d, color: c } : d))); },
    onAdd: (d: Drawing) => onDraws(symbol, (now) => [...now, d]),
    // One drawing at a time: nothing else on the ticker is touched.
    onRemove: (id: string) => { onDraws(symbol, (now) => now.filter((d) => d.id !== id)); if (id === pickedDraw) onPickDraw(null); },
  };
  const [loading, setLoading] = useState(true);
  // Prices: at once, then every ten seconds while the market trades (the 5-minute feed is live; history is kept ten minutes).
  useEffect(() => {
    let off = false;
    const pull = async () => {
      try {
        const [five, daily, month] = await Promise.all([loadFiveMinute(symbol), loadDaily(symbol).catch(() => [] as EBar[]), loadMonth(symbol).catch(() => [] as Bar[])]);
        if (off) return;
        const at = Date.now();
        setFeed({ symbol, five, daily, month, at });
        onFeed(symbol, five.at(-1)?.t ?? 0, at);
      } catch {
        if (!off) setNotice(`Prices for ${symbol} could not be loaded.`);
      } finally { if (!off) setLoading(false); }
    };
    void pull();
    const timer = window.setInterval(() => { if (isMarketLive()) void pull(); }, LIVE_MS);
    // Between pulls the newest price moves the forming candle every few seconds (all three charts read these bars).
    const untick = onTick(symbol, (tick) => setFeed((f) => { if (!f || f.symbol !== symbol) return f; const five = foldTick(f.five, tick, 300, f.at); return five === f.five ? f : { ...f, five: five as EBar[] }; }));
    // Self-heal: a feed the heartbeat repaired is read again at once.
    const unheal = onPriceHeal((d) => { if (d.symbol === symbol) void pull(); });
    return () => { off = true; window.clearInterval(timer); unheal(); untick(); };
  }, [symbol, onFeed, setNotice]);

  // The 1, 2 and 4-hour charts read the Potter page's own history (a year of hourly bars), asked for only while it is picked.
  const [hours, setHours] = useState<Bar[] | null>(null);
  const sees = (panel: Panel) => visible.includes(panel), showElly = sees("elly"), showPotter = sees("potter");
  const wantHours = showPotter && sizes.potter >= 60;
  useEffect(() => {
    if (!wantHours) return;
    let off = false;
    const pull = () => Promise.all([loadHourly(symbol), loadHalfHour(symbol).catch(() => [] as Bar[])])
      .then(([coarse, fine]) => { if (!off) setHours(withHalfHours(coarse, fine)); })
      .catch(() => { if (!off) setNotice(`The hourly history for ${symbol} could not be loaded.`); });
    void pull();
    const timer = window.setInterval(() => { if (isMarketLive()) void pull(); }, 60_000);
    const unheal = onPriceHeal((d) => { if (d.symbol === symbol) void pull(); });
    return () => { off = true; window.clearInterval(timer); unheal(); };
  }, [symbol, wantHours, setNotice]);
  // Sixty days of 15-minute candles for the Focused chart's older zones: past sessions, asked for once.
  const [zoneHist, setZoneHist] = useState<ZBar[]>([]);
  useEffect(() => {
    let off = false;
    setZoneHist([]);
    void loadZoneHistory(symbol).then((bars) => { if (!off) setZoneHist(bars); });
    return () => { off = true; };
  }, [symbol]);
  const focused = useMemo(() => (mine ? focusedView(mine.five, mine.daily, sizes.focused, zoneHist, mine.at / 1000) : null), [mine, sizes.focused, zoneHist]);
  useEffect(() => () => onRead(symbol, null), [symbol, onRead]);
  // The decision rings need EllyD's same plan even when a phone shows another chart.
  const ipad = useIpadMode().on;
  const elly = useMemo(() => (mine ? ellyView(mine.symbol, mine.five, mine.daily, sizes.elly) : null), [mine, sizes.elly]);
  const potter = useMemo(() => {
    if (!mine || !showPotter) return null;
    // A month of 5-minute bars for the box, with the live feed's newest bars on the end.
    const from = mine.five[0]?.t ?? Infinity;
    const recent = cleanBars([...mine.month.filter((b) => b.t < from), ...mine.five]);
    if (sizes.potter < 60) return potterView(mine.symbol, recent, sizes.potter, mine.at / 1000);
    if (!hours) return null;
    const start = recent[0]?.t ?? Infinity;
    return potterView(mine.symbol, recent, sizes.potter, mine.at / 1000, [...hours.filter((b) => b.t < start), ...recent]);
  }, [mine, sizes.potter, hours, showPotter]);
  const waiting = loading && !mine ? `Loading ${symbol}…` : "";
  const potterWait = waiting || (wantHours && !hours ? `Loading ${sizeWord(sizes.potter)} history…` : "");

  const levelLines = (lv: Levels, pm: [string, string], pd: string): ChartLevel[] => ([
    { p: lv.PDH, label: "PDH", cls: pd }, { p: lv.PDL, label: "PDL", cls: pd }, { p: lv.PMH, label: "PMH", cls: pm[0] }, { p: lv.PML, label: "PML", cls: pm[1] },
  ] as { p: number | null; label: string; cls: string }[]).filter((l): l is ChartLevel => l.p != null);
  const side = (price: number | null, level: number | null, name: string) => (price == null || level == null ? null : `${price >= level ? "above" : "below"} ${name}`);

  const sig = potter?.signal, box = potter?.box;
  // The open candle is drawn last so every size moves with each price pull; the box and the setup come from closed candles.
  const shown = potter ? [...potter.bars.slice(potter.from), ...(potter.forming ? [potter.forming] : [])] : [];
  const ellyRead = elly ? `${elly.a.dir === "LONG" ? "Calls · " : elly.a.dir === "SHORT" ? "Puts · " : ""}${elly.a.reason}` : waiting;
  const earlyBox = potter?.state === "BOX" && box && Math.min(box.topTouches, box.floorTouches) < POTTER_CONFIG.minContactsPerSide;
  const potterRead = earlyBox && !potter?.past ? `Early box · unproven walls${sig ? ` · ${sig.status === "TRIGGERED" ? "Fired" : sig.status === "READY" ? "Ready" : "Watch"} ${sig.dir} · trigger ${money(sig.trigger)}` : " · no setup"}` : !potter ? potterWait : sig ? `${sig.status === "TRIGGERED" ? "Fired" : sig.status === "READY" ? "Ready" : "Watch"} · ${sig.dir} · ${sig.setup} · trigger ${money(sig.trigger)}` : box && potter.state === "BOX" && !potter.past ? `Box · price ${potter.price == null ? "at" : potter.price > box.top ? "above the box" : potter.price < box.floor ? "below the box" : potter.price >= box.cb ? "above cost basis" : "below cost basis"}, no setup` : box && potter.past ? `Last ${box.kind === "BOX" ? "box" : "range"} · price ${potter.price == null ? "at it" : potter.price > box.top ? "above it" : potter.price < box.floor ? "below it" : "back inside it"}, no setup` : potter.state === "RANGE" ? "Range, not a box yet" : potter.state === "VOID" ? "Box punched through, levels only" : "No box at this candle size";
  // Which way each open chart leans, from its own read: shown on the ticker's chip at the top and summed up beside its name.
  const day = useMemo(() => (focused ? dayRead(focused) : null), [focused]);
  const leans: RowRead["leans"] = [
    ...(sees("focused") && focused ? [{ name: "Focused", lean: focusedLean(focused.price, focused.levels), note: day?.where || "no levels yet" }] : []),
    ...(showElly && elly ? [{ name: "EllyD", lean: elly.a.dir === "LONG" ? "long" as const : elly.a.dir === "SHORT" ? "short" as const : null, note: ellyRead }] : []),
    ...(showPotter && potter ? [{ name: "Potter", lean: sig ? (sig.dir === "Long" ? "long" as const : "short" as const) : null, note: potterRead }] : []),
  ];
  const leanKey = JSON.stringify(leans);
  useEffect(() => { onRead(symbol, day && focused ? { price: day.price, pct: day.pct, levels: focused.levels, leans: JSON.parse(leanKey) as RowRead["leans"] } : null); }, [symbol, day, focused, leanKey, onRead]);
  return (
    <section aria-label={`${symbol} charts`} data-ticker={symbol} className={`grid gap-2 [overflow-anchor:none] ${lead ? "animate-in fade-in duration-500 motion-reduce:animate-none" : ""}`}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0 px-1 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <h2 className="flex min-w-0 items-center gap-2 text-[16px] font-bold leading-6 tracking-tight"><TickerIcon symbol={symbol} /><span className="flex min-w-0 flex-1 items-baseline"><span className="min-w-0 flex-1 truncate">{symbol} <span className="tabular-nums text-muted-foreground">{money(focused?.price ?? potter?.price)}</span></span>{day?.pct != null && <span data-testid="ticker-day-change" className="ml-2 shrink-0 whitespace-nowrap text-[15px] tabular-nums">{change(day.pct)}</span>}</span></h2>
        {focused?.price != null && <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1"><LevelRings setup={ringSetup(elly?.a ?? null, sig ?? null)} session={focused.day} waiting={waitingRead(elly?.a ?? null)} /></div>}
        <div className="col-start-2 row-start-1 ml-auto flex shrink-0 items-center gap-1 sm:col-start-3">
          <IconHint word="Individual"><button type="button" aria-label="Individual card timeframes" aria-pressed={individual} onClick={onIndividual} className={`grid size-7 shrink-0 place-items-center rounded-full ${individual ? "bg-brand text-on-brand" : "text-muted-foreground hover:bg-muted"}`}><Clock3 className="size-4" aria-hidden /></button></IconHint>
          <IconHint word="Limit"><button type="button" aria-label="Limit to five tickers" aria-pressed={capped} onClick={onCap} className={`relative grid size-7 shrink-0 place-items-center rounded-full ${capped ? "bg-brand text-on-brand" : "text-muted-foreground hover:bg-muted"}`}><Layers className="size-4" aria-hidden /><span aria-hidden className="absolute bottom-0 right-0 text-[9px] font-bold leading-none">5</span></button></IconHint>
        <IconHint word="Mirror"><button type="button" role="switch" aria-checked={mirror} aria-label={`Mirror the ${symbol} charts`} onClick={() => onMirror(symbol)} className="col-start-2 row-start-1 -mr-1 ml-auto flex shrink-0 items-center gap-1.5 rounded-full py-1 pl-2 text-[13px] font-bold text-muted-foreground hover:text-foreground sm:col-start-3">
          <FlipVertical2 className="size-[15px]" aria-hidden /><span className="max-[399px]:hidden">Mirror</span>
          <span aria-hidden className={`relative block h-5 w-9 rounded-full border transition-colors ${mirror ? "border-brand bg-brand" : "border-border bg-muted"}`}><span className={`absolute top-1/2 block size-3.5 -translate-y-1/2 rounded-full transition-[left] ${mirror ? "left-[18px] bg-on-brand" : "left-0.5 bg-muted-foreground"}`} /></span>
        </button></IconHint>
        </div>
      </div>
      {ipad && focused?.price != null && <IpadCall setup={ringSetup(elly?.a ?? null, sig ?? null)} />}
      {(mirror ? [false, true] : [false]).map((under) => {
        // The mirrored set is the top set the other way up: inverted when the page is upright, upright when it is inverted.
        const bg = under ? mirrorBg : topBg, flipped = under ? { on: !invert, onToggle: () => onMirror(symbol) } : { on: invert, onToggle: onInvert }, tag = under ? " mirror" : "";
        return (
        <div key={under ? "mirror" : "top"} data-mirror={under || undefined} className={`ipad-chart-grid grid gap-3 ${COLS[visible.length] ?? ""} ${under ? "[&>section]:border-mirror-edge" : ""}`}>
          {sees("focused") && <ChartCard name="Focused" panel="focused" favorites={timeFavorites.focused} onFavorite={onFavorite} favoritesReady={favoritesReady} size={sizes.focused} onSize={setSize} onClose={onClose}
            read={focused?.price != null ? [side(focused.price, focused.emas[0]?.at(-1) ?? null, "13 EMA"), side(focused.price, focused.levels.PDH, "PDH"), side(focused.price, focused.levels.PDL, "PDL")].filter(Boolean).join(" · ") : waiting}
            legend={<><span><span className="text-ema-13">▬</span> 13</span><span><span className="text-ema-48">▬</span> 48</span><span><span className="text-ema-200">▬</span> 200</span><LevelLights closes={focused?.confirmedCloses ?? NO_CLOSES} levels={focused?.levels ?? {}} candle="15min" pd="bg-ema-48/15 text-ema-48" /></>}>
            <TrioChart priceNumbers room="full" height={height} name={`${symbol} Focused${tag}`} viewKey={symbol} timeframe={sizes.focused} title={`${symbol} Focused ${sizes.focused}-minute candles with the 13, 48 and 200 EMA and PDH, PDL, PMH, PML`} empty={waiting || "No session candles yet."}
              bars={focused?.bars ?? []} outline={outlinedCandles(dark, bg)} zonesOn={zonesOn} onZones={() => onZones(symbol)} bg={bg} onBg={onBg} cross={cross("focused")} invert={flipped} draw={draw}
              zones={focused?.zones.map((z) => ({ t: z.t, top: z.top, bottom: z.bottom, edge: z.kind === "R" ? "top" as const : "bottom" as const, tone: z.wasBroken ? "broken" as const : z.kind === "R" ? "res" as const : "sup" as const })) ?? []}
              lines={focused ? [{ key: "200", values: focused.emas[2] ?? [], cls: "stroke-ema-200" }, { key: "48", values: focused.emas[1] ?? [], cls: "stroke-ema-48" }, { key: "13", values: focused.emas[0] ?? [], cls: "stroke-ema-13", width: 2 }] : []}
              levels={focused ? levelLines(focused.levels, ["stroke-short fill-short", "stroke-short fill-short"], "stroke-ema-48 fill-ema-48") : []} />
          </ChartCard>}

          {showElly && <ChartCard name="EllyD" panel="elly" favorites={timeFavorites.elly} onFavorite={onFavorite} favoritesReady={favoritesReady} size={sizes.elly} onSize={setSize} onClose={onClose}
            read={ellyRead}
            legend={<><span><span className="text-ema-8">▬</span> 8</span><span><span className="text-ema-21">▬</span> 21</span><span><span className="text-vwap">┅</span> VWAP</span><LevelLights closes={elly?.confirmedCloses ?? NO_CLOSES} levels={elly?.a.levels ?? {}} candle="10min" pd="bg-ema-21/15 text-ema-21" /></>}>
            <TrioChart priceNumbers room="full" height={height} name={`${symbol} EllyD${tag}`} viewKey={symbol} timeframe={sizes.elly} title={`${symbol} EllyD ${sizes.elly}-minute candles with the 8 EMA, the 21 EMA, VWAP, PDH, PDL, PMH, PML and the day's entries`} empty={waiting || "No session candles yet."}
              bars={elly?.bars ?? []} outline={outlinedCandles(dark, bg)} bg={bg} onBg={onBg} cross={cross("elly")} invert={flipped} draw={draw}
              lines={elly ? [{ key: "vwap", values: elly.vwap, cls: "stroke-vwap", dash: "7 5" }, { key: "21", values: elly.e21, cls: "stroke-ema-21" }, { key: "8", values: elly.e8, cls: "stroke-ema-8", width: 2 }] : []}
              levels={elly ? [...levelLines(elly.a.levels, ["stroke-short fill-short", "stroke-short fill-short"], "stroke-ema-21 fill-ema-21"), ...(elly.a.plan ? [{ p: elly.a.plan.stop, label: "Stop", cls: "stroke-short fill-short", dash: "6 4" }] : [])] : []}
              marks={elly?.entries.map((e) => ({ i: e.i, up: e.up, price: e.price, text: `${e.up ? "Calls" : "Puts"} ${money(e.price)} · ${clock(e.at)}` })) ?? []} />
          </ChartCard>}

          {showPotter && <ChartCard name="Potter" panel="potter" favorites={timeFavorites.potter} onFavorite={onFavorite} favoritesReady={favoritesReady} ext size={sizes.potter} onSize={setSize} onClose={onClose}
            read={potterRead}
            legend={<><span>▭ box</span><span>┅ CB</span><span><span className="text-brand">●</span> bounce</span><span><span className="text-brand">━</span> trigger</span><span><span className="text-short">━</span> stop</span><span><span className="text-long">━</span> target</span></>}>
            <TrioChart priceNumbers height={height} name={`${symbol} Potter${tag}`} viewKey={symbol} timeframe={sizes.potter} title={`${symbol} Potter ${sizeWord(sizes.potter)} candles with the box, cost basis, bounces, trigger, stop and targets`} empty={potterWait || "Not enough candles for a box yet."}
              bars={shown} outline={outlinedCandles(dark, bg)} bg={bg} onBg={onBg} cross={cross("potter")} invert={flipped} draw={draw}
              box={box && potter ? { toI: box.phase === "in" ? undefined : box.endI - potter.from, fromI: box.startI - potter.from, top: box.top, floor: box.floor, cb: box.cb, contacts: box.contacts.map((c) => ({ ...c, i: c.i - potter.from })), space: sig?.spaceEnd != null ? { a: sig.spaceEnd, b: sig.spaceSide === "above" ? box.top : box.floor } : undefined } : undefined}
              levels={sig ? [{ p: sig.trigger, label: "Trig", cls: "stroke-brand fill-brand", dash: "2 3" }, { p: sig.stop, label: "Stop", cls: "stroke-short fill-short", dash: "2 3" }, ...sig.targets.slice(0, 2).map((t, i) => ({ p: t.price, label: i ? "Final" : "TP1", cls: "stroke-long fill-long", dash: "2 3" }))] : []} />
          </ChartCard>}
        </div>
        );
      })}
    </section>
  );
}

/** iPad layout: the ticker's one existing plan (the same one behind the setup rings) as a clear call, with its
 * own entry, stop and target. Display only; no plan means it says so and asks to wait. */
function IpadCall({ setup }: { setup: RingSetup | null }) {
  const { instruction, rings } = setupRingRead(setup);
  if (!setup) return <p role="status" data-testid="ipad-call" className="px-1 text-[13px] font-semibold text-muted-foreground">EllyD / Potter: no qualifying plan. Wait for confirmation on the charts.</p>;
  const long = setup.direction === "Calls";
  const cells = [["Entry", setup.entry], ["Stop", setup.stop], ["Target", setup.target]] as const;
  return (
    <div role="status" data-testid="ipad-call" className={`grid gap-2 rounded-lg border border-divider border-l-4 bg-card px-3 py-2 min-[1000px]:grid-cols-[minmax(0,1fr)_auto] ${long ? "border-l-long" : "border-l-short"}`}>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-bold"><SideTag long={long} word={setup.direction} />{instruction}</p>
        <p className="text-[11px] text-muted-foreground">{setup.source}</p>
        <p className="text-[12px] font-semibold text-muted-foreground">Room to target {rings[1]?.value} · Reward / risk {rings[2]?.value}<span className="ml-1 font-normal">(original stop)</span></p>
      </div>
      <dl className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {cells.map(([label, value]) => <div key={label}><dt className="text-[10px] font-bold uppercase text-muted-foreground">{label}</dt><dd className="text-[16px] font-bold tabular-nums">{money(value)}</dd></div>)}
      </dl>
    </div>
  );
}

/** The four levels in a chart's legend, same order and size on every chart; one lights up while that chart's confirming candle has closed beyond it. */
const NO_CLOSES: readonly number[] = [];
function LevelLights({ closes, levels, candle, pd }: { /** The session open, then each confirmed close of that chart's rule candle. */ closes: readonly number[]; levels: Partial<Levels>; candle: string; /** The lit colour of PDH / PDL: the colour of that chart's own prior-day lines. */ pd: string }) {
  const lit = focusedLevelLights(closes, levels);
  return <>{(["PMH", "PML", "PDH", "PDL"] as const).map((key) => {
    const on = lit[key];
    return <span key={key} data-level-light={key} data-lit={on} title={`${key}: ${on ? `a ${candle} candle has closed across it today` : `no ${candle} close across it today`}`} className={`rounded px-1 ${on ? `font-extrabold ${key.startsWith("PM") ? "bg-short/15 text-short" : pd}` : ""}`}>{key}</span>;
  })}</>;
}
function ChartCard({ favorites, onFavorite, favoritesReady, name, panel, size, onSize, onClose, read, legend, children, ext = false }: TimeframeFavoriteProps & { name: string; panel: Panel; size: number; /** Closes this chart so the others grow; absent on a phone and on the last open chart. */ onClose: ((panel: Panel) => void) | undefined; /** Candles also trade before and after the session (Potter). */ ext?: boolean; onSize: (panel: Panel, m: number) => void; read: string; legend: ReactNode; children: ReactNode }) {
  const timeframe = <TimeframePicker name={name} panel={panel} size={size} onSize={onSize} favorites={favorites} onFavorite={onFavorite} favoritesReady={favoritesReady} />;
  return (
    <section aria-label={`${name} chart`} data-panel={panel} className="grid min-w-0 content-start gap-1.5 rounded-lg border border-edge bg-card p-2 shadow-box md:gap-2 md:p-2.5">
      {/* Phones: the tab bar already names the chart, so the candle sizes and the countdown share one line. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:flex md:justify-between">
        <h3 className="hidden text-[16px] font-bold md:block">{name}</h3>
        <div className="min-w-0 md:hidden">{timeframe}</div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Countdown minutes={size} ext={ext} />
          {onClose && <IconHint word="Close"><button type="button" aria-label={`Close ${name} chart`} onClick={() => onClose(panel)} className="grid size-7 place-items-center rounded-full bg-muted text-muted-foreground hover:text-foreground"><X className="size-4" aria-hidden /></button></IconHint>}
        </div>
      </div>
      <div className="hidden md:block">{timeframe}</div>
      <p data-testid={`${panel}-read`} title={read} className="h-[2.6em] overflow-hidden text-[13px] font-semibold leading-[1.3]">{read}</p>
      {children}
      {/* One line, whatever the width: the names are short and a line that still cannot fit is cut, never wrapped. */}
      <p className="hidden justify-between gap-x-0.5 whitespace-nowrap text-[10.5px] font-semibold text-muted-foreground md:flex [&>span]:shrink-0">{legend}</p>
      <details className="text-[11.5px] font-semibold text-muted-foreground md:hidden">
        <summary className="cursor-pointer py-0.5">What the lines mean</summary>
        <p className="flex flex-wrap gap-x-3 pt-1">{legend}</p>
      </details>
    </section>
  );
}

const mmss = (sec: number) => (sec >= 3600 ? `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`);
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  return now;
}
/** Time left until the chart's forming candle closes, ticking every second; hidden while its market is shut. */
function Countdown({ minutes, ext }: { minutes: number; ext: boolean }) {
  const left = candleClosesIn(useNow() / 1000, minutes, ext);
  const market = combinedMarketStatus(Date.now() / 1000);
  if (left == null || market.label !== "Market Open") return <span className={`whitespace-nowrap text-[11px] font-bold leading-none ${MARKET_TONE[market.tone]}`}>{market.label}</span>;
  return <span role="timer" aria-label="Candle closes in" title="Time until this candle closes" className={`rounded-full px-2 py-0.5 text-[12.5px] font-bold tabular-nums ${left <= 30 ? "bg-ready/25 text-foreground" : "bg-muted text-foreground"}`}>⏱ {mmss(left)}</span>;
}
/** Whether prices are being pulled live, and how long ago the newest pull came back. */
function LiveStatus({ at }: { at: number }) {
  const now = useNow(), market = combinedMarketStatus(now / 1000), ago = Math.max(0, Math.round((now - at) / 1000));
  return (
    <span role="status" className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold leading-none tabular-nums text-muted-foreground">
      <span className={`shrink-0 font-bold ${MARKET_TONE[market.tone]}`}>{market.label}</span>
      {at > 0 && <span>· Updated {ago < 60 ? `${ago}s` : mmss(ago)} ago</span>}
    </span>
  );
}
