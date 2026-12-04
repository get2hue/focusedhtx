import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackToTop, BriefNotice, PageSelect, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { DEFAULT_SETTINGS, ELLY_CONFIG, type LevelSet, type Settings } from "@/lib/elly/config";
import { knownDayRanges, loadDaily, loadDayRanges, loadFiveMinute, loadGapFeeds } from "@/lib/elly/data";
import { gapOf, rankGaps, rankMovers, rankPicks, type DayRange, type Gap, type Mover, type Pick } from "@/lib/elly/gaps";
import { boardOf, marketRead, rankLive, rankRipe, type Live, type Ripe } from "@/lib/elly/live";
import { SCAN_UNIVERSE } from "@/lib/elly/universe";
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

const WATCH_KEY = "ellyd.watch", SOUND_KEY = "ellyd.sound", SORT_KEY = "ellyd.boardSort";
const BOARD_SORTS = [["SIGNAL", "Signal"], ["MOVE", "Biggest move"], ["GAP", "Biggest gap"], ["AZ", "A–Z"]] as const;
type BoardSort = (typeof BOARD_SORTS)[number][0];
const SIGNAL_RANK: Record<State, number> = { TRIGGERED: 0, READY: 1, WATCH: 2, CHOP: 3, DONE: 4 };
type BoardSide = "ALL" | "LONG" | "SHORT" | "ACTIVE";
const PINNED = ["SPY", "QQQ"];
const RIPE_SORTS = [["RIPE", "Ripe first"], ["GAP", "Biggest gap"], ["MOVE", "Biggest move"], ["AZ", "A–Z"]] as const;
type RipeSort = (typeof RIPE_SORTS)[number][0];
const RIPE_PER_PAGE = 12;
const MAX_EXTRA = 30;
/** Tickers opened from the watch list or the day's movers stay on the board for this visit only. */
const MAX_PEEK = 8;
const REFRESH_MS = 60_000;
const WORKERS = 6;
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
/** The sheet's core rules only; nothing on this page changes them. */
const CORE: Settings = DEFAULT_SETTINGS;
type Feed = { five: EBar[]; daily: EBar[]; at: number };
/** A feed is read once: the board is worked out again only for the tickers whose prices changed. */
const analysed = new WeakMap<Feed, Analysis>();
type ListView = "TRADE" | "WATCH" | "GAPS";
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

function stateClass(a: { state: State; dir: Analysis["dir"] }): string {
  if (a.state === "TRIGGERED") return a.dir === "SHORT" ? "bg-short text-background" : "bg-long text-background";
  if (a.state === "READY") return "bg-ready text-background";
  if (a.state === "WATCH") return "border border-ready text-ready";
  return "bg-muted text-muted-foreground";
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
  const [dark, toggleTheme] = usePageTheme();
  const [extras, setExtras] = useState<string[]>([]);
  const [sound, setSound] = useState(true);
  const [ready, setReady] = useState(false);
  const [feeds, setFeeds] = useState<Record<string, Feed>>(() => lastFeeds);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [updatedAt, setUpdatedAt] = useState("");
  const [picked, setPicked] = useState("");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [canNotify, setCanNotify] = useState(false);
  const [gaps, setGaps] = useState<Gap[]>(() => lastGaps);
  const [picks, setPicks] = useState<Pick[]>(() => lastPicks);
  const [movers, setMovers] = useState<Movers>(() => lastMovers);
  const [live, setLive] = useState<Live[]>(() => lastLive);
  const [liveSide, setLiveSide] = useState<"ALL" | "LONG" | "SHORT">("ALL");
  const [livePage, setLivePage] = useState(0);
  const [liveFind, setLiveFind] = useState("");
  const [nextScanAt, setNextScanAt] = useState(0);
  const [peek, setPeek] = useState<string[]>([]);
  const [view, setView] = useState<ListView>("TRADE");
  const [page, setPage] = useState(0);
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
  const sessionOpen = scanAt > 0 && et(scanAt).min >= ELLY_CONFIG.open + 10;
  const ripe = useMemo(() => rankRipe(picks, live, ELLY_CONFIG.gapMinPct, sessionOpen), [picks, live, sessionOpen]);
  const [ripeSort, setRipeSort] = useState<RipeSort>("RIPE");
  const [ripeSide, setRipeSide] = useState<"ALL" | "LONG" | "SHORT">("ALL");
  const [ripePage, setRipePage] = useState(0);
  const pickKey = useMemo(() => [...new Set([...ripe.map((r) => r.symbol), ...boardOf(trade, live, ELLY_CONFIG.boardCount)])].slice(0, ELLY_CONFIG.boardCount).join(","), [ripe, trade, live]);
  const [boardSort, setBoardSort] = useState<BoardSort>("SIGNAL");
  const [boardSide, setBoardSide] = useState<BoardSide>("ALL");
  const watchlist = useMemo(() => [...new Set([...PINNED, ...(pickKey ? pickKey.split(",") : []), ...extras, ...peek])], [pickKey, extras, peek]);

  useEffect(() => {
    try {
      const w: unknown = JSON.parse(window.localStorage.getItem(WATCH_KEY) ?? "null");
      if (Array.isArray(w)) setExtras([...new Set(w.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !PINNED.includes(s)))].slice(0, MAX_EXTRA));
      setSound(window.localStorage.getItem(SOUND_KEY) !== "off");
      const sort = window.localStorage.getItem(SORT_KEY);
      if (BOARD_SORTS.some(([k]) => k === sort)) setBoardSort(sort as BoardSort);
      setCanNotify(typeof Notification !== "undefined" && Notification.permission === "granted");
    } catch { /* keep the defaults */ }
    setReady(true);
  }, []);
  const store = (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* storage is optional */ } };
  const saveExtras = (list: string[]) => { setExtras(list); store(WATCH_KEY, JSON.stringify(list)); };

  // Each ticker shows the moment its prices arrive; a ticker already being loaded is not asked for twice.
  const refresh = useCallback(async (list: string[], asTheyCome: boolean) => {
    const todo = list.filter((s) => !inFlight.current.has(s));
    if (!todo.length) return;
    for (const s of todo) inFlight.current.add(s);
    pending.current++;
    setBusy(true);
    const stamp = () => setUpdatedAt(new Date().toLocaleTimeString("en-US", { hour12: false, timeZone: "America/New_York" }));
    const put = (add: Record<string, Feed>) => { lastFeeds = { ...lastFeeds, ...add }; setFeeds(lastFeeds); stamp(); };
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

  // Opening the page or adding a ticker loads only what is missing or old; the timer refreshes the whole board.
  useEffect(() => {
    if (!ready) return;
    void refresh(watchlist.filter((s) => { const f = lastFeeds[s]; return !f || Date.now() - f.at > REFRESH_MS / 2; }), true);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(watchlist, false); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [ready, watchlist, refresh]);

  // The morning scan reads the whole list: every two minutes before the bell, every five after it (the
  // gap is then fixed, so the trade and watch lists hold still while the bullish / bearish lists move).
  // The strongest candidates get yesterday's exact high and low from the exchange's daily bar first.
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const scan = async () => {
      try {
        const found = (await loadGapFeeds(SCAN_UNIVERSE)).flatMap((f) => { const g = gapOf(f); return g ? [g] : []; });
        const now = Date.now() / 1000;
        const today = et(found.reduce((m, g) => Math.max(m, g.at), 0)).day;
        const byGap = new Map(found.map((g) => [g.symbol, g]));
        const rough = rankPicks(found), roughMovers = rankMovers(found, now), roughLive = rankLive(found, now);
        const check = [...new Set([
          ...rough,
          ...roughMovers.bull.slice(0, ELLY_CONFIG.moverVerify),
          ...roughMovers.bear.slice(0, ELLY_CONFIG.moverVerify),
          ...roughLive,
        ].map((p) => p.symbol))];
        const byCheck = check.flatMap((sym) => { const g = byGap.get(sym); return g ? [g] : []; });
        // Only stocks checked against the exchange's daily bar are listed; `all` lets the feed's own range stand in for any the exchange did not answer.
        const publish = (all: boolean) => {
          const exact: Record<string, DayRange | undefined> = knownDayRanges(check, today);
          const checked = all ? byCheck : byCheck.filter((g) => exact[g.symbol]);
          const ranked = rankPicks(checked, exact), day = rankMovers(checked, now, exact);
          lastGaps = found;
          lastPicks = ranked;
          lastMovers = { bull: day.bull.slice(0, ELLY_CONFIG.moverVerify), bear: day.bear.slice(0, ELLY_CONFIG.moverVerify) };
          setGaps(found);
          setPicks(lastPicks);
          lastLive = rankLive(checked, now, exact);
          setMovers(lastMovers);
          setLive(lastLive);
        };
        // The gappers and every stock already checked today show at once; the rest follow in one step.
        const waiting = check.length - Object.keys(knownDayRanges(check, today)).length;
        if (waiting > 0) {
          setChecking(true);
          publish(false);
          await loadDayRanges(check, today);
          if (!alive) return;
        }
        publish(true);
        setChecking(false);
        setScanFailed(false);
      } catch { if (alive) { setScanFailed(true); setChecking(false); } }
    };
    void scan();
    let ticks = 0;
    const every = () => (et(Date.now() / 1000).min < ELLY_CONFIG.open ? 2 : 5);
    setNextScanAt(Date.now() + every() * REFRESH_MS);
    const timer = window.setInterval(() => {
      ticks++;
      const k = every();
      setNextScanAt(Date.now() + (k - (ticks % k)) * REFRESH_MS);
      if (document.visibilityState !== "visible") return;
      if (ticks % k === 0) void scan();
    }, REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [ready]);
  const strong = useMemo(() => rankGaps(gaps, ELLY_CONFIG.gapMinPct), [gaps]);
  const shown = view === "TRADE" ? trade : watch;
  const listed = view === "GAPS" ? strong.length : shown.length;
  const perPage = view === "GAPS" ? ELLY_CONFIG.gapsPerPage : ELLY_CONFIG.picksPerPage;
  const pages = Math.max(1, Math.ceil(listed / perPage));
  const pageAt = Math.min(page, pages - 1), from = pageAt * perPage, to = from + perPage;
  const scanAsOf = gaps.reduce((m, g) => Math.max(m, g.at), 0);
  const watchGap = (sym: string) => {
    if (!watchlist.includes(sym)) {
      if (extras.length >= MAX_EXTRA) { setNote(`The board holds ${MAX_EXTRA} added tickers — remove one first`); return; }
      saveExtras([...extras, sym]);
    }
    setPicked(sym);
  };
  /** Opens a ticker's chart; one that is not on the board joins it for this visit only. */
  const openChart = (sym: string) => {
    if (!watchlist.includes(sym)) setPeek((list) => [...list.filter((x) => x !== sym), sym].slice(-MAX_PEEK));
    setPicked(sym);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const rows = useMemo(() => rankBoard(watchlist.flatMap((sym) => {
    const f = feeds[sym];
    if (!f) return [];
    const a = analysed.get(f) ?? analyze({ symbol: sym, fiveMin: f.five, daily: f.daily, settings: CORE });
    analysed.set(f, a);
    return [a];
  })), [feeds, watchlist]);
  const bySymbol = useMemo(() => new Map(rows.map((r) => [r.symbol, r])), [rows]);
  // Each chip's move today (from yesterday's close in the daily bars) and its premarket gap from the scan.
  const dayPct = useMemo(() => {
    const out = new Map<string, number>();
    for (const r of rows) {
      const daily = feeds[r.symbol]?.daily ?? [], today = r.updated == null ? "" : et(r.updated).day;
      const prev = daily.filter((d) => et(d.t).day < today).pop()?.c;
      if (prev && r.price != null) out.set(r.symbol, ((r.price - prev) / prev) * 100);
    }
    return out;
  }, [rows, feeds]);
  const gapPct = useMemo(() => new Map(gaps.map((g) => [g.symbol, g.gapPct])), [gaps]);
  // The board as shown: SPY and QQQ lead, the rest in the chosen order.
  const chips = useMemo(() => {
    const side = (r: Analysis) => r.dir ?? preSide(r);
    const size = (m: Map<string, number>, r: Analysis) => Math.abs(m.get(r.symbol) ?? 0);
    const list = rows.filter((r) => PINNED.includes(r.symbol) || boardSide === "ALL" || (boardSide === "ACTIVE" ? r.state === "TRIGGERED" || r.state === "READY" || r.state === "WATCH" : side(r) === boardSide));
    const byMove = (a: Analysis, b: Analysis) => size(dayPct, b) - size(dayPct, a);
    // Signal order: entry, ready, watch, no trade, done; the bigger move first inside each.
    const order = boardSort === "MOVE" ? byMove
      : boardSort === "GAP" ? (a: Analysis, b: Analysis) => size(gapPct, b) - size(gapPct, a)
      : boardSort === "AZ" ? (a: Analysis, b: Analysis) => a.symbol.localeCompare(b.symbol)
      : (a: Analysis, b: Analysis) => SIGNAL_RANK[a.state] - SIGNAL_RANK[b.state] || byMove(a, b);
    const sorted = list.slice().sort(order);
    return [...sorted.filter((r) => PINNED.includes(r.symbol)), ...sorted.filter((r) => !PINNED.includes(r.symbol))];
  }, [rows, boardSort, boardSide, dayPct, gapPct]);
  const triggers = useMemo(() => rows.flatMap((r) => r.alerts.filter((a) => a.kind === "TRIGGER")).sort((a, b) => b.t - a.t), [rows]);
  const selected = bySymbol.get(picked) ?? rows[0];
  // The market read: SPY and QQQ against their own premarket range, once the session is open.
  const market = useMemo(() => {
    const idx = PINNED.flatMap((sym) => { const a = bySymbol.get(sym); return a && !a.premarket ? [a] : []; });
    return idx.length === PINNED.length ? marketRead(idx.map((a) => ({ symbol: a.symbol, price: a.price, pmh: a.levels.PMH, pml: a.levels.PML, pdh: a.levels.PDH, pdl: a.levels.PDL }))) : null;
  }, [bySymbol]);
  const ripeShown = useMemo(() => {
    const list = ripe.filter((r) => ripeSide === "ALL" || r.dir === ripeSide);
    return ripeSort === "RIPE" ? list : list.slice().sort((a, b) => ripeSort === "GAP" ? Math.abs(b.gapPct) - Math.abs(a.gapPct) : ripeSort === "MOVE" ? Math.abs(b.changePct) - Math.abs(a.changePct) : a.symbol.localeCompare(b.symbol));
  }, [ripe, ripeSort, ripeSide]);
  const ripePages = Math.max(1, Math.ceil(ripeShown.length / RIPE_PER_PAGE)), ripeAt = Math.min(ripePage, ripePages - 1);
  const lastSession = scanAt > 0 && et(scanAt).day !== et(Date.now() / 1000).day;
  const liveQuery = liveFind.trim().toUpperCase();
  const liveShown = live.filter((l) => (liveSide === "ALL" || l.dir === liveSide) && (!liveQuery || l.symbol.includes(liveQuery)));
  const livePages = Math.max(1, Math.ceil(liveShown.length / ELLY_CONFIG.live.perPage)), liveAt = Math.min(livePage, livePages - 1);
  const goCount = live.filter((l) => l.tier === "GO").length;
  const freshCount = live.filter((l) => l.status === "FRESH").length;
  const liveRows = liveShown.slice(liveAt * ELLY_CONFIG.live.perPage, (liveAt + 1) * ELLY_CONFIG.live.perPage);
  const liveCols = "sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1fr)]";
  // The newest entry is announced while it is fresh (its 5-minute bar plus the freshness window).
  const nowSec = Date.now() / 1000;
  const fresh = triggers.find((a) => nowSec - a.t <= ELLY_CONFIG.freshSec + 300);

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

  const add = () => {
    const typed = [...new Set(draft.toUpperCase().split(/[\s,]+/).filter((s) => TICKER.test(s)))];
    const already = typed.filter((s) => watchlist.includes(s));
    const syms = typed.filter((s) => !watchlist.includes(s));
    if (syms.length) saveExtras([...extras, ...syms].slice(0, MAX_EXTRA));
    setNote(already.length ? `Already on the board: ${already.join(", ")}` : "");
    setDraft("");
  };
  const askNotify = async () => {
    if (typeof Notification === "undefined") { setNote("This browser has no notifications"); return; }
    setCanNotify((await Notification.requestPermission()) === "granted");
  };
  const pill = (on: boolean) => `rounded-full border shadow-box px-3 py-1 text-[13px] font-semibold ${on ? "border-brand bg-brand text-background" : "border-pill bg-card text-muted-foreground"}`;
  const top = "rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold shadow-box";
  const box = "rounded-lg border-[1.5px] border-edge bg-card shadow-box";

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-divider px-3 py-2.5 shadow-box sm:px-6 sm:py-3">
        <PageSelect page="ellyd" />
        <p className="order-last min-w-0 basis-full text-[12.5px] text-muted-foreground sm:order-none sm:basis-auto sm:text-[13px]" role="status">
          {updatedAt ? `Updated ${updatedAt} ET · 10-minute chart · refreshes every minute · prices delayed ~15 min` : "Loading prices…"}
        </p>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <button type="button" aria-pressed={sound} onClick={() => { setSound(!sound); store(SOUND_KEY, sound ? "off" : "on"); }} className={top}>Sound {sound ? "on" : "off"}</button>
          {!canNotify && <button type="button" onClick={() => void askNotify()} className={`hidden sm:block ${top}`}>Notify me</button>}
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" onClick={() => void refresh(watchlist, false)} disabled={busy} className={`disabled:opacity-50 sm:px-4 ${top}`}>Refresh</button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1360px] gap-4 px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
        {market && (
          <section aria-label="Market read" className={`grid gap-0.5 border-l-[6px] p-3 sm:px-4 ${box} ${market.tone === "UP" ? "border-l-long" : market.tone === "DOWN" ? "border-l-short" : "border-l-ready"}`}>
            <h2 className={`text-[17px] font-extrabold uppercase tracking-[0.18em] ${market.tone === "UP" ? "text-long" : market.tone === "DOWN" ? "text-short" : "text-ready"}`}>{market.title}</h2>
            <p className="text-[13.5px]"><span className="font-bold">Why </span>{market.why}</p>
            <p className="text-[13.5px]"><span className="font-bold">How to handle </span>{market.how}</p>
          </section>
        )}
        {fresh?.plan && (
          <button type="button" onClick={() => setPicked(fresh.symbol)} className={`rounded-lg p-3 text-left text-background shadow-box sm:p-4 ${fresh.dir === "SHORT" ? "bg-short" : "bg-long"}`}>
            <span className="block text-[17px] font-bold sm:text-xl">{fresh.text}</span>
            <span className="block text-[13.5px] font-semibold">{clock(fresh.t)} ET · Stop {money(fresh.plan.stop)} · Target 1 {money(fresh.plan.t1)} · Runner target {money(fresh.plan.t2)}</span>
          </button>
        )}

        <section aria-label="Ripe now" className={`grid gap-3 p-3 sm:p-4 ${box}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">Ripe now</h2>
            <span className="rounded-full border border-pill px-2.5 py-0.5 text-[12px] font-bold tabular-nums">{ripe.length} meet the criteria · {ripe.filter((r) => r.gapper).length} gapped {ELLY_CONFIG.gapMinPct}%+{sessionOpen ? ` · ${ripe.filter((r) => r.status === "FRESH" || r.status === "TAP").length} at the pullback now` : ""}</span>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {RIPE_SORTS.map(([key, label]) => <button key={key} type="button" aria-pressed={ripeSort === key} onClick={() => { setRipeSort(key); setRipePage(0); }} className={pill(ripeSort === key)}>{label}</button>)}
              {(["ALL", "LONG", "SHORT"] as const).map((side) => <button key={side} type="button" aria-pressed={ripeSide === side} onClick={() => { setRipeSide(side); setRipePage(0); }} className={pill(ripeSide === side)}>{side === "ALL" ? "All" : side === "LONG" ? "Calls" : "Puts"}</button>)}
            </div>
            <p className="basis-full text-[12.5px] text-muted-foreground">
              {gaps.length === 0 ? (scanFailed ? "The scan did not load — trying again shortly" : `Scanning all ${SCAN_UNIVERSE.length}…`)
                : `${lastSession ? `Last session (${et(scanAt).day}) — the next premarket starts 04:00 ET · ` : ""}${sessionOpen
                  ? `Every stock that passes all three gates now (out of the middle, outside day, 8 EMA agrees), or is tapping the 8 EMA while still beyond both levels · premarket gappers (${ELLY_CONFIG.gapMinPct}%+) first`
                  : `Every stock with premarket already beyond yesterday's high or low, gappers (${ELLY_CONFIG.gapMinPct}%+) first — wait for the open, the break and the pullback`} · as of ${clock(scanAt)} ET`}
            </p>
          </div>
          {gaps.length > 0 && ripeShown.length === 0 && <p className="text-[14px] text-muted-foreground">{checking ? "Checking yesterday's highs and lows…" : sessionOpen ? "No stock passes all three gates right now — see Live setups below for the ones one gate short." : "No stock is beyond yesterday's range yet."}</p>}
          {ripeShown.length > 0 && (
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {ripeShown.slice(ripeAt * RIPE_PER_PAGE, (ripeAt + 1) * RIPE_PER_PAGE).map((r) => <RipeCard key={r.symbol} r={r} on={selected?.symbol === r.symbol} onOpen={() => openChart(r.symbol)} />)}
            </ol>
          )}
          {ripePages > 1 && (
            <div className="flex items-center justify-center gap-3 text-[13px] font-semibold">
              <button type="button" disabled={ripeAt === 0} onClick={() => setRipePage(ripeAt - 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Previous</button>
              <span className="tabular-nums text-muted-foreground">{ripeAt + 1} / {ripePages}</span>
              <button type="button" disabled={ripeAt >= ripePages - 1} onClick={() => setRipePage(ripeAt + 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Next</button>
            </div>
          )}
        </section>

        <section aria-label="Board" className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div role="group" aria-label="Sort the board" className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] font-semibold text-muted-foreground">Sort</span>
              {BOARD_SORTS.map(([key, label]) => <button key={key} type="button" aria-pressed={boardSort === key} onClick={() => { setBoardSort(key); store(SORT_KEY, key); }} className={pill(boardSort === key)}>{label}</button>)}
            </div>
            <div role="group" aria-label="Show on the board" className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] font-semibold text-muted-foreground">Show</span>
              {([["ALL", "All"], ["ACTIVE", "Setups only"], ["LONG", "Calls"], ["SHORT", "Puts"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={boardSide === key} onClick={() => setBoardSide(key)} className={pill(boardSide === key)}>{label}</button>)}
            </div>
            <p className="text-[12.5px] text-muted-foreground">{chips.length} of {rows.length} tickers · entries are called for every ticker on the board</p>
          </div>
          <div className="flex flex-wrap items-stretch gap-2">
            {chips.map((r) => (
              <button key={r.symbol} type="button" data-state={r.state} aria-pressed={selected?.symbol === r.symbol} onClick={() => setPicked(r.symbol)} className={`grid min-w-[112px] gap-1 rounded-lg border-[1.5px] px-3 py-2 text-left shadow-box ${selected?.symbol === r.symbol ? "border-brand bg-muted" : "border-edge bg-card"}`}>
                <span className="flex items-baseline justify-between gap-3"><span className="text-[15px] font-bold">{r.symbol}</span><span className="text-[12.5px] font-semibold tabular-nums text-muted-foreground">{money(r.price)}</span></span>
                <span className="flex items-center justify-between gap-2"><span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${chipClass(r)}`}>{chipWord(r)}</span>{dayPct.has(r.symbol) && <span className={`text-[11.5px] font-semibold tabular-nums ${(dayPct.get(r.symbol) ?? 0) >= 0 ? "text-long" : "text-short"}`}>{pct(dayPct.get(r.symbol) ?? 0)}</span>}</span>
              </button>
            ))}
            {rows.length === 0 && <p className="self-center text-[14px] text-muted-foreground">{busy || !ready ? "Loading prices…" : "No prices came back. Press Refresh to try again."}</p>}
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex items-center gap-2 self-center">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add tickers" aria-label="Add tickers" className="w-28 rounded-full border border-pill bg-card px-3 py-1 text-[13px] shadow-box" />
              <button type="submit" className="rounded-full bg-foreground px-3 py-1 text-[13px] font-semibold text-background shadow-box">Add</button>
            </form>
          </div>
        </section>

        <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
          {selected ? <Detail a={selected} box={box} levelSet={CORE.levelSet} {...(extras.includes(selected.symbol) ? { onRemove: () => saveExtras(extras.filter((x) => x !== selected.symbol)) } : {})} /> : <div className={`p-5 text-[15px] text-muted-foreground ${box}`}>{busy || !ready ? "Loading prices…" : "No prices came back. Press Refresh to try again."}</div>}
          <section aria-label="What to trade today" className={`grid content-start gap-3 p-3 sm:p-4 ${box}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="basis-full text-lg font-bold">What to trade today</h2>
              <button type="button" aria-pressed={view === "TRADE"} onClick={() => { setView("TRADE"); setPage(0); }} className={pill(view === "TRADE")}>Trade ({trade.length})</button>
              <button type="button" aria-pressed={view === "WATCH"} onClick={() => { setView("WATCH"); setPage(0); }} className={pill(view === "WATCH")}>Watch ({watch.length})</button>
              <button type="button" aria-pressed={view === "GAPS"} onClick={() => { setView("GAPS"); setPage(0); }} className={pill(view === "GAPS")}>Gappers ({strong.length})</button>
              <p className="basis-full text-[12.5px] text-muted-foreground">
                {gaps.length
                  ? view === "TRADE"
                    ? `Scanned ${gaps.length} of ${SCAN_UNIVERSE.length} · every stock beyond yesterday's high or low before the bell · best score first · the board follows the ${ELLY_CONFIG.boardCount} strongest · as of ${clock(scanAsOf)} ET`
                    : view === "WATCH"
                      ? `Still inside yesterday's range, within ${ELLY_CONFIG.pick.nearPct}% of breaking it · best score first · as of ${clock(scanAsOf)} ET`
                      : `${strong.length} gapped ${ELLY_CONFIG.gapMinPct}%+ · biggest first · as of ${clock(scanAsOf)} ET`
                  : scanFailed ? "The morning scan did not load — trying again shortly" : `Scanning all ${SCAN_UNIVERSE.length}…`}
              </p>
            </div>
            {checking && view !== "GAPS" && listed === 0 && <p className="text-[14px] text-muted-foreground">Checking yesterday's highs and lows…</p>}
            {gaps.length > 0 && listed === 0 && !(checking && view !== "GAPS") && <p className="text-[14px] text-muted-foreground">{view === "TRADE" ? "Nothing is beyond yesterday's range — inside days are chop, so there is no trade pick yet." : view === "WATCH" ? "Nothing is close to breaking yesterday's range right now." : `No gaps of ${ELLY_CONFIG.gapMinPct}% or more right now.`}</p>}
            {view !== "GAPS" && shown.length > 0 && (
              <ol className="divide-y divide-divider">
                {shown.slice(from, to).map((p, i) => {
                  const up = p.dir === "LONG", tone = up ? "text-long" : "text-short", live = bySymbol.get(p.symbol);
                  const where = p.thruPct > 0 ? `${p.thruPct.toFixed(1)}% ${up ? "above" : "below"} yesterday's ${up ? "high" : "low"} ${money(p.level)}` : `${Math.abs(p.thruPct).toFixed(1)}% ${up ? "under" : "over"} yesterday's ${up ? "high" : "low"} ${money(p.level)}`;
                  const why = p.tier === "WATCH" ? (p.tested ? `already traded ${up ? "above" : "below"} it in premarket` : "needs the break") : p.hold >= ELLY_CONFIG.pick.holdMin ? `holding the ${up ? "top" : "bottom"} of premarket` : `off its premarket ${up ? "high" : "low"}`;
                  return (
                    <li key={p.symbol}>
                      <button type="button" data-tier={p.tier} onClick={() => openChart(p.symbol)} aria-pressed={selected?.symbol === p.symbol} className={`grid w-full grid-cols-[1.6rem_minmax(0,1fr)_4.5rem] items-center gap-x-2.5 rounded-md px-1 py-2.5 text-left ${selected?.symbol === p.symbol ? "bg-muted" : ""}`}>
                        <span className="text-[12px] font-bold tabular-nums text-muted-foreground">#{from + i + 1}</span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-baseline gap-x-2"><span className={`text-[16px] font-bold ${tone}`}>{p.symbol}</span><span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${p.tier === "TRADE" ? `text-background ${up ? "bg-long" : "bg-short"}` : `border ${up ? "border-long text-long" : "border-short text-short"}`}`}>{up ? "Calls" : "Puts"}</span><span className={`text-[14px] font-bold tabular-nums ${tone}`}>{pct(p.gapPct)}</span><span className="text-[12px] font-bold tabular-nums text-muted-foreground">Score {p.score}</span></span>
                          <span className="block text-[12.5px] tabular-nums"><span className="font-bold">${money(p.gap.price)}</span> <span className="text-muted-foreground">{p.gap.line.length > p.gap.pmCount ? `now · premarket $${money(p.price)}, ` : "· "}{where} · {why}</span></span>
                          <span className="block truncate text-[12px] font-semibold text-muted-foreground">{live ? `Now: ${chipWord(live)}${live.premarket ? " — wait for the open" : ""}` : watchlist.includes(p.symbol) ? "Loading its chart…" : "Tap to open its chart"}</span>
                        </span>
                        <GapLine g={p.gap} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            {view === "GAPS" && strong.length > 0 && (
              <ol className="divide-y divide-divider">
                {strong.slice(from, to).map((g, i) => {
                  const up = g.gapPct > 0, tone = up ? "text-long" : "text-short", on = watchlist.includes(g.symbol);
                  return (
                    <li key={g.symbol} className="grid grid-cols-[1.6rem_minmax(0,1fr)_4.5rem_auto] items-center gap-x-2.5 py-2.5">
                      <span className="text-[12px] font-bold tabular-nums text-muted-foreground">#{from + i + 1}</span>
                      <div className="min-w-0">
                        <p className="flex items-baseline gap-2"><span className={`text-[16px] font-bold ${tone}`}><span aria-hidden="true" className="mr-1 text-[11px]">{up ? "▲" : "▼"}</span>{g.symbol}</span><span className={`text-[15px] font-bold tabular-nums ${tone}`}>{pct(g.gapPct)}</span></p>
                        <p className="truncate text-[12px] text-muted-foreground">{g.name}</p>
                        <p className="truncate text-[12.5px] tabular-nums"><span className="font-bold">${money(g.price)}</span> <span className="text-muted-foreground">· was ${money(g.prev)}{g.line.length > g.pmCount ? ` · ${pct(g.sincePct)} since open` : ""}</span></p>
                      </div>
                      <GapLine g={g} />
                      <button type="button" onClick={() => watchGap(g.symbol)} aria-label={on ? `Show ${g.symbol} chart` : `Add ${g.symbol} to the board`} className={`rounded-full border px-2.5 py-1 text-[12px] font-semibold shadow-box ${on ? "border-pill bg-card text-muted-foreground" : "border-brand bg-brand text-background"}`}>{on ? "On board" : "+ Board"}</button>
                    </li>
                  );
                })}
              </ol>
            )}
            {pages > 1 && (
              <div className="flex items-center justify-center gap-3 text-[13px] font-semibold">
                <button type="button" disabled={pageAt === 0} onClick={() => setPage(pageAt - 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Previous</button>
                <span className="tabular-nums text-muted-foreground">{pageAt + 1} / {pages}</span>
                <button type="button" disabled={pageAt >= pages - 1} onClick={() => setPage(pageAt + 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Next</button>
              </div>
            )}
            <p className="border-t border-divider pt-2 text-[12px] text-muted-foreground">A pick is only the setup. The entry still waits for the open, the break and the pullback to the 8 EMA.</p>
          </section>
        </div>

        <section aria-label="Live setups" className={`grid gap-3 p-3 sm:p-4 ${box}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">Live setups</h2>
            <span className="rounded-full border border-pill px-2.5 py-0.5 text-[12px] font-bold tabular-nums">{goCount} GO · {freshCount} at the pullback now · {live.length - goCount} WATCH</span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <input value={liveFind} onChange={(e) => { setLiveFind(e.target.value); setLivePage(0); }} placeholder="Filter ticker" aria-label="Filter live setups by ticker" className="w-28 rounded-full border border-pill bg-card px-3 py-1 text-[13px] shadow-box" />
              {(["ALL", "LONG", "SHORT"] as const).map((side) => (
                <button key={side} type="button" aria-pressed={liveSide === side} onClick={() => { setLiveSide(side); setLivePage(0); }} className={pill(liveSide === side)}>{side === "ALL" ? "All" : side === "LONG" ? "Calls" : "Puts"}</button>
              ))}
            </div>
            <p className="basis-full text-[12.5px] text-muted-foreground">
              {gaps.length === 0 ? `Scanning all ${SCAN_UNIVERSE.length}…`
                : et(scanAsOf).min < ELLY_CONFIG.open + 10 ? "Starts after the first 10-minute candle closes at 09:40 ET."
                : <>GO = all three gates pass on the last 10-minute close and the price still holds them · Fresh = at the level or the 8 EMA now (the pullback) · Wait = floating away, let it come back · WATCH = one gate short · as of {clock(scanAsOf)} ET · <ScanClock nextScanAt={nextScanAt} /></>}
            </p>
          </div>
          {gaps.length > 0 && liveShown.length === 0 && et(scanAsOf).min >= ELLY_CONFIG.open + 10 && <p className="text-[14px] text-muted-foreground">{checking ? "Checking yesterday's highs and lows…" : liveQuery ? `${liveQuery} is not on the list — it passes fewer than two gates.` : "Nothing passes the gate right now."}</p>}
          {liveShown.length > 0 && (
            <div className="grid">
              <div aria-hidden="true" className={`hidden gap-x-3 border-b border-divider px-1 pb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground sm:grid ${liveCols}`}>
                <span>Ticker</span><span>Price / gap</span><span>10m setup &amp; levels</span><span>10m state</span><span className="text-right">From setup</span>
              </div>
              <ol className="grid">
                {liveRows.map((l, i) => {
                  const long = l.dir === "LONG", tone = long ? "text-long" : "text-short", side = long ? "Calls" : "Puts";
                  const go = l.tier === "GO", prev = liveRows[i - 1];
                  const setup = l.setup === "L" ? `L entry · ${l.triggerName} retest` : "E entry · 8 EMA tap";
                  const pmPct = ((l.price - l.pm) / l.pm) * 100;
                  return (
                    <li key={l.symbol} className="border-t border-divider first:border-t-0">
                      {(!prev || prev.tier !== l.tier) && <p className={`px-1 pt-2 text-[11.5px] font-bold uppercase tracking-wide ${go ? "text-long" : "text-ready"}`}>{go ? `Active GO signals (${liveShown.filter((x) => x.tier === "GO").length})` : `Watch · one gate short (${liveShown.filter((x) => x.tier !== "GO").length})`}</p>}
                      <button type="button" data-tier={l.tier} data-status={l.status} onClick={() => openChart(l.symbol)} aria-label={`Open the ${l.symbol} chart`} className={`grid w-full grid-cols-2 items-center gap-x-3 gap-y-1 border-l-4 px-1 py-2 pl-2 text-left ${liveCols} ${long ? "border-l-long" : "border-l-short"} ${selected?.symbol === l.symbol ? "bg-muted" : ""}`}>
                        <span className="min-w-0"><span className={`block text-[15px] font-bold ${tone}`}>{l.symbol}</span><span className="block truncate text-[12px] text-muted-foreground">{l.name}</span></span>
                        <span className="min-w-0 tabular-nums"><span className="block text-[14px] font-bold">${money(l.price)} <span className={`text-[12.5px] ${l.changePct >= 0 ? "text-long" : "text-short"}`}>{pct(l.changePct)}</span></span><span className="block text-[12px] text-muted-foreground">{long ? "PMH" : "PML"} {pct(pmPct)} · gap {pct(l.gapPct)}</span></span>
                        <span className="col-span-2 min-w-0 text-[12.5px] tabular-nums sm:col-span-1">
                          <span className="block font-bold">{go ? setup : `${side} · ${l.miss}`}</span>
                          <span className="block text-muted-foreground">{go && l.stop != null ? `Stop ≈ ${money(l.stop)} · ` : ""}{go && l.target != null ? `Target 1 ≈ ${money(l.target)} · ` : ""}{long ? "PDH" : "PDL"} {money(l.pd)} · {long ? "PMH" : "PML"} {money(l.pm)} · 8 EMA {money(l.ema8)}</span>
                        </span>
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11.5px] font-bold">
                          <span className={`rounded-full px-2 py-0.5 uppercase ${go ? (long ? "bg-long text-background" : "bg-short text-background") : `border ${long ? "border-long text-long" : "border-short text-short"}`}`}>{side} {go ? "go" : "watch"}</span>
                          <span className={`rounded-full border px-2 py-0.5 tabular-nums ${go ? "border-pill text-muted-foreground" : "border-ready text-ready"}`}>{l.gates}/3 gates</span>
                        </span>
                        <span className="min-w-0 text-[11.5px] tabular-nums sm:text-right">
                          <span className="flex flex-wrap items-center gap-1.5 font-bold sm:justify-end">
                            <span className={`rounded-full px-2 py-0.5 uppercase ${l.status === "FRESH" ? "bg-ready text-background" : l.status === "WAIT" ? "border border-pill text-muted-foreground" : "border border-ready text-ready"}`}>{l.status === "FRESH" ? "Fresh" : l.status === "WAIT" ? "Wait" : "Not yet"}</span>
                            <span className={l.fromPct >= 0 ? "text-long" : "text-short"}>{pct(l.fromPct)}</span>
                          </span>
                          <span className="block text-muted-foreground">{l.triggerName} {money(l.trigger)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {livePages > 1 && (
            <div className="flex items-center justify-center gap-3 text-[13px] font-semibold">
              <button type="button" disabled={liveAt === 0} onClick={() => setLivePage(liveAt - 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Previous</button>
              <span className="tabular-nums text-muted-foreground">{liveAt + 1} / {livePages}</span>
              <button type="button" disabled={liveAt >= livePages - 1} onClick={() => setLivePage(liveAt + 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Next</button>
            </div>
          )}
          <p className="border-t border-divider pt-2 text-[12px] text-muted-foreground">Read from 5-minute closes for the whole list, so the stop (the last 10-minute candle's far side) and Target 1 (the day's high or low) are close guides. Open a chart for the exact entry, stop and targets.</p>
        </section>

        <section aria-label="Bullish and bearish today" className={`grid gap-3 p-3 sm:p-4 ${box}`}>
          <div>
            <h2 className="text-lg font-bold">Bullish and bearish today</h2>
            <p className="text-[12.5px] text-muted-foreground">
              {gaps.length === 0 ? `Scanning all ${SCAN_UNIVERSE.length}…`
                : et(scanAsOf).min < ELLY_CONFIG.open + 10 ? "Starts after the first 10-minute candle closes at 09:40 ET."
                : `Last 10-minute close beyond both levels · biggest movers first · checked every 5 minutes · as of ${clock(scanAsOf)} ET`}
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 md:gap-6">
            <MoverList title="Bullish" up list={movers.bull} picked={selected?.symbol ?? ""} onOpen={openChart} />
            <MoverList title="Bearish" up={false} list={movers.bear} picked={selected?.symbol ?? ""} onOpen={openChart} />
          </div>
        </section>

        <p className="max-w-[80ch] text-[13px] text-muted-foreground">
          Alerts only: this page never places a trade and has no economic calendar. Prices come about 15 minutes delayed and refresh every minute; 10-minute candles are built from 5-minute bars.
        </p>
      </main>
      <BriefNotice text={note || (failed.length ? `No prices for ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` +${failed.length - 3}` : ""}` : "")} />
      <BackToTop />
    </div>
  );
}

/** Counts down to the next scan of the whole list and, during the session, to the next 10-minute candle close. */
function ScanClock({ nextScanAt }: { nextScanAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const into = (et(now / 1000).min - ELLY_CONFIG.open) * 60 + (Math.floor(now / 1000) % 60);
  const open = into >= 0 && into < (ELLY_CONFIG.close - ELLY_CONFIG.open) * 60;
  return (
    <span className="tabular-nums">
      next scan in {mmss(Math.max(0, Math.round((nextScanAt - now) / 1000)))}{open ? ` · next 10-minute candle closes in ${mmss(600 - (into % 600))}` : ""}
    </span>
  );
}

function chipClass(a: Analysis): string {
  const pre = preSide(a);
  if (pre) return pre === "LONG" ? "border border-long text-long" : "border border-short text-short";
  return stateClass(a);
}

function Detail({ a, box, levelSet, onRemove }: { a: Analysis; box: string; levelSet: LevelSet; onRemove?: () => void }) {
  const pre = preSide(a), side0 = a.dir ?? pre;
  const calls = side0 !== "SHORT", side = calls ? "calls" : "puts";
  const tone = calls ? "text-long" : "text-short";
  const live = a.state === "TRIGGERED" && a.plan;
  const head = a.state === "DONE" ? "Done for the day"
    : live ? `Buy ${side} — in at ${money(a.plan?.entry)}`
    : a.state === "READY" ? `Get ready — ${side}`
    : a.state === "WATCH" ? `${calls ? "Calls" : "Puts"} only — wait for the pullback`
    : pre ? `${calls ? "Calls" : "Puts"} setup — wait for the open`
    : "No trade";
  const outline = `border-2 bg-background ${calls ? "border-long text-long" : "border-short text-short"}`;
  const banner = live ? (calls ? "bg-long text-background" : "bg-short text-background")
    : a.state === "READY" ? "bg-ready text-background"
    : a.state === "WATCH" || pre ? outline
    : "bg-muted text-foreground";
  const tile = "rounded-lg border border-divider bg-background px-3 py-2";
  return (
    <section aria-label={`${a.symbol} detail`} className={`grid min-w-0 gap-4 p-3 sm:p-5 ${box}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-2xl font-bold">{a.symbol}</h2>
        <span className="text-2xl font-bold tabular-nums">{money(a.price)}</span>
        {onRemove && <button type="button" onClick={onRemove} className="ml-auto rounded-full border border-pill bg-card px-3 py-1 text-[12.5px] font-semibold text-muted-foreground shadow-box">Remove from board</button>}
      </div>

      <div role="status" className={`rounded-lg px-4 py-3 shadow-box ${banner}`}>
        <p className="text-[22px] font-bold leading-tight sm:text-[26px]">{head}</p>
        <p className="text-[14px] font-semibold opacity-90">{live && a.plan ? `${TRIGGER_WORD[a.plan.trigger]} · ${a.reason}` : a.reason}</p>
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

      <ul aria-label="The gate" className="grid gap-2 sm:grid-cols-3">
        {gateChecks(a, levelSet).map((c) => (
          <li key={c.label} className={`flex gap-2.5 ${tile}`}>
            <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[12px] font-bold text-background ${c.ok == null ? "bg-muted-foreground" : c.ok ? "bg-long" : "bg-short"}`}>{c.ok == null ? "–" : c.ok ? "✓" : "✕"}</span>
            <span className="min-w-0"><span className="block text-[13.5px] font-bold">{c.label}<span className="sr-only">: {c.ok == null ? "not yet known" : c.ok ? "passed" : "failed"}</span></span><span className="block text-[12.5px] text-muted-foreground">{c.note}</span></span>
          </li>
        ))}
      </ul>

      <LevelsChart a={a} />
    </section>
  );
}


/** One side of the day's movers: each stock with its move, the levels it closed beyond and today's session as a line. */
function MoverList({ title, up, list, picked, onOpen }: { title: string; up: boolean; list: Mover[]; picked: string; onOpen: (symbol: string) => void }) {
  const [page, setPage] = useState(0);
  const per = ELLY_CONFIG.moversPerPage, pages = Math.max(1, Math.ceil(list.length / per)), at = Math.min(page, pages - 1);
  const tone = up ? "text-long" : "text-short";
  return (
    <div className="grid content-start gap-1" data-side={up ? "bull" : "bear"}>
      <h3 className={`text-[15px] font-bold ${tone}`}><span aria-hidden="true" className="mr-1 text-[12px]">{up ? "▲" : "▼"}</span>{title} <span className="tabular-nums">{list.length}</span></h3>
      {list.length === 0 && <p className="py-2 text-[13.5px] text-muted-foreground">{up ? "Nothing has closed above yesterday's high and the premarket high." : "Nothing has closed below yesterday's low and the premarket low."}</p>}
      <ol className="divide-y divide-divider">
        {list.slice(at * per, at * per + per).map((m) => (
          <li key={m.symbol}>
            <button type="button" onClick={() => onOpen(m.symbol)} aria-pressed={picked === m.symbol} aria-label={`${m.symbol} ${pct(m.changePct)} — open its chart`} className={`grid w-full grid-cols-[minmax(0,1fr)_minmax(6.5rem,42%)] items-center gap-x-3 rounded-md px-1 py-2.5 text-left ${picked === m.symbol ? "bg-muted" : ""}`}>
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2"><span className={`text-[16px] font-bold ${tone}`}>{m.symbol}</span><span className={`text-[15px] font-bold tabular-nums ${tone}`}>{pct(m.changePct)}</span><span className="text-[13px] font-bold tabular-nums">${money(m.price)}</span></span>
                <span className={`block text-[11.5px] font-bold uppercase tracking-wide ${tone}`}>{up ? "Above PDH + PMH" : "Below PDL + PML"} · since {clock(m.since)}</span>
                <span className="block truncate text-[12px] tabular-nums text-muted-foreground">{up ? "PDH" : "PDL"} {money(m.pd)} · {up ? "PMH" : "PML"} {money(m.pm)}</span>
              </span>
              <MoverLine m={m} />
            </button>
          </li>
        ))}
      </ol>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-1 text-[13px] font-semibold">
          <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Previous</button>
          <span className="tabular-nums text-muted-foreground">{at + 1} / {pages}</span>
          <button type="button" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}

/** Today's regular session as a line, with the level it closed beyond dashed. */
function MoverLine({ m }: { m: Mover }) {
  const W = 200, H = 52, pts = m.line;
  if (pts.length < 2) return <span />;
  const lo = Math.min(m.level, ...pts), hi = Math.max(m.level, ...pts);
  const x = (i: number) => (i / (pts.length - 1)) * W, y = (p: number) => 3 + ((hi - p) / (hi - lo || 1)) * (H - 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-13 w-full" role="img" aria-label={`${m.symbol} price through today's session`}>
      <line x1={0} x2={W} y1={y(m.level)} y2={y(m.level)} strokeDasharray="3 4" strokeWidth={1} vectorEffect="non-scaling-stroke" className="stroke-muted-foreground" />
      <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ")} fill="none" strokeWidth={1.8} vectorEffect="non-scaling-stroke" className={m.dir === "LONG" ? "stroke-long" : "stroke-short"} />
    </svg>
  );
}

/** The premarket and today's session as one small line, with yesterday's close dashed and the open marked. */
function RipeCard({ r, on, onOpen }: { r: Ripe; on: boolean; onOpen: () => void }) {
  const long = r.dir === "LONG", tone = long ? "text-long" : "text-short", l = r.live;
  const tag = r.status === "FRESH" ? "At the pullback now" : r.status === "TAP" ? `Tapping the 8 EMA — wait for the ${long ? "higher low" : "rejection wick"}` : r.status === "WAIT" ? "Extended — wait for the pullback" : "Wait for the open";
  const setup = l ? `${l.setup === "L" ? `L entry · ${l.triggerName} retest` : "E entry · 8 EMA tap"} $${money(l.trigger)}` : r.pick ? `${pct(r.pick.thruPct)} beyond yesterday's ${long ? "high" : "low"} $${money(r.pick.level)}` : "";
  return (
    <li>
      <button type="button" onClick={onOpen} aria-pressed={on} className={`grid h-full w-full gap-1 rounded-lg border-[1.5px] border-l-[5px] p-2.5 text-left shadow-box ${long ? "border-l-long" : "border-l-short"} ${on ? "border-brand bg-muted" : "border-edge bg-card"}`}>
        <span className="flex flex-wrap items-baseline gap-x-2"><span className={`text-[16px] font-bold ${tone}`}>{r.symbol}</span><span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-background ${long ? "bg-long" : "bg-short"}`}>{long ? "Calls" : "Puts"}</span><span className={`text-[13px] font-bold tabular-nums ${tone}`}>Gap {pct(r.gapPct)}</span><span className="ml-auto text-[12.5px] font-semibold tabular-nums">${money(r.price)} <span className={r.changePct >= 0 ? "text-long" : "text-short"}>{pct(r.changePct)}</span></span></span>
        <span className={`text-[12.5px] font-bold ${r.status === "FRESH" || r.status === "TAP" ? tone : "text-muted-foreground"}`}>{tag}</span>
        <span className="truncate text-[12.5px] tabular-nums text-muted-foreground">{setup}</span>
        {l && (l.stop != null || l.target != null) && <span className="truncate text-[12px] tabular-nums text-muted-foreground">{l.stop != null ? `Stop ≈ $${money(l.stop)}` : ""}{l.stop != null && l.target != null ? " · " : ""}{l.target != null ? `Target 1 ≈ $${money(l.target)}` : ""}</span>}
      </button>
    </li>
  );
}

function GapLine({ g }: { g: Gap }) {
  const W = 200, H = 44, pts = g.line;
  if (pts.length < 2) return <span className="hidden sm:block" />;
  const lo = Math.min(g.prev, ...pts), hi = Math.max(g.prev, ...pts);
  const x = (i: number) => (i / (pts.length - 1)) * W, y = (p: number) => 3 + ((hi - p) / (hi - lo || 1)) * (H - 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="hidden h-11 w-full sm:block" role="img" aria-label={`${g.symbol} price since the start of premarket`}>
      <line x1={0} x2={W} y1={y(g.prev)} y2={y(g.prev)} strokeDasharray="3 4" strokeWidth={1} vectorEffect="non-scaling-stroke" className="stroke-muted-foreground" />
      {g.pmCount > 0 && g.pmCount < pts.length && <line x1={x(g.pmCount)} x2={x(g.pmCount)} y1={0} y2={H} strokeWidth={1} vectorEffect="non-scaling-stroke" className="stroke-divider" />}
      <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ")} fill="none" strokeWidth={1.6} vectorEffect="non-scaling-stroke" className={g.gapPct > 0 ? "stroke-long" : "stroke-short"} />
    </svg>
  );
}

/** Today's regular-session 10-minute candles, drawn at the box's real size so they stay tall and sharp. */
function LevelsChart({ a }: { a: Analysis }) {
  const holder = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(900);
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const fit = () => setW(Math.max(300, Math.round(el.clientWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 640 ? 380 : 500, padR = 78, padY = 22;
  const bars = a.candles;
  const lines = [
    { p: a.levels.PDH, label: "PDH", cls: "stroke-ema-21 fill-ema-21", dash: "" },
    { p: a.levels.PDL, label: "PDL", cls: "stroke-ema-21 fill-ema-21", dash: "" },
    { p: a.levels.PMH, label: "PMH", cls: "stroke-long fill-long", dash: "" },
    { p: a.levels.PML, label: "PML", cls: "stroke-short fill-short", dash: "" },
    ...(a.plan ? [{ p: a.plan.stop, label: "Stop", cls: "stroke-short fill-short", dash: "6 4" }] : []),
  ].filter((l): l is { p: number; label: string; cls: string; dash: string } => l.p != null);
  const hod = bars.length ? Math.max(...bars.map((b) => b.h)) : 0, lod = bars.length ? Math.min(...bars.map((b) => b.l)) : 0;
  // The price scale hugs the candles so they fill the height; only a level right beside today's range
  // widens it. Far-off levels do not widen the scale, and the moving lines are clipped at the edge.
  const reach = (hod - lod) * 0.2 || hod * 0.001 || 1;
  const near = lines.filter((l) => l.p <= hod + reach && l.p >= lod - reach);
  const all = [hod, lod, ...near.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const y = (p: number) => padY + ((hi - p) / (hi - lo || 1)) * (H - 2 * padY);
  // Candles share the full width: wide early in the day, narrowing as the session fills in.
  const slots = Math.max(14, bars.length + 1), step = (W - padR) / slots, body = Math.min(26, Math.max(3, step * 0.72));
  const x = (i: number) => (i + 0.5) * step;
  const path = (value: (b: Analysis["candles"][number]) => number | null) => {
    let d = "", pen = false;
    bars.forEach((b, i) => { const v = value(b); if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `; pen = true; });
    return d;
  };
  const last = bars[bars.length - 1];
  const labels = near.map((l) => ({ text: `${l.label} ${money(l.p)}`, at: y(l.p), cls: l.cls })).sort((p, q) => p.at - q.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 13) labels[i]!.at = labels[i - 1]!.at + 13;
  const hi_i = bars.findIndex((b) => b.h === hod), lo_i = bars.findIndex((b) => b.l === lod);
  // Today's entries, each on the 10-minute candle it fired in.
  const entries = a.alerts.flatMap((al) => {
    const i = al.kind === "TRIGGER" && al.plan ? bars.findIndex((b) => b.t === Math.floor(al.t / 600) * 600) : -1;
    return i >= 0 && al.plan ? [{ i, id: al.id, t: al.t, plan: al.plan }] : [];
  });
  // Calls sit under their candle pointing up, puts above it pointing down; labels of entries close together are stacked.
  const marks: { id: string; up: boolean; s: number; cx: number; tip: number; ly: number; entry: number; at: string; anchor: "start" | "middle" | "end" }[] = [];
  for (const e of entries) {
    const up = e.plan.dir === "LONG", b = bars[e.i]!, cx = x(e.i), s = up ? 1 : -1;
    const tip = up ? Math.min(H - 40, y(b.l) + 5) : Math.max(40, y(b.h) - 5);
    let ly = tip + s * 14 + (up ? 9 : 0);
    for (const m of marks) if (Math.abs(m.cx - cx) < 130 && Math.abs(m.ly - ly) < 14) ly = m.ly + s * 14;
    marks.push({ id: e.id, up, s, cx, tip, ly, entry: e.plan.entry, at: clock(e.t), anchor: cx < 70 ? "start" : cx > W - padR - 70 ? "end" : "middle" });
  }
  const clip = `elly-clip-${a.symbol.replace(/[^A-Z0-9]/g, "")}`;
  return (
    <div ref={holder} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 overflow-hidden">
      {bars.length < 2 || !last ? <p className="rounded-md bg-background p-6 text-center text-[13.5px] text-muted-foreground">The chart starts once the 09:30 ET session has two 10-minute candles.</p> : (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block rounded-md bg-background" role="img" aria-label={`${a.symbol} 10-minute candles for today's regular session with PDH, PDL, PMH, PML, the 8 EMA, the 21 EMA, VWAP and today's entries`}>
        <defs><clipPath id={clip}><rect x={0} y={0} width={W - padR} height={H} /></clipPath></defs>
        {near.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={y(l.p)} y2={y(l.p)} strokeWidth={l.dash ? 1.5 : 1.2} strokeDasharray={l.dash} className={l.cls} />)}
        {bars.map((b, i) => (
          <g key={b.t} className={b.c >= b.o ? "stroke-long fill-long" : "stroke-short fill-short"}>
            <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} strokeWidth={1.6} />
            <rect x={x(i) - body / 2} y={y(Math.max(b.o, b.c))} width={body} height={Math.max(1.5, Math.abs(y(b.o) - y(b.c)))} stroke="none" />
          </g>
        ))}
        <g clipPath={`url(#${clip})`} fill="none">
          <path d={path((b) => b.vwap)} strokeWidth={2} strokeDasharray="7 5" className="stroke-vwap" />
          <path d={path((b) => b.e21)} strokeWidth={2} className="stroke-ema-21" />
          <path d={path((b) => b.e8)} strokeWidth={2.4} className="stroke-ema-8" />
        </g>
        <text x={x(hi_i)} y={Math.max(10, y(hod) - 5)} textAnchor="middle" className="fill-muted-foreground text-[10px] font-bold">HOD</text>
        <text x={x(lo_i)} y={Math.min(H - 2, y(lod) + 13)} textAnchor="middle" className="fill-muted-foreground text-[10px] font-bold">LOD</text>
        {marks.map((m) => (
          <g key={m.id} data-entry={m.up ? "LONG" : "SHORT"} className={m.up ? "fill-long stroke-long" : "fill-short stroke-short"}>
            <circle cx={m.cx} cy={y(m.entry)} r={4.5} strokeWidth={2} className="fill-background" />
            <path d={`M${m.cx},${m.tip} l-6,${m.s * 10} h12 z`} stroke="none" />
            <text x={m.cx} y={m.ly} textAnchor={m.anchor} strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className="stroke-background text-[11px] font-bold tabular-nums">{m.up ? "Calls" : "Puts"} {money(m.entry)} · {m.at}</text>
          </g>
        ))}
        {labels.map((l) => <text key={l.text} x={W - padR + 5} y={l.at + 3} className={`text-[10.5px] font-semibold ${l.cls.replace(/stroke-\S+\s*/, "")}`}>{l.text}</text>)}
        <line x1={x(bars.length - 1)} x2={W - padR} y1={y(last.c)} y2={y(last.c)} strokeWidth={1} strokeDasharray="1 3" className="stroke-foreground" />
        <rect x={W - padR + 2} y={y(last.c) - 9} width={padR - 6} height={18} rx={9} className="fill-foreground" />
        <text x={W - padR / 2 - 1} y={y(last.c) + 4} textAnchor="middle" className="fill-background text-[11px] font-bold tabular-nums">{money(last.c)}</text>
      </svg>
      )}
      <p className="flex flex-wrap gap-x-4 text-[12px] font-semibold text-muted-foreground">
        <span><span className="text-ema-8">▬</span> 8 EMA</span><span><span className="text-ema-21">▬</span> 21 EMA</span><span><span className="text-vwap">┅</span> VWAP</span><span><span className="text-ema-21">━</span> PDH / PDL</span><span><span className="text-long">━</span> PMH</span><span><span className="text-short">━</span> PML</span><span><span className="text-long">▲</span> calls entry</span><span><span className="text-short">▼</span> puts entry</span><span>10-minute candles · 09:30–16:00 ET</span>
      </p>
    </div>
  );
}
