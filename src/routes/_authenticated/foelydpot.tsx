import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BackToTop, BriefNotice, PageMenu, PageSelect, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { TrioChart, type ChartLevel } from "@/components/trio/TrioChart";
import { dataDate } from "@/lib/data-date";
import { ELLY_CONFIG } from "@/lib/elly/config";
import { loadDaily, loadFiveMinute } from "@/lib/elly/data";
import { clock, et, type EBar } from "@/lib/elly/engine";
import { customMarketSymbol } from "@/lib/market-symbol";
import { loadFiveMinute as loadMonth, loadHalfHour, loadHourly } from "@/lib/potter/data";
import { cleanBars, withHalfHours, type Bar } from "@/lib/potter/engine";
import { cleanSizes, ellyView, focusedView, INITIAL_SIZES, potterView, SHARED_SIZES, sizeWord, TRIO, type Levels, type Panel, type Sizes } from "@/lib/trio";

const TITLE = "FoELYDPot — Focused, EllyD and Potter side by side";
const DESCRIPTION = "One ticker on three charts at once: the Focused chart, the EllyD chart and the Potter box chart, each on the candle size you pick.";

export const Route = createFileRoute("/_authenticated/foelydpot")({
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

const WATCH_KEY = "foelydpot.watch", PICK_KEY = "foelydpot.picked", SIZE_KEY = "foelydpot.sizes";
const START_LIST = ["SPY"], MAX_LIST = 30, LIVE_MS = 30_000;
type Feed = { symbol: string; five: EBar[]; daily: EBar[]; month: Bar[]; at: number };
const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : n.toFixed(2));
const isMarketLive = () => { const n = et(Date.now() / 1000); return n.dow >= 1 && n.dow <= 5 && n.min >= ELLY_CONFIG.pmStart && n.min < ELLY_CONFIG.close; };
const read = (key: string): unknown => { try { return JSON.parse(window.localStorage.getItem(key) ?? "null"); } catch { return null; } };
const save = (key: string, value: unknown) => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ } };
const chip = (on: boolean) => `rounded-full px-2.5 py-1 text-[12.5px] font-semibold tabular-nums ${on ? "bg-brand text-on-brand" : "bg-muted text-muted-foreground hover:text-foreground"}`;

function TrioPage() {
  const [dark, toggleTheme] = usePageTheme();
  const [list, setList] = useState<string[]>(START_LIST);
  const [picked, setPicked] = useState(START_LIST[0]!);
  const [sizes, setSizes] = useState<Sizes>(INITIAL_SIZES);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [feed, setFeed] = useState<Feed | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = read(WATCH_KEY), names = Array.isArray(saved) ? saved.filter((s): s is string => typeof s === "string" && customMarketSymbol.safeParse(s).success).slice(0, MAX_LIST) : [];
    const use = names.length ? names : START_LIST, was = read(PICK_KEY);
    setList(use);
    setPicked(typeof was === "string" && use.includes(was) ? was : use[0]!);
    setSizes(cleanSizes(read(SIZE_KEY)));
    setReady(true);
  }, []);
  useEffect(() => { if (ready) { save(WATCH_KEY, list); save(PICK_KEY, picked); save(SIZE_KEY, sizes); } }, [ready, list, picked, sizes]);

  // Prices for the open ticker: at once, then every half minute while the market trades and the tab is in view.
  useEffect(() => {
    let off = false;
    setLoading(true);
    const pull = async () => {
      try {
        const [five, daily, month] = await Promise.all([loadFiveMinute(picked), loadDaily(picked).catch(() => [] as EBar[]), loadMonth(picked).catch(() => [] as Bar[])]);
        if (off) return;
        setFeed({ symbol: picked, five, daily, month, at: Date.now() });
      } catch {
        if (!off) setNotice(`Prices for ${picked} could not be loaded.`);
      } finally { if (!off) setLoading(false); }
    };
    void pull();
    const timer = window.setInterval(() => { if (isMarketLive() && document.visibilityState === "visible") void pull(); }, LIVE_MS);
    return () => { off = true; window.clearInterval(timer); };
  }, [picked]);

  const add = () => {
    const name = draft.trim().toUpperCase();
    if (!name) return;
    if (!customMarketSymbol.safeParse(name).success) { setNotice(`"${name}" is not a ticker.`); return; }
    if (!list.includes(name) && list.length >= MAX_LIST) { setNotice(`The watchlist holds ${MAX_LIST} tickers.`); return; }
    setNotice("");
    if (!list.includes(name)) setList([...list, name]);
    setPicked(name);
    setDraft("");
  };
  const remove = (name: string) => {
    const next = list.filter((s) => s !== name);
    setList(next);
    if (picked === name && next[0]) setPicked(next[0]);
  };

  // The 2-hour chart reads the Potter page's own history (a year of hourly bars), asked for only while it is picked.
  const [hist, setHist] = useState<{ symbol: string; bars: Bar[] } | null>(null);
  const wantHours = sizes.potter >= 60;
  useEffect(() => {
    if (!wantHours) return;
    let off = false;
    void Promise.all([loadHourly(picked), loadHalfHour(picked).catch(() => [] as Bar[])])
      .then(([coarse, fine]) => { if (!off) setHist({ symbol: picked, bars: withHalfHours(coarse, fine) }); })
      .catch(() => { if (!off) setNotice(`The 2 hr history for ${picked} could not be loaded.`); });
    return () => { off = true; };
  }, [picked, wantHours]);
  const hours = hist?.symbol === picked ? hist.bars : null;
  const mine = feed?.symbol === picked ? feed : null;
  const focused = useMemo(() => (mine ? focusedView(mine.five, mine.daily, sizes.focused) : null), [mine, sizes.focused]);
  const elly = useMemo(() => (mine ? ellyView(mine.symbol, mine.five, mine.daily, sizes.elly) : null), [mine, sizes.elly]);
  const potter = useMemo(() => {
    if (!mine) return null;
    // A month of 5-minute bars for the box, with the live feed's newest bars on the end.
    const from = mine.five[0]?.t ?? Infinity;
    const recent = cleanBars([...mine.month.filter((b) => b.t < from), ...mine.five]);
    if (sizes.potter < 60) return potterView(mine.symbol, recent, sizes.potter, mine.at / 1000);
    if (!hours) return null;
    const start = recent[0]?.t ?? Infinity;
    return potterView(mine.symbol, recent, sizes.potter, mine.at / 1000, [...hours.filter((b) => b.t < start), ...recent]);
  }, [mine, sizes.potter, hours]);
  const date = mine ? dataDate([mine.five.at(-1)?.t ?? 0], mine.at) : null;
  const waiting = loading && !mine ? `Loading ${picked}…` : "";
  const potterWait = waiting || (wantHours && !hours ? "Loading 2 hr history…" : "");
  const setSize = (panel: Panel, m: number) => setSizes((s) => ({ ...s, [panel]: m }));

  const levelLines = (lv: Levels, pm: [string, string], pd: string): ChartLevel[] => ([
    { p: lv.PDH, label: "PDH", cls: pd }, { p: lv.PDL, label: "PDL", cls: pd }, { p: lv.PMH, label: "PMH", cls: pm[0] }, { p: lv.PML, label: "PML", cls: pm[1] },
  ] as { p: number | null; label: string; cls: string }[]).filter((l): l is ChartLevel => l.p != null);
  const levelText = (lv: Levels) => (["PDH", "PDL", "PMH", "PML"] as const).map((n) => `${n} ${money(lv[n])}`).join(" · ");
  const side = (price: number | null, level: number | null, name: string) => (price == null || level == null ? null : `${price >= level ? "above" : "below"} ${name}`);

  const sig = potter?.signal, box = potter?.box;
  const shown = potter ? potter.bars.slice(potter.from) : [];
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="foelydpot" />
        <p data-testid="data-date" className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-muted-foreground">{date ? date.text.replace(/ · all 1 tickers verified on that date/, "") : waiting}</p>
        <PageMenu><ThemeBulb dark={dark} onToggle={toggleTheme} /></PageMenu>
      </header>
      <BriefNotice text={notice} />

      <main className="mx-auto grid max-w-[1900px] gap-3 px-3 py-4 sm:px-5">
        <section aria-label="Ticker" className="grid gap-2.5 rounded-lg border border-edge bg-card p-3 shadow-box">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="text-xl font-bold tracking-tight">{picked} <span className="tabular-nums text-muted-foreground">{money(focused?.price ?? potter?.price)}</span></h1>
            <form onSubmit={(e) => { e.preventDefault(); add(); }} role="search" className="flex min-w-0 flex-1 gap-1.5 sm:max-w-xs">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a ticker, e.g. AAPL" aria-label="Add a ticker" autoCapitalize="characters" className="min-w-0 flex-1 rounded-full border border-pill bg-background px-3.5 py-1.5 text-[14px] text-foreground" />
              <button type="submit" className="rounded-full bg-foreground px-4 py-1.5 text-[13.5px] font-semibold text-background">Add</button>
            </form>
            <div role="group" aria-label="All charts" className="flex items-center gap-1 sm:ml-auto">
              <span className="mr-1 text-[12.5px] font-semibold text-muted-foreground">All charts</span>
              {SHARED_SIZES.map((m) => <button key={m} type="button" aria-pressed={sizes.focused === m && sizes.elly === m && sizes.potter === m} onClick={() => setSizes({ focused: m, elly: m, potter: m })} className={chip(sizes.focused === m && sizes.elly === m && sizes.potter === m)}>{m} min</button>)}
            </div>
          </div>
          <ul aria-label="Watchlist" className="flex flex-wrap gap-1.5">
            {list.map((s) => (
              <li key={s} className={`flex items-center rounded-full ${s === picked ? "bg-brand text-on-brand" : "bg-muted text-foreground"}`}>
                <button type="button" aria-pressed={s === picked} onClick={() => setPicked(s)} className="py-1 pl-3 pr-1.5 text-[13.5px] font-bold">{s}</button>
                <button type="button" aria-label={`Remove ${s}`} disabled={list.length < 2} onClick={() => remove(s)} className="grid size-6 place-items-center rounded-full opacity-70 hover:opacity-100 disabled:opacity-25"><X className="size-3.5" aria-hidden /></button>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-3 md:grid-cols-3">
          <ChartCard name="Focused" panel="focused" size={sizes.focused} onSize={setSize}
            read={focused?.price != null ? [side(focused.price, focused.emas[0]?.at(-1) ?? null, "13 EMA"), side(focused.price, focused.levels.PDH, "PDH"), side(focused.price, focused.levels.PDL, "PDL")].filter(Boolean).join(" · ") : waiting}
            facts={focused ? levelText(focused.levels) : ""}
            legend={<><span><span className="text-ema-13">▬</span> 13</span><span><span className="text-ema-48">▬</span> 48</span><span><span className="text-ema-200">▬</span> 200 EMA</span><span><span className="text-short">━</span> PMH / PML</span><span><span className="text-ema-48">━</span> PDH / PDL</span></>}>
            <TrioChart title={`${picked} Focused ${sizes.focused}-minute candles with the 13, 48 and 200 EMA and PDH, PDL, PMH, PML`} empty={waiting || "No session candles yet."}
              bars={focused?.bars ?? []}
              lines={focused ? [{ key: "200", values: focused.emas[2] ?? [], cls: "stroke-ema-200" }, { key: "48", values: focused.emas[1] ?? [], cls: "stroke-ema-48" }, { key: "13", values: focused.emas[0] ?? [], cls: "stroke-ema-13", width: 2 }] : []}
              levels={focused ? levelLines(focused.levels, ["stroke-short fill-short", "stroke-short fill-short"], "stroke-ema-48 fill-ema-48") : []} />
          </ChartCard>

          <ChartCard name="EllyD" panel="elly" size={sizes.elly} onSize={setSize}
            read={elly ? `${elly.a.dir === "LONG" ? "Calls · " : elly.a.dir === "SHORT" ? "Puts · " : ""}${elly.a.reason}` : waiting}
            facts={elly ? `${levelText(elly.a.levels)}${sizes.elly === 10 ? "" : " · rules read 10-min candles"}` : ""}
            legend={<><span><span className="text-ema-8">▬</span> 8</span><span><span className="text-ema-21">▬</span> 21 EMA</span><span><span className="text-vwap">┅</span> VWAP</span><span><span className="text-long">━</span> PMH</span><span><span className="text-short">━</span> PML</span><span><span className="text-ema-21">━</span> PDH / PDL</span></>}>
            <TrioChart title={`${picked} EllyD ${sizes.elly}-minute candles with the 8 EMA, the 21 EMA, VWAP, PDH, PDL, PMH, PML and the day's entries`} empty={waiting || "No session candles yet."}
              bars={elly?.bars ?? []}
              lines={elly ? [{ key: "vwap", values: elly.vwap, cls: "stroke-vwap", dash: "7 5" }, { key: "21", values: elly.e21, cls: "stroke-ema-21" }, { key: "8", values: elly.e8, cls: "stroke-ema-8", width: 2 }] : []}
              levels={elly ? [...levelLines(elly.a.levels, ["stroke-long fill-long", "stroke-short fill-short"], "stroke-ema-21 fill-ema-21"), ...(elly.a.plan ? [{ p: elly.a.plan.stop, label: "Stop", cls: "stroke-short fill-short", dash: "6 4" }] : [])] : []}
              marks={elly?.entries.map((e) => ({ i: e.i, up: e.up, price: e.price, text: `${e.up ? "Calls" : "Puts"} ${money(e.price)} · ${clock(e.at)}` })) ?? []} />
          </ChartCard>

          <ChartCard name="Potter" panel="potter" size={sizes.potter} onSize={setSize}
            read={!potter ? potterWait : sig ? `${sig.status === "TRIGGERED" ? "Fired" : sig.status === "READY" ? "Ready" : "Watch"} · ${sig.dir} · ${sig.setup} · trigger ${money(sig.trigger)}` : box && potter.state === "BOX" ? `Box · price ${potter.price == null ? "at" : potter.price > box.top ? "above the box" : potter.price < box.floor ? "below the box" : potter.price >= box.cb ? "above cost basis" : "below cost basis"}, no setup` : potter.state === "RANGE" ? "Range, not a box yet" : potter.state === "VOID" ? "Box punched through, levels only" : "No box at this candle size"}
            facts={box ? `Top ${money(box.top)} · CB ${money(box.cb)} · Floor ${money(box.floor)} · ${box.topTouches} / ${box.floorTouches} bounces${sig ? ` · Stop ${money(sig.stop)}${sig.targets[0] ? ` · TP1 ${money(sig.targets[0].price)}` : ""}` : ""}` : ""}
            legend={<><span>▭ box</span><span>┅ cost basis</span><span><span className="text-brand">●</span> bounces</span><span><span className="text-brand">━</span> trigger</span><span><span className="text-short">━</span> stop</span><span><span className="text-long">━</span> targets</span><span>extended hours</span></>}>
            <TrioChart title={`${picked} Potter ${sizeWord(sizes.potter)} candles with the box, cost basis, bounces, trigger, stop and targets`} empty={potterWait || "Not enough candles for a box yet."}
              bars={shown}
              box={box && potter ? { fromI: box.startI - potter.from, top: box.top, floor: box.floor, cb: box.cb, contacts: box.contacts.map((c) => ({ ...c, i: c.i - potter.from })), space: sig?.spaceEnd != null ? { a: sig.spaceEnd, b: sig.spaceSide === "above" ? box.top : box.floor } : undefined } : undefined}
              levels={sig ? [{ p: sig.trigger, label: "Trig", cls: "stroke-brand fill-brand", dash: "2 3" }, { p: sig.stop, label: "Stop", cls: "stroke-short fill-short", dash: "2 3" }, ...sig.targets.slice(0, 2).map((t, i) => ({ p: t.price, label: i ? "Final" : "TP1", cls: "stroke-long fill-long", dash: "2 3" }))] : []} />
          </ChartCard>
        </div>
      </main>
      <BackToTop />
    </div>
  );
}

function ChartCard({ name, panel, size, onSize, read, facts, legend, children }: { name: string; panel: Panel; size: number; onSize: (panel: Panel, m: number) => void; read: string; facts: string; legend: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={`${name} chart`} data-panel={panel} className="grid min-w-0 content-start gap-2 rounded-lg border border-edge bg-card p-2.5 shadow-box">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h2 className="text-[16px] font-bold">{name}</h2>
        <div role="group" aria-label={`${name} candle size`} className="ml-auto flex flex-wrap justify-end gap-1">
          {TRIO[panel].choices.map((m) => <button key={m} type="button" aria-pressed={size === m} onClick={() => onSize(panel, m)} className={chip(size === m)}>{sizeWord(m)}</button>)}
        </div>
      </div>
      <p data-testid={`${panel}-read`} title={read} className="h-[2.6em] overflow-hidden text-[13px] font-semibold leading-[1.3]">{read}</p>
      {children}
      <p className="min-h-[2.6em] text-[12px] font-semibold leading-[1.3] tabular-nums text-muted-foreground">{facts}</p>
      <p className="flex flex-wrap gap-x-3 text-[11.5px] font-semibold text-muted-foreground">{legend}</p>
    </section>
  );
}
