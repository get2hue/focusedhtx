import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Lightbulb, LightbulbOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadHourly } from "@/lib/potter/data";
import { aggregate, firedByTicker, HOURLY_TFS, regimeOf, scanTicker, signalsOn, signalsToCsv, summarize, TF_NAME, type Regime, type ScanResult, type Signal, type Status, type Tf } from "@/lib/potter/engine";
import { POTTER_ALL } from "@/lib/potter/watchlist";

const TITLE = "Potter — PotterBox scanner";
const DESCRIPTION = "Scans your watchlist for PotterBox setups: boxes, cost basis, empty space, entry triggers, stops, targets and an options plan. Scanner only — it never places trades.";

export const Route = createFileRoute("/potter")({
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

const EXTRA_KEY = "potter.extra";
const OLD_LIST_KEY = "potter.watchlist";
const TF_KEY = "potter.tf";
const MAX_EXTRA = 40;
/** The Focused dashboard's saved settings; its `theme` is shared so both pages switch together. */
const SETTINGS_KEY = "t2t_settings_v1";
/** Cards and rows drawn before "Show more", so a long list stays quick on a phone. */
const CARDS_STEP = 12;
const ROWS_STEP = 25;
/** The timeframes the user can switch between. */
const TF_CHOICES: Tf[] = ["W", "24H", "12H", "4H", "2H"];
const ALL_SET = new Set(POTTER_ALL);
/** Price downloads running at once. */
const SCAN_WORKERS = 16;
const TICKER = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/;
const price = (n: number) => n.toFixed(2);
// FIRED covers every timeframe at once; the others cover only the timeframe picked in the switch.
type Filter = "FIRED" | Status | "All";
const FILTERS: Filter[] = ["FIRED", "TRIGGERED", "READY", "WATCH", "All"];
const filterName = (f: Filter, tfName: string) => f === "FIRED" ? "Fired · all timeframes" : `${f === "TRIGGERED" ? "Fired" : f === "READY" ? "Ready" : f === "WATCH" ? "Watch" : "All"} · ${tfName}`;
const filterHelp = (f: Filter, tfName: string) =>
  f === "FIRED" ? "Fired: the entry has happened — a candle closed through the line. Shown for every timeframe at once (Weekly, 24H, 12H, 4H, 2H), with a chart for each one a ticker fired on."
  : f === "TRIGGERED" ? `Fired on the ${tfName} only: the same entries as "Fired · all timeframes", narrowed to the timeframe picked above.`
  : f === "READY" ? `Ready: not fired yet. Price is sitting at the line and needs a ${tfName} candle to close through it.`
  : f === "WATCH" ? `Watch: not fired and not at the line yet. A ${tfName} setup is forming — nothing to do.`
  : `Every ${tfName} setup together: fired, ready and watch.`;
/** The word shown for each signal state. */
const STATUS_WORD: Record<Status, string> = { TRIGGERED: "Fired", READY: "Ready", WATCH: "Watch" };

function PotterPage() {
  const navigate = useNavigate();
  const [extras, setExtras] = useState<string[]>([]);
  const [tf, setTf] = useState<Tf>("24H");
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [dark, setDark] = useState(false);
  const [cardLimit, setCardLimit] = useState(CARDS_STEP);
  const [allRows, setAllRows] = useState(false);
  const [results, setResults] = useState<ScanResult[]>([]);
  const watchlist = useMemo(() => [...POTTER_ALL, ...extras], [extras]);
  const signals = useMemo(() => signalsOn(results, tf), [results, tf]);
  const summaries = useMemo(() => results.map((r) => summarize(r.summary.ticker, r.byTf.find((x) => x.tf === tf), r.summary.price)), [results, tf]);
  const [failed, setFailed] = useState<string[]>([]);
  const [regime, setRegime] = useState<Regime | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [scannedAt, setScannedAt] = useState<string>("");
  const [filter, setFilter] = useState<Filter>("FIRED");
  const runId = useRef(0);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const sync = () => setScrolled(window.scrollY > 400);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);

  useEffect(() => {
    try {
      // Tickers saved before the watchlist became the All list carry over as manual additions.
      const saved: unknown = JSON.parse(window.localStorage.getItem(EXTRA_KEY) ?? window.localStorage.getItem(OLD_LIST_KEY) ?? "null");
      if (Array.isArray(saved)) setExtras([...new Set(saved.filter((s): s is string => typeof s === "string" && TICKER.test(s) && !ALL_SET.has(s)))].slice(0, MAX_EXTRA));
      const savedTf = window.localStorage.getItem(TF_KEY);
      const choice = TF_CHOICES.find((t) => t === savedTf);
      if (choice) setTf(choice);
      const settings: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null");
      if (settings && typeof settings === "object" && (settings as Record<string, unknown>)["theme"] === "dark") setDark(true);
    } catch { /* keep the All list and 24H */ }
    setReady(true);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    return () => document.documentElement.classList.remove("dark");
  }, [dark]);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null");
      const settings = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, theme: next ? "dark" : "light" }));
    } catch { /* storage is optional */ }
  };

  const scan = useCallback(async (list: string[]) => {
    const id = ++runId.current;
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
    const found: ScanResult[] = [], bad: string[] = [];
    const order = new Map(list.map((sym, i) => [sym, i]));
    const publish = () => setResults(found.slice().sort((x, y) => (order.get(x.summary.ticker) ?? 0) - (order.get(y.summary.ticker) ?? 0)));
    let next = 0, done = 0;
    const worker = async () => {
      while (next < list.length) {
        const sym = list[next++]!;
        try {
          // Every offered timeframe is built from the hourly feed, so one download per ticker is enough.
          found.push(scanTicker(sym, await loadHourly(sym), [], now, reg, undefined, HOURLY_TFS));
        } catch { bad.push(sym); }
        done += 1;
        if (id === runId.current) {
          setProgress({ done, total: list.length });
          if (done % 24 === 0) publish(); // results appear while the long list is still loading
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(SCAN_WORKERS, list.length) }, worker));
    if (id !== runId.current) return;
    publish();
    setFailed(bad);
    setScannedAt(new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" }));
    setProgress(null);
  }, []);

  useEffect(() => { if (ready) void scan(watchlist); }, [ready, watchlist, scan]);

  const save = (list: string[]) => {
    setExtras(list);
    try { window.localStorage.setItem(EXTRA_KEY, JSON.stringify(list)); } catch { /* storage is optional */ }
  };
  const pickTf = (next: Tf) => {
    setTf(next);
    setCardLimit(CARDS_STEP);
    try { window.localStorage.setItem(TF_KEY, next); } catch { /* storage is optional */ }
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
    const url = URL.createObjectURL(new Blob([signalsToCsv(signals)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "potterbox-signals.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  // "Fired" ignores the timeframe switch: every ticker that fired, with each timeframe it fired on.
  const firedGroups = useMemo(() => firedByTicker(results, TF_CHOICES), [results]);
  const firedCount = firedGroups.reduce((n, g) => n + g.signals.length, 0);
  const isFired = filter === "FIRED";
  const shown = isFired ? [] : signals.filter((s) => filter === "All" || s.status === filter);
  const count = (f: Filter) => f === "FIRED" ? firedCount : signals.filter((s) => f === "All" || s.status === f).length;
  const regimeTone = regime === "Uptrend" ? "text-long" : regime === "Downtrend" ? "text-short" : "text-muted-foreground";

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border px-3 py-2.5 sm:px-6 sm:py-3">
        <div className="flex items-center gap-2">
          <span className="grid size-[26px] place-items-center rounded-lg bg-foreground text-[11px] font-extrabold text-background">P</span>
          <select
            aria-label="Page"
            value="potter"
            onChange={(e) => { if (e.target.value === "focused") void navigate({ to: "/" }); }}
            className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-1 text-[15px] font-bold"
          >
            <option value="focused">Focused</option>
            <option value="potter">Potter</option>
          </select>
        </div>
        <p className="order-last min-w-0 basis-full text-[12.5px] text-muted-foreground sm:order-none sm:basis-auto sm:text-[13px]" role="status">
          {progress ? `Scanning ${progress.done} of ${progress.total}…` : scannedAt ? `Scanned ${scannedAt} ET · closed candles only · premarket and after-hours included` : "Starting…"}
          {regime && <> · Market (SPY/QQQ 24H): <strong className={regimeTone}>{regime}</strong></>}
        </p>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={toggleTheme} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="grid size-8 place-items-center rounded-full border border-border bg-card">
            {dark ? <LightbulbOff className="size-4" aria-hidden /> : <Lightbulb className="size-4 fill-ready/40" aria-hidden />}
          </button>
          <button type="button" onClick={() => void scan(watchlist)} disabled={Boolean(progress)} className="rounded-full border border-border bg-card px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Scan again</button>
          <button type="button" onClick={downloadCsv} disabled={!signals.length} className="rounded-full border border-border bg-card px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50 sm:px-4">Download CSV</button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1200px] gap-5 px-3 py-4 sm:gap-7 sm:px-6 sm:py-6">
        <section aria-label="Watchlist" className="grid gap-2">
          <h2 className="text-[13px] font-bold text-muted-foreground">Watchlist</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-brand bg-brand px-3 py-1 text-[13px] font-semibold text-background">All · {POTTER_ALL.length} stocks</span>
            {extras.map((sym) => (
              <span key={sym} className="inline-flex items-center gap-1 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-[13px] font-semibold">
                {sym}
                <button type="button" aria-label={`Remove ${sym}`} onClick={() => save(extras.filter((s) => s !== sym))} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">×</button>
              </span>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add ticker" aria-label="Add ticker" className="w-28 rounded-full border border-border bg-card px-3 py-1 text-[13px]" />
              <button type="submit" className="rounded-full bg-foreground px-3 py-1 text-[13px] font-semibold text-background">Add</button>
            </form>
          </div>
          {note && <p className="text-[13px] text-muted-foreground" role="status">{note}</p>}
          {failed.length > 0 && <p className="text-[13px] font-semibold text-ready">No prices for: {failed.join(", ")}</p>}
        </section>

        <section aria-label="Signals" className="grid gap-4">
          <div role="group" aria-label="Timeframe" className={`flex flex-wrap items-center gap-2 ${isFired ? "opacity-50" : ""}`}>
            <span className="mr-2 text-[13px] font-bold text-muted-foreground">Timeframe</span>
            {TF_CHOICES.map((t) => (
              <button key={t} type="button" aria-pressed={tf === t} onClick={() => pickTf(t)}
                className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${tf === t ? "border-brand bg-brand text-background" : "border-border bg-card text-muted-foreground"}`}>
                {TF_NAME[t]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-lg font-bold">Signals</h2>
            {FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setCardLimit(CARDS_STEP); }}
                className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${filter === f ? "border-brand bg-brand text-background" : "border-border bg-card text-muted-foreground"}`}>
                {filterName(f, TF_NAME[tf])} ({count(f)})
              </button>
            ))}
          </div>
          <p className="text-[13px] text-muted-foreground" data-testid="filter-help">{filterHelp(filter, TF_NAME[tf])}</p>
          {isFired && !progress && firedGroups.length === 0 && <p className="rounded-lg border border-border bg-card p-5 text-[15px]">Nothing has fired on this watchlist right now.</p>}
          {isFired && firedGroups.slice(0, cardLimit).map((g) => (
            <section key={g.ticker} aria-label={`${g.ticker} fired signals`} className="grid gap-3 border-t border-border pt-4">
              <h3 className="text-[15px] font-bold">
                {g.ticker} <span className="font-medium text-muted-foreground">· fired on</span>{" "}
                {g.signals.map((s) => (
                  <span key={s.tf} className={`mr-1.5 inline-block rounded-full px-2.5 py-0.5 text-[12px] font-bold text-background ${s.dir === "Long" ? "bg-long" : "bg-short"}`}>{TF_NAME[s.tf]} {s.dir}</span>
                ))}
              </h3>
              <div className="grid gap-4 lg:grid-cols-2">
                {g.signals.map((s) => <SignalCard key={s.tf} s={s} />)}
              </div>
            </section>
          ))}
          {isFired && firedGroups.length > cardLimit && (
            <button type="button" onClick={() => setCardLimit(cardLimit + CARDS_STEP)} className="justify-self-center rounded-full border border-border bg-card px-5 py-2 text-[13px] font-semibold">
              Show more ({firedGroups.length - cardLimit} tickers left)
            </button>
          )}
          {!isFired && !progress && shown.length === 0 && (
            <p className="rounded-lg border border-border bg-card p-5 text-[15px]">
              {signals.length ? "Nothing here right now. Pick another filter to see the rest." : `No ${TF_NAME[tf]} setups on this watchlist right now. The summary below shows where each ticker sits.`}
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {shown.slice(0, cardLimit).map((s) => <SignalCard key={`${s.ticker}-${s.tf}`} s={s} />)}
          </div>
          {shown.length > cardLimit && (
            <button type="button" onClick={() => setCardLimit(cardLimit + CARDS_STEP)} className="justify-self-center rounded-full border border-border bg-card px-5 py-2 text-[13px] font-semibold">
              Show more ({shown.length - cardLimit} left)
            </button>
          )}
        </section>

        <section aria-label="Watchlist summary" className="grid gap-3">
          <h2 className="text-lg font-bold">Watchlist summary <span className="text-[13px] font-medium text-muted-foreground">· where each ticker sits on the {TF_NAME[tf]}</span></h2>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full text-left text-[13px] sm:min-w-[640px] sm:text-[13.5px]">
              <thead className="text-muted-foreground">
                <tr>{["Ticker", "Price", `${TF_NAME[tf]} structure`, "Where price is", "Nearest line", "Top", "Cost basis", "Floor"].map((h, i) => <th key={h} className={`px-2 py-2 font-semibold sm:px-3 ${i === 4 ? "hidden md:table-cell" : i > 4 ? "hidden sm:table-cell" : ""}`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {(allRows ? summaries : summaries.slice(0, ROWS_STEP)).map((r) => (
                  <tr key={r.ticker} className="border-t border-border">
                    <td className="px-2 py-2 font-bold sm:px-3">{r.ticker}</td>
                    <td className="px-2 py-2 tabular-nums sm:px-3">{Number.isFinite(r.price) ? price(r.price) : "—"}</td>
                    <td className="px-2 py-2 sm:px-3">{r.state}</td>
                    <td className="px-2 py-2 sm:px-3">{r.position}</td>
                    <td className="hidden px-3 py-2 md:table-cell">{r.nearest}</td>
                    {[r.top, r.cb, r.floor].map((v, i) => <td key={i} className="hidden px-3 py-2 tabular-nums sm:table-cell">{v == null ? "—" : price(v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {summaries.length > ROWS_STEP && (
            <button type="button" onClick={() => setAllRows(!allRows)} className="justify-self-center rounded-full border border-border bg-card px-5 py-2 text-[13px] font-semibold">
              {allRows ? "Show fewer" : `Show all ${summaries.length}`}
            </button>
          )}
        </section>

        <p className="max-w-[80ch] text-[13px] text-muted-foreground">
          Scanner only: it finds and ranks setups and never places a trade. Position size is your decision. Not checked here: earnings dates, FOMC/CPI dates, live option prices (so no "cheap contract" flag) and timeframes under 2H.
        </p>
      </main>
      {scrolled && (
        <button type="button" aria-label="Back to top" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="fixed bottom-4 right-4 z-50 grid size-10 place-items-center rounded-full bg-brand text-lg font-bold text-background shadow-lg">↑</button>
      )}
    </div>
  );
}

function SignalCard({ s }: { s: Signal }) {
  const long = s.dir === "Long";
  const tone = long ? "text-long" : "text-short";
  const statusClass = s.status === "TRIGGERED" ? (long ? "bg-long text-background" : "bg-short text-background") : s.status === "READY" ? "bg-ready text-background" : "bg-muted text-muted-foreground";
  const stats: [string, string][] = [
    [s.status === "TRIGGERED" ? "Fired at" : "Trigger", price(s.trigger)],
    ["Stop (close)", price(s.stop)],
    ...s.targets.map((t, i): [string, string] => [`Target ${i + 1}`, price(t.price)]),
    ["R/R to T1", s.rr1 == null ? "—" : String(s.rr1)],
  ];
  return (
    <article data-status={STATUS_WORD[s.status]} data-tf={TF_NAME[s.tf]} className="grid min-w-0 content-start gap-3 rounded-lg border-[1.5px] border-foreground/80 bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xl font-bold">{s.ticker}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${statusClass}`}>{STATUS_WORD[s.status]}</span>
        <span className={`text-[15px] font-bold ${tone}`}>{s.dir} · {s.setup}</span>
        <span className="ml-auto rounded-full bg-muted px-2.5 py-0.5 text-[12px] font-semibold">{TF_NAME[s.tf]}{s.triggerTf !== s.tf ? ` (fired on ${TF_NAME[s.triggerTf]})` : ""}</span>
      </div>
      <p className="text-[14.5px]">{s.reason}</p>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-6">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11.5px] font-semibold text-muted-foreground">{label}</dt>
            <dd className={`text-[16px] font-bold tabular-nums ${tone}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] text-muted-foreground">
        Box: top <strong className="text-foreground">{price(s.top)}</strong> · cost basis <strong className="text-foreground">{price(s.cb)}</strong> · floor <strong className="text-foreground">{price(s.floor)}</strong> · bounces {s.topTouches} top / {s.floorTouches} floor · {s.quality === "CLEAN" ? "clean" : "dirty"}
      </p>
      {s.flags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {s.flags.map((f) => <span key={f} className="rounded-full bg-muted px-2 py-0.5 text-[12px] font-semibold">{f}</span>)}
        </div>
      )}
      {s.status === "TRIGGERED" && <BoxChart s={s} />}
      <details className="text-[13.5px]">
        <summary className="cursor-pointer font-semibold text-muted-foreground">Stop, targets and options plan</summary>
        <ul className="mt-2 grid gap-1.5">
          <li>{s.stopText}</li>
          {s.targets.map((t, i) => <li key={i}>Target {i + 1}: <strong>{price(t.price)}</strong> — {t.label}</li>)}
          <li>Empty space above: {s.spaceAbove}</li>
          <li>Empty space below: {s.spaceBelow}</li>
          {s.strike && <li>Strike: <strong>{s.strike}</strong></li>}
          {s.expiry && <li>Expiry: <strong>{s.expiry}</strong></li>}
          {s.hedge && <li>{s.hedge}</li>}
          {!s.strike && <li>Options plan appears once the signal triggers.</li>}
        </ul>
      </details>
    </article>
  );
}

/** The box, cost basis, trigger, stop and targets drawn over the candles. */
function BoxChart({ s }: { s: Signal }) {
  const W = 600, H = 240, padR = 92, padY = 12;
  const start = Math.max(0, Math.min(s.box.startI - 8, s.bars.length - 40), s.bars.length - 140);
  const bars = s.bars.slice(start);
  const stopIsCb = Math.abs(s.stop - s.cb) < 1e-9;
  const lines = [
    { p: s.trigger, label: "Trigger", cls: "stroke-brand fill-brand" },
    { p: s.stop, label: stopIsCb ? "Stop = CB" : "Stop", cls: "stroke-short fill-short" },
    ...s.targets.slice(0, 2).map((t, i) => ({ p: t.price, label: `T${i + 1}`, cls: "stroke-long fill-long" })),
  ];
  const all = [...bars.flatMap((b) => [b.h, b.l]), s.top, s.floor, ...lines.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const y = (p: number) => padY + ((hi - p) / (hi - lo || 1)) * (H - 2 * padY);
  const step = (W - padR) / bars.length;
  const x = (i: number) => (i + 0.5) * step;
  const boxX = Math.max(0, s.box.startI - start) * step;
  // Price labels on the right never sit on top of each other.
  const labels = [...lines.map((l) => ({ text: `${l.label} ${price(l.p)}`, at: y(l.p), cls: l.cls })), ...(stopIsCb ? [] : [{ text: `CB ${price(s.cb)}`, at: y(s.cb), cls: "fill-foreground" }])].sort((a, b) => a.at - b.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 12) labels[i]!.at = labels[i - 1]!.at + 12;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-md bg-background" role="img" aria-label={`${s.ticker} ${TF_NAME[s.tf]} box with ${s.topTouches} bounces on the top and ${s.floorTouches} on the floor, cost basis, trigger, stop and targets`}>
      <rect x={boxX} y={y(s.top)} width={W - padR - boxX} height={y(s.floor) - y(s.top)} className="fill-foreground/5 stroke-foreground/60" strokeWidth={1} />
      <line x1={boxX} x2={W - padR} y1={y(s.cb)} y2={y(s.cb)} className="stroke-foreground" strokeWidth={1} strokeDasharray="5 4" />
      {bars.map((b, i) => {
        const up = b.c >= b.o;
        return (
          <g key={b.t} className={up ? "stroke-long fill-long" : "stroke-short fill-short"}>
            <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} strokeWidth={1} />
            <rect x={x(i) - step * 0.32} y={y(Math.max(b.o, b.c))} width={step * 0.64} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} stroke="none" />
          </g>
        );
      })}
      {/* Each bounce that made the box, numbered per line. */}
      {(["H", "L"] as const).flatMap((kind) => s.box.contacts.filter((c) => c.kind === kind).map((c, n) => ({ ...c, n: n + 1 }))).filter((c) => c.i >= start).map((c) => (
        <g key={`${c.kind}${c.n}`} className="fill-brand stroke-background">
          <circle cx={x(c.i - start)} cy={y(c.price)} r={3.5} strokeWidth={1} />
          <text x={x(c.i - start)} y={y(c.price) + (c.kind === "H" ? -7 : 13)} textAnchor="middle" stroke="none" className="text-[9px] font-bold">{c.n}</text>
        </g>
      ))}
      {lines.map((l) => (
        <g key={l.label} className={l.cls}>
          <line x1={0} x2={W - padR} y1={y(l.p)} y2={y(l.p)} strokeWidth={1} strokeDasharray="2 3" />
        </g>
      ))}
      {labels.map((l) => <text key={l.text} x={W - padR + 4} y={l.at + 3} stroke="none" className={`text-[10px] font-semibold ${l.cls}`}>{l.text}</text>)}
    </svg>
  );
}
