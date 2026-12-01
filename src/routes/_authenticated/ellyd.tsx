import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackToTop, BriefNotice, PageSelect, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { DEFAULT_SETTINGS, ELLY_CONFIG, type Gates, type LevelSet, type Mode, type ScaleOut, type Settings } from "@/lib/elly/config";
import { loadDaily, loadFiveMinute, loadGapFeeds, loadOneMinute } from "@/lib/elly/data";
import { gapOf, rankGaps, type Gap, type GapSide } from "@/lib/elly/gaps";
import { POTTER_ALL } from "@/lib/potter/watchlist";
import { analyze, clock, dayStatus, et, rankBoard, type Alert, type Analysis, type EBar, type Plan, type State, type Trade } from "@/lib/elly/engine";

const TITLE = "EllyD — LE Model live board";
const DESCRIPTION = "Live 10-minute LE Model board: the strongest premarket gappers, four levels, the break, the pullback entry, and the trade plan for each alert.";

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

const WATCH_KEY = "ellyd.watch", SETTINGS_KEY = "ellyd.settings", TRADES_KEY = "ellyd.trades", SIZE_KEY = "ellyd.size";
const PINNED = ["SPY", "QQQ"];
const STARTER = ["NVDA", "TSLA", "AAPL", "META", "AMZN", "MSFT", "AMD"];
const MAX_EXTRA = 30;
const REFRESH_MS = 60_000;
const WORKERS = 6;
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
type Feed = { five: EBar[]; daily: EBar[]; one: EBar[] };
/** Feeds kept while the tab is open, so coming back to this page shows the board at once. */
let lastFeeds: Record<string, Feed> = {};
let lastGaps: Gap[] = [];
/** The gappers list is scanned across the All stock list plus the two index funds. */
const GAP_UNIVERSE: readonly string[] = [...PINNED, ...POTTER_ALL];
const GAP_SIDES: [GapSide, string][] = [["ALL", "All"], ["UP", "Gap up"], ["DOWN", "Gap down"]];
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}%`;

const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}`;
const dollars = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(0)}`;
const STATE_WORD: Record<State, string> = { CHOP: "No trade", WATCH: "Watch", READY: "Ready", TRIGGERED: "Triggered", DONE: "Done" };
const DAY_WORD = { INSIDE: "Inside", OUTSIDE_BULL: "Outside ↑", OUTSIDE_BEAR: "Outside ↓", OUTSIDE_BOTH: "Outside ↑↓" } as const;
const TRIGGER_WORD = { L: "Level retest", E: "8 EMA tap", "3M": "3-minute open" } as const;
const LEVEL_SETS: [LevelSet, string, string][] = [
  ["ALL4", "All 4", "Strict: both the premarket level and the previous-day level must be cleared."],
  ["EITHER", "Either", "A break of the premarket level or the previous-day level arms the setup."],
  ["PD_ONLY", "PD only", "Indices mode: premarket levels are ignored, only PDH/PDL breaks count."],
];
const SCALE_OUTS: [ScaleOut, string][] = [["HALF", "Sell half"], ["TWO_THIRDS", "Sell 2 of 3"], ["THIRDS", "Thirds"]];
const MODES: [Mode, string, string][] = [
  ["STANDARD", "Standard", "The normal model."],
  ["SCALP", "Scalp", "Purple Profits: needs risk:reward of 2.0 or better; trades expected under 30 minutes."],
  ["ZERO_DTE", "0DTE", "Indices only, A+ setups only, half size, nothing after 12:30."],
];
const GATE_NAMES: [keyof Gates, string][] = [
  ["threeTrade", "Three Trade Rule"], ["dailyLoss", "−5% daily loss"], ["giveBack", "Give-Back Rule"],
  ["ruleOfThrees", "Rule of Threes"], ["indexSanity", "SPY/QQQ sanity"], ["riskReward", "Risk:reward"],
];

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

function EllyPage() {
  const [dark, toggleTheme] = usePageTheme();
  const [extras, setExtras] = useState<string[]>(STARTER);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [mySize, setMySize] = useState("");
  const [ready, setReady] = useState(false);
  const [feeds, setFeeds] = useState<Record<string, Feed>>(() => lastFeeds);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [updatedAt, setUpdatedAt] = useState("");
  const [picked, setPicked] = useState("");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [everything, setEverything] = useState(false);
  const [tradeSym, setTradeSym] = useState("");
  const [tradePnl, setTradePnl] = useState("");
  const [canNotify, setCanNotify] = useState(false);
  const [gaps, setGaps] = useState<Gap[]>(() => lastGaps);
  const [gapSide, setGapSide] = useState<GapSide>("ALL");
  const [gapPage, setGapPage] = useState(0);
  const [gapsFailed, setGapsFailed] = useState(false);
  const runId = useRef(0);
  const seen = useRef<Set<string> | null>(null);
  const watchlist = useMemo(() => [...PINNED, ...extras], [extras]);

  useEffect(() => {
    try {
      const w: unknown = JSON.parse(window.localStorage.getItem(WATCH_KEY) ?? "null");
      if (Array.isArray(w)) setExtras([...new Set(w.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !PINNED.includes(s)))].slice(0, MAX_EXTRA));
      const s: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null");
      if (s && typeof s === "object") {
        const saved = s as Partial<Settings>;
        setSettings({ ...DEFAULT_SETTINGS, ...saved, scaleOut: SCALE_OUTS.some((o) => o[0] === saved.scaleOut) ? saved.scaleOut! : DEFAULT_SETTINGS.scaleOut, gates: { ...DEFAULT_SETTINGS.gates, ...(saved.gates ?? {}) } });
      }
      // Trades belong to one trading day: a log from another day starts empty.
      const t: unknown = JSON.parse(window.localStorage.getItem(TRADES_KEY) ?? "null");
      const log = t as { day?: string; trades?: Trade[] } | null;
      if (log && log.day === et(Date.now() / 1000).day && Array.isArray(log.trades)) setTrades(log.trades.filter((x) => typeof x?.symbol === "string" && Number.isFinite(x?.pnl) && Number.isFinite(x?.t)));
      setMySize(window.localStorage.getItem(SIZE_KEY) ?? "");
      setCanNotify(typeof Notification !== "undefined" && Notification.permission === "granted");
    } catch { /* keep the defaults */ }
    setReady(true);
  }, []);
  const store = (key: string, value: unknown) => { try { window.localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value)); } catch { /* storage is optional */ } };
  const saveExtras = (list: string[]) => { setExtras(list); store(WATCH_KEY, list); };
  const saveSettings = (next: Settings) => { setSettings(next); store(SETTINGS_KEY, next); };
  const saveTrades = (list: Trade[]) => { setTrades(list); store(TRADES_KEY, { day: et(Date.now() / 1000).day, trades: list }); };

  const refresh = useCallback(async (list: string[]) => {
    const id = ++runId.current;
    setBusy(true);
    const nowMin = et(Date.now() / 1000).min;
    // The 1-minute feed is only read for the opening 3-minute trigger.
    const opening = nowMin >= ELLY_CONFIG.open && nowMin < ELLY_CONFIG.threeMinEntryEnd;
    const got: Record<string, Feed> = {}, bad: string[] = [];
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const sym = list[next++]!;
        try {
          const [five, daily, one] = await Promise.all([loadFiveMinute(sym), loadDaily(sym), opening ? loadOneMinute(sym).catch(() => []) : Promise.resolve([])]);
          got[sym] = { five, daily, one };
        } catch { bad.push(sym); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(WORKERS, list.length) }, worker));
    if (id !== runId.current) return;
    lastFeeds = got;
    setFeeds(got);
    setFailed(bad);
    setUpdatedAt(new Date().toLocaleTimeString("en-US", { hour12: false, timeZone: "America/New_York" }));
    setBusy(false);
  }, []);

  useEffect(() => {
    if (!ready) return;
    void refresh(watchlist);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(watchlist); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [ready, watchlist, refresh]);

  // Premarket gappers: every two minutes before the bell, every five after it (the gap itself is then fixed).
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const scan = async () => {
      try {
        const found = (await loadGapFeeds(GAP_UNIVERSE)).flatMap((f) => { const g = gapOf(f); return g ? [g] : []; });
        if (!alive) return;
        lastGaps = found;
        setGaps(found);
        setGapsFailed(false);
      } catch { if (alive) setGapsFailed(true); }
    };
    void scan();
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks++;
      if (document.visibilityState !== "visible") return;
      if (ticks % (et(Date.now() / 1000).min < ELLY_CONFIG.open ? 2 : 5) === 0) void scan();
    }, REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [ready]);
  const strong = useMemo(() => rankGaps(gaps, ELLY_CONFIG.gapMinPct, gapSide), [gaps, gapSide]);
  const gapPages = Math.max(1, Math.ceil(strong.length / ELLY_CONFIG.gapsPerPage));
  const gapAt = Math.min(gapPage, gapPages - 1);
  const gapAsOf = gaps.reduce((m, g) => Math.max(m, g.at), 0);
  const watchGap = (sym: string) => {
    if (!watchlist.includes(sym)) {
      if (extras.length >= MAX_EXTRA) { setNote(`The board holds ${MAX_EXTRA} tickers — remove one first`); return; }
      saveExtras([...extras, sym]);
    }
    setPicked(sym);
  };

  const day = useMemo(() => dayStatus(trades, settings.accountSize, settings.gates), [trades, settings.accountSize, settings.gates]);
  const rows = useMemo(() => {
    const side = (sym: string) => { const f = feeds[sym]; return f ? analyze({ symbol: sym, fiveMin: f.five, daily: f.daily, settings }).sides : []; };
    const index = { spy: side("SPY"), qqq: side("QQQ") };
    return rankBoard(watchlist.flatMap((sym) => {
      const f = feeds[sym];
      if (!f) return [];
      const stops = [day.doneAt, day.symbolDoneAt[sym]].filter((x): x is number => x != null);
      return [analyze({ symbol: sym, fiveMin: f.five, daily: f.daily, ...(f.one.length ? { oneMin: f.one } : {}), index, settings, doneAt: stops.length ? Math.min(...stops) : null })];
    }));
  }, [feeds, watchlist, settings, day]);
  const alerts = useMemo(() => rows.flatMap((r) => r.alerts).sort((a, b) => b.t - a.t), [rows]);
  const shownAlerts = everything ? alerts : alerts.filter((a) => a.kind !== "STATE");
  const selected = rows.find((r) => r.symbol === picked) ?? rows[0];
  // The newest trigger is announced while it is fresh (its 5-minute bar plus the freshness window).
  const nowSec = Date.now() / 1000;
  const fresh = alerts.find((a) => a.kind === "TRIGGER" && nowSec - a.t <= ELLY_CONFIG.freshSec + 300);

  useEffect(() => {
    if (!rows.length) return;
    const first = seen.current == null;
    const known = seen.current ?? new Set<string>();
    seen.current = known;
    for (const a of alerts) {
      if (a.kind !== "TRIGGER") continue;
      const key = `${a.symbol}-${a.t}`;
      if (known.has(key)) continue;
      known.add(key);
      if (Date.now() / 1000 - a.t > ELLY_CONFIG.freshSec + 300) continue;
      if (settings.sound && !first) beep(Boolean(a.plan?.aPlus));
      if (canNotify) { try { new Notification(a.text, { body: a.plan ? `Stop ${money(a.plan.stop)} · Target 1 ${money(a.plan.t1)}${a.plan.aPlus ? " · A+" : ""}` : "" }); } catch { /* notifications are optional */ } }
    }
  }, [alerts, rows.length, settings.sound, canNotify]);

  const add = () => {
    const typed = [...new Set(draft.toUpperCase().split(/[\s,]+/).filter((s) => TICKER.test(s)))];
    const already = typed.filter((s) => watchlist.includes(s));
    const syms = typed.filter((s) => !watchlist.includes(s));
    if (syms.length) saveExtras([...extras, ...syms].slice(0, MAX_EXTRA));
    setNote(already.length ? `Already on the list: ${already.join(", ")}` : "");
    setDraft("");
  };
  const logTrade = () => {
    const sym = tradeSym.trim().toUpperCase(), pnl = Number(tradePnl);
    if (!TICKER.test(sym) || !tradePnl.trim() || !Number.isFinite(pnl)) { setNote("Enter a ticker and the trade's profit or loss in dollars"); return; }
    saveTrades([...trades, { symbol: sym, pnl, t: Math.floor(Date.now() / 1000) }]);
    setTradeSym(""); setTradePnl(""); setNote("");
  };
  const askNotify = async () => {
    if (typeof Notification === "undefined") { setNote("This browser has no notifications"); return; }
    setCanNotify((await Notification.requestPermission()) === "granted");
  };
  const pill = (on: boolean) => `rounded-full border shadow-box px-3 py-1 text-[13px] font-semibold ${on ? "border-brand bg-brand text-background" : "border-pill bg-card text-muted-foreground"}`;
  const box = "rounded-lg border-[1.5px] border-edge bg-card shadow-box";
  const attempts = Object.entries(trades.reduce<Record<string, number>>((acc, t) => ({ ...acc, [t.symbol]: (acc[t.symbol] ?? 0) + 1 }), {}));
  const toLossLine = day.pnl - day.lossLimit;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-divider px-3 py-2.5 shadow-box sm:px-6 sm:py-3">
        <PageSelect page="ellyd" />
        <p className="order-last min-w-0 basis-full text-[12.5px] text-muted-foreground sm:order-none sm:basis-auto sm:text-[13px]" role="status">
          {updatedAt ? `Updated ${updatedAt} ET · 10-minute chart · refreshes every minute · prices delayed ~15 min` : "Loading prices…"}
        </p>
        <div className="ml-auto flex items-center gap-2">
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
          <button type="button" onClick={() => void refresh(watchlist)} disabled={busy} className="rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold shadow-box disabled:opacity-50 sm:px-4">Refresh</button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1200px] gap-5 px-3 py-4 sm:gap-7 sm:px-6 sm:py-6">
        {day.done && <p role="alert" className="rounded-lg border-[1.5px] border-short bg-card p-3 text-[15px] font-bold text-short shadow-box sm:p-4">Done for the day — {day.reason}. No more alerts today.</p>}
        {fresh?.plan && !day.done && (
          <button type="button" onClick={() => setPicked(fresh.symbol)} className={`rounded-lg p-3 text-left text-background shadow-box sm:p-4 ${fresh.dir === "SHORT" ? "bg-short" : "bg-long"}`}>
            <span className="block text-[17px] font-bold sm:text-xl">{fresh.plan.aPlus ? "A+ · " : ""}{fresh.text}</span>
            <span className="block text-[13.5px] font-semibold">{clock(fresh.t)} ET · Stop {money(fresh.plan.stop)} · Target 1 {money(fresh.plan.t1)} · R:R {fresh.plan.rr.toFixed(1)} · {fresh.plan.size}</span>
          </button>
        )}

        <section aria-label="Premarket gappers" className={`grid gap-3 p-3 sm:p-4 ${box}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-1 text-lg font-bold">Premarket gappers</h2>
            {GAP_SIDES.map(([v, name]) => <button key={v} type="button" aria-pressed={gapSide === v} onClick={() => { setGapSide(v); setGapPage(0); }} className={pill(gapSide === v)}>{name}</button>)}
            <p className="basis-full text-[13px] text-muted-foreground sm:ml-auto sm:basis-auto">
              {gaps.length ? `${strong.length} of ${gaps.length} stocks gapped ${ELLY_CONFIG.gapMinPct}% or more · biggest first · as of ${clock(gapAsOf)} ET` : gapsFailed ? "Premarket prices did not load — trying again shortly" : "Scanning the premarket…"}
            </p>
          </div>
          {gaps.length > 0 && strong.length === 0 && <p className="text-[14px] text-muted-foreground">No gaps of {ELLY_CONFIG.gapMinPct}% or more right now.</p>}
          {strong.length > 0 && (
            <ol className="divide-y divide-divider">
              {strong.slice(gapAt * ELLY_CONFIG.gapsPerPage, (gapAt + 1) * ELLY_CONFIG.gapsPerPage).map((g, i) => {
                const up = g.gapPct > 0, tone = up ? "text-long" : "text-short", on = watchlist.includes(g.symbol);
                return (
                  <li key={g.symbol} className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[2rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto]">
                    <span className="text-[12px] font-bold tabular-nums text-muted-foreground">#{gapAt * ELLY_CONFIG.gapsPerPage + i + 1}</span>
                    <div className="min-w-0">
                      <p className={`text-[16px] font-bold ${tone}`}><span aria-hidden="true" className="mr-1 text-[11px]">{up ? "▲" : "▼"}</span>{g.symbol}</p>
                      <p className="truncate text-[12px] text-muted-foreground">{g.name}</p>
                      <p className="text-[13px] tabular-nums"><span className="font-bold">${money(g.price)}</span> <span className="text-muted-foreground">· was ${money(g.prev)}{g.line.length > g.pmCount ? ` · ${pct(g.sincePct)} since the open` : ""}</span></p>
                    </div>
                    <GapLine g={g} />
                    <div className="col-span-2 col-start-2 grid gap-1 sm:col-span-1 sm:col-start-auto">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Gap <span className={`ml-1 text-[15px] tabular-nums ${tone}`}>{pct(g.gapPct)}</span></p>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${up ? "bg-long" : "bg-short"}`} style={{ width: `${Math.min(100, (Math.abs(g.gapPct) / Math.max(1, Math.abs(strong[0]?.gapPct ?? 1))) * 100)}%` }} /></div>
                    </div>
                    <button type="button" onClick={() => watchGap(g.symbol)} aria-label={on ? `Show ${g.symbol} chart` : `Add ${g.symbol} to the board`} className={`col-start-3 row-start-1 rounded-full border px-3 py-1 text-[12.5px] font-semibold shadow-box sm:col-start-auto sm:row-start-auto ${on ? "border-pill bg-card text-muted-foreground" : "border-brand bg-brand text-background"}`}>{on ? "On board" : "+ Board"}</button>
                  </li>
                );
              })}
            </ol>
          )}
          {gapPages > 1 && (
            <div className="flex items-center justify-center gap-3 text-[13px] font-semibold">
              <button type="button" disabled={gapAt === 0} onClick={() => setGapPage(gapAt - 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Previous</button>
              <span className="tabular-nums text-muted-foreground">{gapAt + 1} / {gapPages}</span>
              <button type="button" disabled={gapAt >= gapPages - 1} onClick={() => setGapPage(gapAt + 1)} className="rounded-full border border-pill bg-card px-3 py-1 shadow-box disabled:opacity-40">Next</button>
            </div>
          )}
        </section>

        <section aria-label="Watchlist" className="grid gap-2">
          <h2 className="text-[13px] font-bold text-muted-foreground">Watchlist</h2>
          <div className="flex flex-wrap items-center gap-2">
            {PINNED.map((sym) => <span key={sym} className="rounded-full border border-brand bg-brand px-3 py-1 text-[13px] font-semibold text-background shadow-box">{sym}</span>)}
            {extras.map((sym) => (
              <span key={sym} className="inline-flex items-center gap-1 rounded-full border border-pill bg-card py-1 pl-3 pr-1 text-[13px] font-semibold shadow-box">
                {sym}
                <button type="button" aria-label={`Remove ${sym}`} onClick={() => saveExtras(extras.filter((s) => s !== sym))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button>
              </span>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add tickers" aria-label="Add tickers" className="w-32 rounded-full border border-pill bg-card px-3 py-1 text-[13px] shadow-box" />
              <button type="submit" className="rounded-full bg-foreground px-3 py-1 text-[13px] font-semibold text-background shadow-box">Add</button>
            </form>
          </div>
        </section>

        <section aria-label="Settings" className="grid gap-2">
          <button type="button" aria-expanded={settingsOpen} aria-controls="elly-settings" onClick={() => setSettingsOpen(!settingsOpen)} className="inline-flex items-center gap-2 justify-self-start rounded-full border border-pill bg-card px-3 py-1 text-[13px] font-semibold shadow-box">
            Settings · {LEVEL_SETS.find((l) => l[0] === settings.levelSet)?.[1]} · {MODES.find((m) => m[0] === settings.mode)?.[1]}
            <span aria-hidden="true" className={`text-[10px] text-muted-foreground transition-transform ${settingsOpen ? "rotate-180" : ""}`}>▼</span>
          </button>
          {settingsOpen && (
            <div id="elly-settings" className={`grid gap-4 p-3 text-[13.5px] sm:p-4 ${box}`}>
              <div role="group" aria-label="Levels" className="grid gap-1.5">
                <div className="flex flex-wrap items-center gap-2"><span className="w-24 font-bold text-muted-foreground">Levels</span>{LEVEL_SETS.map(([v, name]) => <button key={v} type="button" aria-pressed={settings.levelSet === v} onClick={() => saveSettings({ ...settings, levelSet: v })} className={pill(settings.levelSet === v)}>{name}</button>)}</div>
                <p className="text-muted-foreground">{LEVEL_SETS.find((l) => l[0] === settings.levelSet)?.[2]}</p>
              </div>
              <div role="group" aria-label="Mode" className="grid gap-1.5">
                <div className="flex flex-wrap items-center gap-2"><span className="w-24 font-bold text-muted-foreground">Mode</span>{MODES.map(([v, name]) => <button key={v} type="button" aria-pressed={settings.mode === v} onClick={() => saveSettings({ ...settings, mode: v })} className={pill(settings.mode === v)}>{name}</button>)}</div>
                <p className="text-muted-foreground">{MODES.find((m) => m[0] === settings.mode)?.[2]}</p>
              </div>
              <div role="group" aria-label="Scale out" className="flex flex-wrap items-center gap-2">
                <span className="w-24 font-bold text-muted-foreground">Scale out</span>
                {SCALE_OUTS.map(([v, name]) => <button key={v} type="button" aria-pressed={settings.scaleOut === v} onClick={() => saveSettings({ ...settings, scaleOut: v })} className={pill(settings.scaleOut === v)}>{name}</button>)}
              </div>
              <div role="group" aria-label="Extras" className="flex flex-wrap items-center gap-2">
                <span className="w-24 font-bold text-muted-foreground">Extras</span>
                <button type="button" aria-pressed={settings.tango} onClick={() => saveSettings({ ...settings, tango: !settings.tango })} className={pill(settings.tango)}>Tango (30m must agree)</button>
                <button type="button" aria-pressed={settings.earlyStack} onClick={() => saveSettings({ ...settings, earlyStack: !settings.earlyStack })} className={pill(settings.earlyStack)}>Early stack (20 EMA + VWAP)</button>
                <button type="button" aria-pressed={settings.noTradeDay} onClick={() => saveSettings({ ...settings, noTradeDay: !settings.noTradeDay })} className={pill(settings.noTradeDay)}>No-trade day (FOMC / CPI / holiday week)</button>
                <button type="button" aria-pressed={settings.sound} onClick={() => saveSettings({ ...settings, sound: !settings.sound })} className={pill(settings.sound)}>Alert sound</button>
                <button type="button" aria-pressed={canNotify} onClick={() => void askNotify()} className={pill(canNotify)}>{canNotify ? "Notifications on" : "Turn on notifications"}</button>
              </div>
              <div role="group" aria-label="Risk gates" className="flex flex-wrap items-center gap-2">
                <span className="w-24 font-bold text-muted-foreground">Risk gates</span>
                {GATE_NAMES.map(([key, name]) => <button key={key} type="button" aria-pressed={settings.gates[key]} onClick={() => saveSettings({ ...settings, gates: { ...settings.gates, [key]: !settings.gates[key] } })} className={pill(settings.gates[key])}>{name}</button>)}
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <label className="grid gap-1 font-bold text-muted-foreground">Account size ($)
                  <input type="number" min={0} inputMode="decimal" value={settings.accountSize} onChange={(e) => saveSettings({ ...settings, accountSize: Math.max(0, Number(e.target.value) || 0) })} className="w-36 rounded-lg border border-pill bg-background px-3 py-1.5 font-semibold text-foreground" />
                </label>
                <label className="grid gap-1 font-bold text-muted-foreground">Most the 8 EMA may sit from a retested level (% of price)
                  <input type="number" min={0} step={0.005} inputMode="decimal" value={settings.emaMaxDistPct} onChange={(e) => saveSettings({ ...settings, emaMaxDistPct: Math.max(0, Number(e.target.value) || 0) })} className="w-36 rounded-lg border border-pill bg-background px-3 py-1.5 font-semibold text-foreground" />
                </label>
                <p className="max-w-[46ch] text-muted-foreground">His gauge: the EMA is "snug" at about $0.20 on a $600 stock (0.035%). Raise it to allow more level-retest entries.</p>
              </div>
            </div>
          )}
        </section>

        <section aria-label="Board" className="grid gap-3">
          <h2 className="text-lg font-bold">Board <span className="text-[13px] font-medium text-muted-foreground">· triggered first, then ready, watch, no trade · tap a row for its chart</span></h2>
          {rows.length === 0 && <p className={`p-5 text-[15px] ${box}`}>{busy || !ready ? "Loading prices…" : "No prices came back. Press Refresh to try again."}</p>}
          {rows.length > 0 && (
            <div className={`overflow-x-auto ${box}`}>
              <table className="w-full min-w-[860px] text-left text-[13px]">
                <thead className="text-muted-foreground">
                  <tr className="border-b border-divider">
                    {["Ticker", "Price", "State", "Broken level", "To 8 EMA", "Nearest level", "Day", "R:R", "Stop", "Target 1", "Target 2"].map((h) => <th key={h} scope="col" className="px-2.5 py-2 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const tone = r.dir === "LONG" ? "text-long" : r.dir === "SHORT" ? "text-short" : "";
                    const quiet = r.state === "CHOP" || r.state === "DONE";
                    return (
                      <tr key={r.symbol} data-state={r.state} onClick={() => setPicked(r.symbol)} className={`cursor-pointer border-b border-divider last:border-0 ${selected?.symbol === r.symbol ? "bg-muted" : ""} ${quiet ? "text-muted-foreground" : ""}`}>
                        <th scope="row" className="px-2.5 py-2 text-[14px] font-bold text-foreground"><button type="button" onClick={() => setPicked(r.symbol)}>{r.symbol}</button>{r.aPlus && !quiet && <span className="ml-1.5 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-background">A+</span>}</th>
                        <td className="px-2.5 py-2 font-semibold tabular-nums text-foreground">{money(r.price)}</td>
                        <td className="px-2.5 py-2">
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${stateClass(r)}`}>{STATE_WORD[r.state]}{r.dir && !quiet ? ` · ${r.dir === "LONG" ? "Calls" : "Puts"}` : ""}</span>
                          <span className="block max-w-[26ch] text-[12px]">{r.reason}</span>
                        </td>
                        <td className={`px-2.5 py-2 tabular-nums ${tone}`}>{r.broken ? `${r.broken.name} ${money(r.broken.price)}` : "—"}</td>
                        <td className="px-2.5 py-2 tabular-nums">{r.price != null && r.ema8 != null ? signed(r.price - r.ema8) : "—"}</td>
                        <td className="px-2.5 py-2 tabular-nums">{r.nearest && r.price != null ? `${r.nearest.name} ${money(r.nearest.price)} (${signed(r.nearest.price - r.price)})` : "—"}</td>
                        <td className="px-2.5 py-2">{r.dayType ? DAY_WORD[r.dayType] : "Premarket"}</td>
                        <td className="px-2.5 py-2 tabular-nums">{r.rr != null && !quiet ? r.rr.toFixed(1) : "—"}</td>
                        <td className="px-2.5 py-2 tabular-nums">{money(r.plan?.stop)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{money(r.plan?.t1)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{money(r.plan?.t2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selected && <Detail a={selected} box={box} />}

        <section aria-label="My day" className="grid gap-3">
          <h2 className="text-lg font-bold">My day <span className="text-[13px] font-medium text-muted-foreground">· log each trade you close; the rules below lock the board when you are done</span></h2>
          <div className={`grid gap-4 p-3 sm:p-4 ${box}`}>
            <form onSubmit={(e) => { e.preventDefault(); logTrade(); }} className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-[12px] font-bold text-muted-foreground">Ticker
                <input value={tradeSym} onChange={(e) => setTradeSym(e.target.value)} placeholder="NVDA" className="w-24 rounded-lg border border-pill bg-background px-3 py-1.5 text-[14px] font-semibold text-foreground" />
              </label>
              <label className="grid gap-1 text-[12px] font-bold text-muted-foreground">Profit or loss ($)
                <input value={tradePnl} onChange={(e) => setTradePnl(e.target.value)} inputMode="decimal" placeholder="-50 or 120" className="w-32 rounded-lg border border-pill bg-background px-3 py-1.5 text-[14px] font-semibold text-foreground" />
              </label>
              <button type="submit" className="rounded-full bg-foreground px-4 py-2 text-[13px] font-semibold text-background shadow-box">Log trade</button>
              {trades.length > 0 && <button type="button" onClick={() => saveTrades([])} className="rounded-full border border-pill bg-card px-4 py-2 text-[13px] font-semibold shadow-box">Clear day</button>}
            </form>
            {trades.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {trades.map((t, i) => (
                  <li key={`${t.t}-${i}`} className="inline-flex items-center gap-1 rounded-full border border-pill bg-card py-1 pl-3 pr-1 text-[13px] font-semibold shadow-box">
                    {t.symbol} <span className={t.pnl >= 0 ? "text-long" : "text-short"}>{dollars(t.pnl)}</span>
                    <button type="button" aria-label={`Remove trade ${i + 1}`} onClick={() => saveTrades(trades.filter((_, k) => k !== i))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button>
                  </li>
                ))}
              </ul>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
              {([
                ["Trades taken", `${trades.length}${day.sequence ? ` · ${day.sequence.split("").join(" ")}` : ""}`, ""],
                ["Day P&L", dollars(day.pnl), day.pnl < 0 ? "text-short" : day.pnl > 0 ? "text-long" : ""],
                ["Peak today", dollars(day.peak), ""],
                [`To the −${ELLY_CONFIG.dailyLossPct}% line (${dollars(day.lossLimit)})`, toLossLine > 0 ? `${dollars(toLossLine)} left` : "Hit", toLossLine > 0 ? "" : "text-short"],
                ["Three Trade Rule", day.done ? "Done" : "Open", day.done ? "text-short" : "text-long"],
              ] as const).map(([label, value, tone]) => (
                <div key={label}><dt className="text-[11.5px] font-semibold text-muted-foreground">{label}</dt><dd className={`text-[16px] font-bold tabular-nums ${tone}`}>{value}</dd></div>
              ))}
            </dl>
            <div className="grid gap-1">
              <div className="flex justify-between text-[12px] font-semibold text-muted-foreground"><span>Give-back meter: {day.giveBackPct.toFixed(0)}% of the peak given back</span><span>done at {ELLY_CONFIG.giveBackPct}%</span></div>
              <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="meter" aria-label="Give-back" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, day.giveBackPct))}>
                <div className={`h-full ${day.giveBackPct >= ELLY_CONFIG.giveBackPct ? "bg-short" : "bg-ready"}`} style={{ width: `${Math.min(100, (day.giveBackPct / ELLY_CONFIG.giveBackPct) * 100)}%` }} />
              </div>
            </div>
            <p className="text-[13px] text-muted-foreground">
              Per ticker: {attempts.length ? attempts.map(([sym, n]) => `${sym} ${n}${day.symbolDoneAt[sym] ? " (done)" : ""}`).join(" · ") : "no trades yet"}. Two losses on one ticker finish that ticker for the day.
            </p>
            <div className="grid gap-2 border-t border-divider pt-3 text-[13px]">
              <p className="text-muted-foreground"><strong className="text-foreground">Size (his examples, same size every trade):</strong> $1k account → position 20–30% of the account, about $50 risk, $100 target. $5k account → max position $1,000, max daily loss $300. 0DTE → half normal size. Full size on A+, half size on anything less.</p>
              <label className="flex flex-wrap items-center gap-2 font-bold text-muted-foreground">My size per trade
                <input value={mySize} onChange={(e) => { setMySize(e.target.value); store(SIZE_KEY, e.target.value); }} placeholder="e.g. $500" className="w-56 rounded-lg border border-pill bg-background px-3 py-1.5 font-semibold text-foreground" />
              </label>
            </div>
          </div>
        </section>

        <section aria-label="Alert log" className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-lg font-bold">Alert log</h2>
            <button type="button" aria-pressed={!everything} onClick={() => setEverything(false)} className={pill(!everything)}>Trades ({alerts.filter((a) => a.kind !== "STATE").length})</button>
            <button type="button" aria-pressed={everything} onClick={() => setEverything(true)} className={pill(everything)}>Everything ({alerts.length})</button>
          </div>
          {shownAlerts.length === 0 ? <p className={`p-5 text-[15px] ${box}`}>No alerts yet today.</p> : (
            <ol className={`divide-y divide-divider ${box}`}>
              {shownAlerts.slice(0, 80).map((a) => <AlertRow key={a.id} a={a} showSymbol onPick={() => setPicked(a.symbol)} />)}
            </ol>
          )}
        </section>

        <p className="max-w-[80ch] text-[13px] text-muted-foreground">
          Alerts only: this page never places a trade. There is no economic calendar here, so switch on "No-trade day" yourself. Prices come about 15 minutes delayed and refresh every minute; 10-, 30- and 3-minute candles are built from 5- and 1-minute bars.
        </p>
      </main>
      <BriefNotice text={note || (failed.length ? `No prices for ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` +${failed.length - 3}` : ""}` : "")} />
      <BackToTop />
    </div>
  );
}

function AlertRow({ a, showSymbol, onPick }: { a: Alert; showSymbol?: boolean; onPick?: () => void }) {
  const tone = a.kind === "STATE" ? "text-muted-foreground" : a.dir === "SHORT" ? "text-short" : "text-long";
  return (
    <li className="grid gap-1 px-3 py-2.5 text-[13.5px] sm:px-4">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold tabular-nums text-muted-foreground">{clock(a.t)} ET</span>
        {showSymbol && <button type="button" onClick={onPick} className="font-bold underline-offset-2 hover:underline">{a.symbol}</button>}
        {a.plan && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">{TRIGGER_WORD[a.plan.trigger]}{a.plan.aPlus ? " · A+" : ""}</span>}
        <span className={`font-semibold ${tone}`}>{a.text}</span>
      </div>
      {a.plan && <PlanLine plan={a.plan} />}
    </li>
  );
}

function PlanLine({ plan }: { plan: Plan }) {
  return (
    <p className="text-[13px] text-muted-foreground">
      {plan.dir === "LONG" ? "Calls" : "Puts"} · Stop {money(plan.stop)} (risk {money(plan.risk)}/share) · Target 1 {money(plan.t1)}: {plan.scaleOut}, then runner stop to breakeven · Target 2 {money(plan.t2)} · R:R {plan.rr.toFixed(1)} · {plan.size}
    </p>
  );
}

function Detail({ a, box }: { a: Analysis; box: string }) {
  const history = a.alerts.slice().reverse();
  const tone = a.dir === "SHORT" ? "text-short" : "text-long";
  return (
    <section aria-label={`${a.symbol} detail`} className={`grid gap-3 p-3 sm:p-4 ${box}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-bold">{a.symbol}</h2>
        <span className="text-xl font-bold tabular-nums">{money(a.price)}</span>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${stateClass(a)}`}>{STATE_WORD[a.state]}</span>
        <span className="text-[14px] text-muted-foreground">{a.reason}</span>
      </div>
      {a.plan && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-6">
          {([
            [a.plan.dir === "LONG" ? "Buy calls at" : "Buy puts at", money(a.plan.entry)],
            ["Stop", money(a.plan.stop)],
            ["Target 1", money(a.plan.t1)],
            ["Target 2", money(a.plan.t2)],
            ["R:R", a.plan.rr.toFixed(1)],
            ["Size", `${a.plan.aPlus ? "A+ · " : ""}${a.plan.size}`],
          ] as const).map(([label, value]) => (
            <div key={label}><dt className="text-[11.5px] font-semibold text-muted-foreground">{label}</dt><dd className={`text-[16px] font-bold tabular-nums ${tone}`}>{value}</dd></div>
          ))}
        </dl>
      )}
      {a.plan && <PlanLine plan={a.plan} />}
      <LevelsChart a={a} />
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
        {(["PMH", "PML", "PDH", "PDL"] as const).map((n) => <div key={n}><dt className="inline font-bold">{n} </dt><dd className="inline tabular-nums text-foreground">{money(a.levels[n])}</dd></div>)}
        <div><dt className="inline font-bold">High / low of day </dt><dd className="inline tabular-nums text-foreground">{money(a.hod)} / {money(a.lod)}</dd></div>
        <div><dt className="inline font-bold">8 EMA </dt><dd className="inline tabular-nums text-foreground">{money(a.ema8)}</dd></div>
      </dl>
      <h3 className="text-[13px] font-bold text-muted-foreground">Today's alerts for {a.symbol}</h3>
      {history.length === 0 ? <p className="text-[13.5px] text-muted-foreground">Nothing yet.</p> : <ol className="divide-y divide-divider">{history.slice(0, 30).map((al) => <AlertRow key={al.id} a={al} />)}</ol>}
    </section>
  );
}

/** The premarket and today's session as one small line, with yesterday's close dashed and the open marked. */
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
    { p: a.levels.PDH, label: "PDH", cls: "stroke-foreground fill-foreground", dash: "" },
    { p: a.levels.PDL, label: "PDL", cls: "stroke-foreground fill-foreground", dash: "" },
    { p: a.levels.PMH, label: "PMH", cls: "stroke-long fill-long", dash: "2 4" },
    { p: a.levels.PML, label: "PML", cls: "stroke-long fill-long", dash: "2 4" },
    ...(a.plan ? [{ p: a.plan.stop, label: "Stop", cls: "stroke-short fill-short", dash: "6 4" }] : []),
  ].filter((l): l is { p: number; label: string; cls: string; dash: string } => l.p != null);
  const hod = bars.length ? Math.max(...bars.map((b) => b.h)) : 0, lod = bars.length ? Math.min(...bars.map((b) => b.l)) : 0;
  // The price scale hugs the candles so they fill the height; only a level right beside today's range
  // widens it. Levels further away are listed under the chart, and the EMAs are clipped at the edge.
  const reach = (hod - lod) * 0.2 || hod * 0.001 || 1;
  const near = lines.filter((l) => l.p <= hod + reach && l.p >= lod - reach);
  const all = [hod, lod, ...near.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const y = (p: number) => padY + ((hi - p) / (hi - lo || 1)) * (H - 2 * padY);
  // Candles share the full width: wide early in the day, narrowing as the session fills in.
  const slots = Math.max(14, bars.length + 1), step = (W - padR) / slots, body = Math.min(26, Math.max(3, step * 0.72));
  const x = (i: number) => (i + 0.5) * step;
  const path = (key: "e8" | "e20") => bars.map((b, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(b[key]).toFixed(1)}`).join(" ");
  const last = bars[bars.length - 1];
  const labels = near.map((l) => ({ text: `${l.label} ${money(l.p)}`, at: y(l.p), cls: l.cls })).sort((p, q) => p.at - q.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 13) labels[i]!.at = labels[i - 1]!.at + 13;
  const hi_i = bars.findIndex((b) => b.h === hod), lo_i = bars.findIndex((b) => b.l === lod);
  const clip = `elly-clip-${a.symbol.replace(/[^A-Z0-9]/g, "")}`;
  return (
    <div ref={holder} className="grid gap-1">
      {bars.length < 2 || !last ? <p className="rounded-md bg-background p-6 text-center text-[13.5px] text-muted-foreground">The chart starts once the 09:30 ET session has two 10-minute candles.</p> : (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block rounded-md bg-background" role="img" aria-label={`${a.symbol} 10-minute candles for today's regular session with PDH, PDL, PMH, PML, the 8 and 20 EMA and the high and low of day`}>
        <defs><clipPath id={clip}><rect x={0} y={0} width={W - padR} height={H} /></clipPath></defs>
        {near.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={y(l.p)} y2={y(l.p)} strokeWidth={l.dash ? 1.5 : 1.2} strokeDasharray={l.dash} className={l.cls} />)}
        {bars.map((b, i) => (
          <g key={b.t} className={b.c >= b.o ? "stroke-long fill-long" : "stroke-short fill-short"}>
            <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} strokeWidth={1.6} />
            <rect x={x(i) - body / 2} y={y(Math.max(b.o, b.c))} width={body} height={Math.max(1.5, Math.abs(y(b.o) - y(b.c)))} stroke="none" />
          </g>
        ))}
        <g clipPath={`url(#${clip})`}>
          <path d={path("e20")} fill="none" strokeWidth={2} className="stroke-brand" />
          <path d={path("e8")} fill="none" strokeWidth={2} className="stroke-ema-48" />
        </g>
        <text x={x(hi_i)} y={Math.max(10, y(hod) - 5)} textAnchor="middle" className="fill-muted-foreground text-[10px] font-bold">HOD</text>
        <text x={x(lo_i)} y={Math.min(H - 2, y(lod) + 13)} textAnchor="middle" className="fill-muted-foreground text-[10px] font-bold">LOD</text>
        {labels.map((l) => <text key={l.text} x={W - padR + 5} y={l.at + 3} className={`text-[10.5px] font-semibold ${l.cls.replace(/stroke-\S+\s*/, "")}`}>{l.text}</text>)}
        <line x1={x(bars.length - 1)} x2={W - padR} y1={y(last.c)} y2={y(last.c)} strokeWidth={1} strokeDasharray="1 3" className="stroke-foreground" />
        <rect x={W - padR + 2} y={y(last.c) - 9} width={padR - 6} height={18} rx={9} className="fill-foreground" />
        <text x={W - padR / 2 - 1} y={y(last.c) + 4} textAnchor="middle" className="fill-background text-[11px] font-bold tabular-nums">{money(last.c)}</text>
      </svg>
      )}
      <p className="flex flex-wrap gap-x-4 text-[12px] font-semibold text-muted-foreground">
        <span><span className="text-ema-48">▬</span> 8 EMA</span><span><span className="text-brand">▬</span> 20 EMA</span><span>━ PDH / PDL</span><span><span className="text-long">┄</span> PMH / PML</span><span>10-minute candles · 09:30–16:00 ET</span>
      </p>
    </div>
  );
}
