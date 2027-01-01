import { IconHint } from "@/components/trio/IconHint";
import { createFileRoute } from "@tanstack/react-router";
import { TickerIcon } from "@/components/TickerIcon";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { memo, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { ArrowRight, BarChart3, Bookmark, BookmarkCheck, CandlestickChart, Check, ChevronRight, CircleHelp, Layers, LineChart as LineIcon, LoaderCircle, PencilLine, RotateCcw, Search, Square, Trash2, X, XCircle } from "lucide-react";
import { BackToTop, PageMenu, PageSelect, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { presets, type Candle, type Point, type Preset, type Timeframe } from "@/lib/sketch/patterns";
import { finishScan, getSeries, scanBatch, SCAN_BATCH } from "@/lib/sketch/scanner.functions";
import { deletePattern, listPatterns, loadTracking, markResult, savePattern, startScan, TRACK_DAYS, unmarkResult, type Verdict } from "@/lib/sketch/store";
import { scanStats, STRICT_AT, type ScanGroup } from "@/lib/sketch/stats";
import { tickers } from "@/lib/sketch/universe";

const TITLE = "Sketch — draw a chart pattern and find the stocks that match";
const DESCRIPTION = "Draw a chart pattern or pick one of 12 classic formations, search 311 stocks and funds on 4H, Daily, Weekly and Monthly charts at once, and see what followed the same pattern in the past.";

export const Route = createFileRoute("/_authenticated/sketch")({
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
  component: SketchPage,
});

type Match = Awaited<ReturnType<typeof scanBatch>>["matches"][number];
type Detail = Awaited<ReturnType<typeof getSeries>>;
type Tab = "library" | "draw" | "saved";
const TOTAL = tickers.length;
/** Searched in this order and listed in this order: the higher timeframes first. */
const TIMEFRAMES = ["Monthly", "Weekly", "Daily", "4H"] as const;
const byRank = (a: Match, b: Match) => TIMEFRAMES.indexOf(a.timeframe) - TIMEFRAMES.indexOf(b.timeframe) || b.score - a.score;
/** Timeframes searched side by side; more at once risks the price source refusing requests. */
const LANES = 2;
const GROUPS = TIMEFRAMES.length * Math.ceil(tickers.length / SCAN_BATCH);
const TF_TONE: Record<Timeframe, string> = { "4H": "bg-tf-4", Daily: "bg-tf-24", Weekly: "bg-tf-w", Monthly: "bg-tf-m" };
const keyOf = (m: { ticker: string; timeframe: string }) => `${m.ticker}:${m.timeframe}`;
const CUSTOM = "Custom drawing";
/** Scans start strict: at 80% a chart has to make every swing of the pattern. */
const DEFAULT_MATCH = 80;
const SAVED_KEY = ["sketch-patterns"] as const;
const TRACK_KEY = ["sketch-tracking"] as const;

// The page follows the "design like Damien" system (styles.css `.dd`): hairline cards with 16px corners, Geist with tight headings,
// mono figures, one accent, entrance-only motion, in the website's own light and dark colours.
const card = "dd-card";
const pill = (on: boolean) => `rounded-full border px-3 py-1.5 text-[13px] transition-colors max-sm:min-h-10 ${on ? "border-transparent bg-brand font-bold text-on-brand" : "border-(--dd-line) font-medium text-(--dd-fg2) hover:text-(--dd-fg)"}`;
const ghost = "inline-flex items-center justify-center gap-1.5 rounded-full border border-(--dd-line) px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-(--dd-bg) disabled:opacity-50 max-sm:min-h-10 max-sm:min-w-10";
const primary = "inline-flex items-center justify-center gap-2 rounded-full bg-brand px-6 py-2.5 text-[14.5px] font-bold tracking-tight text-on-brand transition-opacity hover:opacity-90 disabled:opacity-50 max-sm:min-h-12";
const money = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(v);
const ret = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);
const dateOf = (seconds: number | undefined) => new Date((seconds ?? 0) * 1000).toLocaleDateString();
const path = (points: Point[], w: number, h: number) => points.map((p, i) => `${i ? "L" : "M"}${(p.x * w).toFixed(2)},${((1 - p.y) * h).toFixed(2)}`).join(" ");
const thumb = (p: Point): Point => ({ x: .06 + p.x * .88, y: .08 + p.y * .84 });
const SHORT: Record<string, string> = { "Head and Shoulders": "Head & Shoulders", "Inverse Head and Shoulders": "Inverse H & S", "Ascending Triangle": "Asc. Triangle", "Descending Triangle": "Desc. Triangle" };

type View = "candles" | "line";

/** The trendlines and the breakout arrow that go with a preset, drawn in the same box as its price line. */
function PresetMarks({ preset, w, h, fit = (p) => p }: { preset: Preset; w: number; h: number; fit?: (p: Point) => Point }) {
  const [from, to] = [fit(preset.arrow[0]), fit(preset.arrow[1])];
  const ax = from.x * w, ay = (1 - from.y) * h, bx = to.x * w, by = (1 - to.y) * h;
  const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len, head = Math.min(len * .45, h * .09);
  const wing = (side: number) => `${(bx - head * (ux + side * .6 * -uy)).toFixed(2)},${(by - head * (uy + side * .6 * ux)).toFixed(2)}`;
  const colour = preset.breakout === "up" ? "var(--long)" : "var(--short)";
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {preset.lines.map((l, i) => <path key={i} d={path(l.map(fit), w, h)} stroke="var(--level-pd)" strokeWidth="1.5" opacity=".75" vectorEffect="non-scaling-stroke" />)}
      <path d={`M${ax.toFixed(2)},${ay.toFixed(2)} L${bx.toFixed(2)},${by.toFixed(2)} M${wing(1)} L${bx.toFixed(2)},${by.toFixed(2)} L${wing(-1)}`} stroke={colour} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/** Prices in the chart frame, as candles or as a closing line, with the pattern drawn at its own prices over the candles it was found on (a dot on each turn) and the current window shaded. */
const PriceChart = memo(function PriceChart({ candles, view, line, pad = 0, turns, lines, tall = false, shade = 0 }: { candles: Candle[]; view: View; line?: number[]; pad?: number; turns?: number[]; lines?: [number, number, number, number][]; tall?: boolean; shade?: number }) {
  const fill = useId();
  const W = 800, H = 240, fit = line && line.length > 1 ? line : [];
  const frame = `block w-full rounded-xl border border-chart-frame bg-(--chart-std) ${tall ? "h-52 sm:h-64" : "h-36 sm:h-28"}`;
  const shadeRect = shade > 0 && <rect x={W * (1 - shade)} y="0" width={W * shade} height={H} fill="var(--brand)" opacity=".12" />;
  const low = view === "line" ? candles.map((c) => c.close) : candles.map((c) => c.low), high = view === "line" ? low : candles.map((c) => c.high);
  // Percent moves are what the pattern was matched on, so the scale is in percent terms too.
  const lo = Math.log(Math.min(...low, ...fit)), span = Math.log(Math.max(...high, ...fit)) - lo || 1;
  const y = (price: number) => H * (.92 - .84 * (Math.log(price) - lo) / span);
  const step = W / Math.max(1, candles.length), x = (i: number) => step * (i + .5), body = Math.max(.6, step * .62);
  const over = fit.map((v, i) => `${i ? "L" : "M"}${x(pad + i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const marks = over && (
    <g>
      {(lines ?? []).map(([a, p, b, q], i) => <line key={i} x1={x(a)} y1={y(p)} x2={x(b)} y2={y(q)} stroke="var(--level-pd)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />)}
      <path d={over} fill="none" stroke="var(--brand)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
      {(turns ?? []).map((i) => fit[i - pad] != null && <ellipse key={i} cx={x(i)} cy={y(fit[i - pad]!)} rx="4" ry="5" fill="var(--brand)" />)}
    </g>
  );
  if (view === "line") {
    const d = candles.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(2)},${y(c.close).toFixed(2)}`).join(" ");
    return (
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Closing price chart" className={frame}>
        <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--long)" stopOpacity=".2" /><stop offset="100%" stopColor="var(--long)" stopOpacity="0" /></linearGradient></defs>
        {shadeRect}
        <path d={`${d} L${x(candles.length - 1)},${H} L${x(0)},${H} Z`} fill={`url(#${fill})`} />
        <path d={d} fill="none" stroke="var(--long)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {marks}
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Candle chart" className={frame}>
      {shadeRect}
      {[true, false].map((up) => {
        // One path per colour: every wick, then every body. A card of 170 candles is two elements, not 500.
        let wicks = "", bodies = "";
        candles.forEach((c, i) => {
          if ((c.close >= c.open) !== up) return;
          const top = y(Math.max(c.open, c.close)), h = Math.max(.8, y(Math.min(c.open, c.close)) - top), left = x(i) - body / 2;
          wicks += `M${x(i).toFixed(2)},${y(c.high).toFixed(2)}V${y(c.low).toFixed(2)}`;
          bodies += `M${left.toFixed(2)},${top.toFixed(2)}h${body.toFixed(2)}v${h.toFixed(2)}h${(-body).toFixed(2)}z`;
        });
        const colour = up ? "var(--long)" : "var(--short)";
        return <g key={String(up)}><path d={wicks} fill="none" stroke={colour} strokeWidth="1" vectorEffect="non-scaling-stroke" /><path d={bodies} fill={colour} /></g>;
      })}
      {marks}
    </svg>
  );
});

function Returns({ values, label }: { values: (number | null)[]; label: (n: number) => string }) {
  return (
    <dl className="grid grid-cols-3 divide-x divide-(--dd-line) rounded-xl border border-(--dd-line)">
      {[5, 10, 20].map((n, j) => (
        <div key={n} className="min-w-0 px-3 py-2">
          <dt className="truncate text-[11.5px] text-muted-foreground">{label(n)}</dt>
          <dd className={`dd-mono text-[14.5px] font-bold ${values[j] == null ? "text-muted-foreground" : (values[j] ?? 0) < 0 ? "text-short" : "text-long"}`}>{ret(values[j])}</dd>
        </div>
      ))}
    </dl>
  );
}

const num = (v: number | null, digits = 1, unit = "") => (v == null ? "—" : `${v.toFixed(digits)}${unit}`);
const STAT_ROWS: [string, (g: ScanGroup) => string][] = [
  ["Scans run", (g) => String(g.runs)],
  ["Matches per scan", (g) => num(g.perRun)],
  ["Scans with no match", (g) => String(g.empty)],
  ["Saved", (g) => String(g.saved)],
  ["Dismissed", (g) => String(g.dismissed)],
  ["Save rate", (g) => num(g.saveRate, 0, "%")],
  ["Average score, saved", (g) => num(g.savedScore, 1, "%")],
  ["Average score, dismissed", (g) => num(g.dismissedScore, 1, "%")],
];
function StatsView({ data }: { data: Awaited<ReturnType<typeof loadTracking>> }) {
  const s = scanStats(data.scans, data.marks), byId = new Map(data.scans.map((x) => [x.id, x]));
  const saved = data.marks.filter((m) => m.verdict === "saved").slice(0, 30);
  if (!s.all.runs) return <p className="rounded-xl bg-muted p-3 text-[13.5px] text-muted-foreground">No scans recorded yet. Run a scan, then Save the results worth keeping and Dismiss the ones that are not.</p>;
  return (
    <div className="grid gap-4">
      <table className="w-full text-[13.5px]">
        <thead><tr className="text-left text-[12px] text-muted-foreground"><th className="py-1 font-semibold">&nbsp;</th><th className="py-1 text-right font-semibold">Strict ({STRICT_AT}%+)</th><th className="py-1 text-right font-semibold">Looser</th><th className="py-1 text-right font-semibold">All</th></tr></thead>
        <tbody>{STAT_ROWS.map(([label, read]) => (
          <tr key={label} className="border-t border-(--dd-line)"><th scope="row" className="py-1.5 pr-2 text-left font-semibold">{label}</th>{[s.strict, s.loose, s.all].map((g, i) => <td key={i} className="py-1.5 text-right font-bold tabular-nums">{read(g)}</td>)}</tr>
        ))}</tbody>
      </table>
      <div className="grid gap-2">
        <h3 className="text-[14.5px] font-bold">Saved setups</h3>
        {!saved.length ? <p className="text-[13.5px] text-muted-foreground">Nothing saved yet.</p> : (
          <ul className="grid gap-1 text-[13.5px]">{saved.map((m) => { const run = byId.get(m.scan_id); return (
            <li key={`${m.scan_id}:${m.ticker}:${m.timeframe}`} className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-baseline gap-2 rounded-xl bg-muted px-2 py-1.5"><strong className="flex items-center gap-2"><TickerIcon symbol={m.ticker} />{m.ticker}</strong><span className="truncate text-muted-foreground">{run ? `${run.pattern} · ${m.timeframe || run.timeframe} · ${run.threshold}% min` : "—"} · {new Date(m.created_at).toLocaleDateString()}</span><span className="font-bold tabular-nums text-brand">{Number(m.score).toFixed(1)}%</span></li>
          ); })}</ul>
        )}
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="dd-mono text-[12px] text-(--dd-fg2)">0{n}</span>
      <h2 className="min-w-0 truncate text-[17px] font-bold">{title}</h2>
      {children}
    </div>
  );
}

function SketchPage() {
  const [dark, toggleTheme] = usePageTheme();
  const [tab, setTab] = useState<Tab>("library");
  const [selected, setSelected] = useState(presets[0]!.name);
  const [points, setPoints] = useState<Point[]>(presets[0]!.points);
  const [undo, setUndo] = useState<Point[]>([]);
  const [threshold, setThreshold] = useState(DEFAULT_MATCH);
  const [matches, setMatches] = useState<Match[]>([]);
  const [scanned, setScanned] = useState(0);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [status, setStatus] = useState<"idle" | "done" | "stopped">("idle");
  const [failed, setFailed] = useState<{ ticker: string; reason: string }[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [help, setHelp] = useState(false);
  const [showFailures, setShowFailures] = useState(false);
  const [detailMatch, setDetailMatch] = useState<Match | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [view, setView] = useState<View>("candles");
  const [scanId, setScanId] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<string, Verdict>>({});
  const [showDismissed, setShowDismissed] = useState(false);
  const [stats, setStats] = useState(false);
  const [scanInput, setScanInput] = useState({ points, threshold });
  const cancel = useRef(false), drawing = useRef(false), detailRequest = useRef(0);
  const results = useRef<HTMLElement>(null);

  const qc = useQueryClient();
  const savedQuery = useQuery({ queryKey: SAVED_KEY, queryFn: listPatterns, retry: 1 });
  const saved = savedQuery.data ?? [];
  const tracking = useQuery({ queryKey: TRACK_KEY, queryFn: loadTracking, enabled: stats, retry: 1 });
  const scanMutation = useMutation({ mutationFn: useServerFn(scanBatch) });
  const finish = useServerFn(finishScan);
  const detailMutation = useMutation({ mutationFn: useServerFn(getSeries) });
  const saveMutation = useMutation({ mutationFn: savePattern, onSuccess: () => { void qc.invalidateQueries({ queryKey: SAVED_KEY }); setSaving(false); setName(""); setTab("saved"); } });
  const deleteMutation = useMutation({ mutationFn: deletePattern, onSuccess: () => qc.invalidateQueries({ queryKey: SAVED_KEY }), onError: (e) => setError(e.message) });

  async function scan() {
    const input = { points: [...points], threshold };
    setScanInput(input); setScanId(null); setMarks({}); setShowDismissed(false); cancel.current = false; setStopping(false); setRunning(true); setStatus("idle"); setMatches([]); setFailed([]); setScanned(0); setSkipped(0); setError("");
    // On a phone the results sit below the fold: bring them into view as the search starts.
    if (window.matchMedia("(max-width: 640px)").matches) results.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // The record of this run is kept beside the search: a recording problem never stops or fails the search itself.
    const run = await startScan({ pattern: selected, threshold }).catch(() => null);
    setScanId(run);
    // Every timeframe is searched, group by group; LANES groups run side by side.
    const jobs = TIMEFRAMES.flatMap((timeframe) => Array.from({ length: Math.ceil(TOTAL / SCAN_BATCH) }, (_, i) => ({ timeframe, offset: i * SCAN_BATCH })));
    let next = 0, seen = 0;
    const lane = async () => {
      while (next < jobs.length && !cancel.current) {
        const job = jobs[next++]!, batch = await scanMutation.mutateAsync({ data: { ...input, ...job, ...(run ? { scanId: run } : {}) } });
        seen += 1;
        setScanned(seen);
        setFailed((p) => [...p, ...batch.failures.map((f) => ({ ...f, ticker: `${f.ticker} ${job.timeframe}` }))]);
        setSkipped((p) => p + batch.insufficient);
        setMatches((p) => [...p, ...batch.matches].sort(byRank));
        for (const m of batch.matches) window.dispatchEvent(new CustomEvent("price-health-snapshot", { detail: { key: `${m.ticker}:${m.timeframe} snapshot`, latest: m.asOf, checkedAt: Date.now() / 1000, status: "unverified" } }));
      }
    };
    try {
      await Promise.all(Array.from({ length: LANES }, lane));
      setStatus(cancel.current ? "stopped" : "done");
    } catch (e) {
      cancel.current = true;
      setError(e instanceof Error ? e.message : "The search could not finish. Please try again.");
      setStatus("stopped");
    } finally {
      setRunning(false);
      if (run) void finish({ data: { scanId: run } }).then(() => qc.invalidateQueries({ queryKey: TRACK_KEY })).catch(() => undefined);
    }
  }
  /** Save or dismiss one result; choosing the same again takes the choice back. */
  async function mark(m: Match, verdict: Verdict) {
    if (!scanId) return;
    const k = keyOf(m), before = marks[k], undo = before === verdict;
    setMarks((p) => { const next = { ...p }; if (undo) delete next[k]; else next[k] = verdict; return next; });
    try {
      if (undo) await unmarkResult({ scanId, ticker: m.ticker, timeframe: m.timeframe }); else await markResult({ scanId, ticker: m.ticker, timeframe: m.timeframe, verdict, score: m.score, price: m.price });
      void qc.invalidateQueries({ queryKey: TRACK_KEY });
    } catch (e) {
      setMarks((p) => { const next = { ...p }; if (before) next[k] = before; else delete next[k]; return next; });
      setError(e instanceof Error ? e.message : "Your choice could not be saved.");
    }
  }
  async function expand(m: Match) {
    const id = ++detailRequest.current;
    setDetailMatch(m); setDetail(null); setDetailError("");
    try {
      const d = await detailMutation.mutateAsync({ data: { ticker: m.ticker, points: scanInput.points, timeframe: m.timeframe } });
      if (detailRequest.current === id) setDetail(d);
    } catch (e) { if (detailRequest.current === id) setDetailError(e instanceof Error ? e.message : "History could not be loaded."); }
  }
  const position = (e: PointerEvent<SVGSVGElement>): Point => { const b = e.currentTarget.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: 1 - Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) }; };
  const load = (label: string, shape: Point[]) => { setUndo(points); setSelected(label); setPoints(shape); };
  const clear = () => load(CUSTOM, []);
  const first = points[0], last = points.at(-1);
  const shown = presets.find((p) => p.name === selected && p.points === points);
  const dismissed = matches.filter((m) => marks[keyOf(m)] === "dismissed").length;
  const listed = showDismissed ? matches : matches.filter((m) => marks[keyOf(m)] !== "dismissed");
  const allFailed = status === "done" && failed.length === TOTAL * TIMEFRAMES.length;

  return (
    <div className="dd min-h-dvh">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="sketch" />
        <PageMenu>
          <button type="button" onClick={() => setHelp(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-pill bg-card px-3 text-[13px] font-semibold shadow-box"><CircleHelp className="size-4" aria-hidden />How it works</button>
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
        </PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1280px] gap-4 px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:gap-5 sm:px-6 sm:py-5">
        <div className="dd-rise grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:items-end">
          <div className="contents sm:block sm:min-w-0">
            <h1 className="text-[28px] font-bold sm:text-[34px]">Sketch</h1>
            <p className="order-last col-span-2 text-[13.5px] font-light text-muted-foreground sm:mt-0.5 sm:text-[14.5px]">Draw a shape or pick a classic pattern, then search every timeframe for the stocks making it now.</p>
          </div>
          <span className="dd-label inline-flex shrink-0 items-center gap-1.5"><Layers className="size-3.5" aria-hidden />{TOTAL} stocks<span className="max-sm:hidden">and funds</span></span>
        </div>

        <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)] sm:gap-5">
          <section aria-label="Your pattern" className={`${card} dd-rise grid content-start gap-3 p-4`} style={{ "--i": 1 } as CSSProperties}>
            <Step n="1" title="Your pattern" />
            <div role="tablist" aria-label="Pattern input" className="grid grid-cols-3 gap-2">
              {([["library", "Library", Layers], ["draw", "Draw", PencilLine], ["saved", "Saved", Bookmark]] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`${pill(tab === id)} inline-flex items-center justify-center gap-1.5`}>
                  <Icon className="size-3.5" aria-hidden />{label}{id === "saved" && saved.length > 0 && <span className="tabular-nums">{saved.length}</span>}
                </button>
              ))}
            </div>
            {tab === "library" ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-3">
                {presets.map((p) => {
                  const on = selected === p.name;
                  return (
                    <button key={p.name} type="button" aria-label={p.name} aria-pressed={on} onClick={() => load(p.name, p.points)}
                      className={`relative grid min-w-0 gap-1 rounded-xl border bg-(--chart-std) px-1.5 pb-1.5 pt-2 ${on ? "border-brand outline-2 outline-brand" : "border-(--dd-line)"}`}>
                      <svg viewBox="0 0 100 46" preserveAspectRatio="none" aria-hidden="true" className="h-12 w-full"><PresetMarks preset={p} w={100} h={46} fit={thumb} /><path d={path(p.points.map(thumb), 100, 46)} fill="none" stroke={on ? "var(--brand)" : "currentColor"} strokeWidth="1.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
                      <span className="truncate text-[11.5px] font-semibold">{SHORT[p.name] ?? p.name}</span>
                      {on && <Check className="absolute right-1 top-1 size-3 text-brand" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            ) : tab === "draw" ? (
              <div className="grid justify-items-start gap-2 rounded-xl bg-muted p-3">
                <p className="text-[14.5px] font-bold">Make the pattern yours</p>
                <p className="text-[13.5px] text-muted-foreground">Drag one line from left to right on the canvas. Only the shape counts, not the price.</p>
                <button type="button" className={ghost} onClick={clear}>Start a new drawing<ArrowRight className="size-3.5" aria-hidden /></button>
              </div>
            ) : savedQuery.isError ? (
              <div className="grid justify-items-start gap-2 rounded-xl bg-muted p-3" role="alert">
                <p className="text-[13.5px]">Saved patterns could not be loaded.</p>
                <button type="button" className={ghost} onClick={() => void savedQuery.refetch()}>Try again</button>
              </div>
            ) : !saved.length ? (
              <p className="rounded-xl bg-muted p-3 text-[13.5px] text-muted-foreground">{savedQuery.isLoading ? "Loading your saved patterns…" : "Nothing saved yet. Use Save above the canvas to keep a shape for later scans; it stays private to your account."}</p>
            ) : (
              <ul className="grid max-h-72 gap-1.5 overflow-y-auto">
                {saved.map((p) => (
                  <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-xl border border-(--dd-line) bg-card">
                    <button type="button" onClick={() => load(p.name, p.points)} className="inline-flex min-w-0 items-center gap-2 px-2.5 py-2 text-left text-[13.5px] font-semibold"><Bookmark className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{p.name}</span></button>
                    <IconHint word="Delete pattern"><button type="button" aria-label={`Delete ${p.name}`} disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(p.id)} className="grid size-9 place-items-center text-muted-foreground disabled:opacity-50"><Trash2 className="size-4" aria-hidden /></button></IconHint>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Canvas and scan" className={`${card} dd-rise grid content-start gap-3 p-4`} style={{ "--i": 2 } as CSSProperties}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <h2 className="truncate text-[16px] font-bold">{selected}</h2>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" aria-label="Undo pattern change" title="Undo" disabled={!undo.length || running} onClick={() => { setPoints(undo); setUndo([]); setSelected(CUSTOM); }} className={ghost}><RotateCcw className="size-3.5" aria-hidden /></button>
                <button type="button" disabled={!points.length || running} onClick={clear} className={ghost}><Trash2 className="size-3.5" aria-hidden />Clear</button>
                <button type="button" disabled={points.length < 2 || running} onClick={() => { setName(selected === CUSTOM ? "" : selected); saveMutation.reset(); setSaving(true); }} className={ghost}><Bookmark className="size-3.5" aria-hidden />Save</button>
              </div>
            </div>
            <div className="relative">
              <svg viewBox="0 0 800 290" preserveAspectRatio="none" role="img" aria-label="Draw your chart pattern from left to right"
                className="block h-56 w-full cursor-crosshair touch-none rounded-xl border border-chart-frame bg-(--chart-std) sm:h-64"
                onPointerDown={(e) => { if (running) return; e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; setUndo(points); setSelected(CUSTOM); setPoints([position(e)]); }}
                onPointerMove={(e) => { if (!drawing.current) return; const p = position(e); setPoints((prev) => (p.x <= (prev.at(-1)?.x ?? 0) || prev.length >= 400 ? prev : [...prev, p])); }}
                onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }}>
                {shown && <PresetMarks preset={shown} w={800} h={290} />}
                {points.length > 1 && first && last && (
                  <>
                    <path d={`${path(points, 800, 290)} L${last.x * 800},290 L${first.x * 800},290 Z`} fill="var(--brand)" opacity=".1" />
                    <path d={path(points, 800, 290)} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  </>
                )}
              </svg>
              {!points.length && <p className="pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-1 text-center text-[13.5px] text-muted-foreground"><PencilLine className="size-6" aria-hidden /><strong className="text-[14.5px] text-foreground">Draw your pattern</strong>Click and drag one line from left to right</p>}
            </div>
            <p className="flex justify-between text-[12px] font-semibold text-muted-foreground"><span>Up is a higher price</span><span>Time runs left to right</span></p>

            <div className="grid gap-3 border-t border-(--dd-line) pt-3">
              <Step n="2" title="Search" />
              <p className="text-[13.5px] text-muted-foreground">One search covers 4H, Daily, Weekly and Monthly charts; each result names the timeframe it was found on.</p>
              <label className="grid gap-1.5 text-[13px] font-semibold text-muted-foreground">
                <span className="flex justify-between">Minimum match<strong className="text-[14.5px] tabular-nums text-foreground">{threshold}%</strong></span>
                <input type="range" min="0" max="100" step="1" value={threshold} disabled={running} onChange={(e) => setThreshold(Number(e.target.value))} className="h-8 w-full accent-(--brand) sm:h-auto" />
                <span className="flex justify-between text-[12px] font-normal"><span>More results</span><span>Closer shape</span></span>
              </label>
            </div>
              <div className="grid max-sm:sticky max-sm:bottom-[calc(0.75rem+env(safe-area-inset-bottom))] max-sm:z-10">
              {running
                ? <button type="button" className={`${primary} bg-short! max-sm:shadow-lg`} disabled={stopping} onClick={() => { cancel.current = true; setStopping(true); }}><Square className="size-4" aria-hidden />{stopping ? "Stopping after this group…" : "Stop search"}</button>
                : <button type="button" className={`${primary} max-sm:shadow-lg`} disabled={points.length < 2} onClick={() => void scan()}><Search className="size-4" aria-hidden />Search</button>}
              </div>
          </section>
        </div>

        <section ref={results} aria-label="Matching charts" className="dd-rise grid scroll-mt-3 gap-3" style={{ "--i": 3 } as CSSProperties}>
          <div className="grid gap-1">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <Step n="3" title="Matching charts"><span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[13px] font-bold tabular-nums">{matches.length}</span></Step>
              <div role="group" aria-label="Chart type" className="flex shrink-0 gap-1.5">
                <IconHint word="Scan stats"><button type="button" aria-label="Scan stats" onClick={() => setStats(true)} className={`${pill(false)} inline-flex items-center gap-1.5`}><BarChart3 className="size-3.5" aria-hidden /><span className="max-sm:hidden">Stats</span></button></IconHint>
                {([["candles", "Candles", CandlestickChart], ["line", "Line", LineIcon]] as const).map(([id, label, Icon]) => (
                  <IconHint key={id} word={label}><button type="button" aria-pressed={view === id} aria-label={label} onClick={() => setView(id)} className={`${pill(view === id)} inline-flex items-center gap-1.5`}><Icon className="size-3.5" aria-hidden /><span className="max-sm:hidden">{label}</span></button></IconHint>
                ))}
              </div>
            </div>
            <p className="text-[13.5px] text-muted-foreground">{running ? "Matches appear as each group finishes." : status === "idle" ? "Real setups only, higher timeframes first." : `Monthly, Weekly, Daily and 4H · ${scanInput.threshold}% minimum match · higher timeframes first`}</p>
          </div>
          {(running || status !== "idle") && (
            <div className={`${card} grid gap-2 p-3`}>
              <div className="flex items-center justify-between gap-2 text-[13.5px] font-semibold">
                <span className="inline-flex items-center gap-1.5">{running ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}{running ? "Searching all timeframes" : status === "done" ? "Search complete" : "Search stopped"}</span>
                <strong className="tabular-nums">{Math.round((scanned / GROUPS) * 100)}%</strong>
              </div>
              <div role="progressbar" aria-label="Scan progress" aria-valuenow={scanned} aria-valuemin={0} aria-valuemax={GROUPS} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand" style={{ width: `${(scanned / GROUPS) * 100}%` }} /></div>
              {(failed.length > 0 || skipped > 0) && <button type="button" onClick={() => setShowFailures(true)} className="inline-flex items-center gap-1 justify-self-start text-[13px] font-semibold text-muted-foreground underline">{failed.length} charts unavailable · {skipped} with too little history<ChevronRight className="size-3.5" aria-hidden /></button>}
            </div>
          )}
          {error && <p role="alert" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-short bg-card px-3 py-2 text-[13.5px] font-semibold text-short">{error}<IconHint word="Dismiss"><button type="button" aria-label="Dismiss error" onClick={() => setError("")}><X className="size-4" aria-hidden /></button></IconHint></p>}
          {dismissed > 0 && <button type="button" onClick={() => setShowDismissed((v) => !v)} className="justify-self-start text-[13px] font-semibold text-muted-foreground underline">{dismissed} dismissed · {showDismissed ? "hide" : "show"}</button>}
          {!matches.length ? (
            <div className={`${card} grid justify-items-center gap-1 px-4 py-10 text-center`}>
              <h3 className="text-[16px] font-bold">{running ? "Looking for your pattern…" : allFailed ? "Price data is temporarily unavailable" : status !== "idle" ? "No close matches" : "Pick a shape and search"}</h3>
              <p className="max-w-md text-[13.5px] text-muted-foreground">{running ? "Reading each chart's swings on four timeframes." : allFailed ? "Yahoo Finance could not supply prices. Please try again later." : status !== "idle" ? "No chart is making this pattern right now on any timeframe. Try another pattern; lowering the minimum lets in looser fits." : "Choose a pattern, press Search, and the matching charts show here."}</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {listed.map((m) => {
                const verdict = marks[keyOf(m)], i = matches.indexOf(m);
                return (
                <article key={keyOf(m)} aria-label={`${m.ticker} ${m.timeframe}`} className={`${card} grid min-w-0 gap-2 p-4 [contain-intrinsic-size:auto_340px] [content-visibility:auto] ${verdict === "dismissed" ? "opacity-60" : ""} ${verdict === "saved" ? "border-brand!" : ""}`}>
                  <button type="button" aria-label={`${m.ticker} ${m.timeframe} pattern history`} onClick={() => void expand(m)} className="grid min-w-0 gap-2 text-left">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                    <span className="flex min-w-0 items-baseline gap-2"><span className="dd-mono text-[12px] text-muted-foreground">{String(i + 1).padStart(2, "0")}</span><TickerIcon symbol={m.ticker} /><strong className="text-xl font-bold tracking-tight">{m.ticker}</strong><span data-testid="timeframe" className={`shrink-0 self-center rounded-full px-2 py-0.5 text-[12px] font-bold text-white ${TF_TONE[m.timeframe]}`}>{m.timeframe}</span><span className="dd-mono truncate text-[13px] text-muted-foreground">{money(m.price)}</span></span>
                    <span className="dd-mono text-xl font-light">{m.score.toFixed(1)}<small className="ml-0.5 text-[12px] text-muted-foreground">% match</small></span>
                  </div>
                  <PriceChart candles={m.candles} view={view} line={m.line} pad={m.pad} turns={m.turns} lines={m.lines} />
                  <p className="flex flex-wrap gap-x-3 text-[12px] font-semibold text-muted-foreground"><span className="inline-flex items-center gap-1"><i className="h-0.5 w-4 bg-long" aria-hidden />{view === "candles" ? "Candles" : "Closing price"}</span><span className="inline-flex items-center gap-1"><i className="h-0 w-4 border-t-2 border-dashed border-brand" aria-hidden />The pattern on the chart's own turns</span><span>{m.candles.length - m.pad} {m.timeframe} candles</span></p>
                  <p className="dd-label">{m.stats.count} past {m.stats.count === 1 ? "time" : "times"} at 80%+ match · average move after</p>
                  <Returns values={m.stats.averages} label={(n) => `+${n} candles`} />
                  </button>
                  <div className="grid grid-cols-2 gap-2 border-t border-(--dd-line) pt-3">
                    <button type="button" disabled={!scanId} aria-pressed={verdict === "saved"} onClick={() => void mark(m, "saved")} className={`${pill(verdict === "saved")} inline-flex items-center justify-center gap-1.5 disabled:opacity-50`}>{verdict === "saved" ? <BookmarkCheck className="size-3.5" aria-hidden /> : <Bookmark className="size-3.5" aria-hidden />}{verdict === "saved" ? "Saved" : "Save"}</button>
                    <button type="button" disabled={!scanId} aria-pressed={verdict === "dismissed"} onClick={() => void mark(m, "dismissed")} className={`${pill(false)} inline-flex items-center justify-center gap-1.5 disabled:opacity-50`}><XCircle className="size-3.5" aria-hidden />{verdict === "dismissed" ? "Dismissed · undo" : "Dismiss"}</button>
                  </div>
                </article>
                );
              })}
            </div>
          )}
          <p className="text-center text-[12px] text-muted-foreground">A match is a resemblance, not a trading signal. Prices from Yahoo Finance, kept for 30 minutes.</p>
        </section>
      </main>
      <BackToTop />

      <Dialog open={saving} onOpenChange={setSaving}>
        <DialogContent>
          <DialogTitle>Save your pattern</DialogTitle>
          <DialogDescription>Keep this shape for later scans. Saved patterns are private to your account.</DialogDescription>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); saveMutation.mutate({ name, points }); }}>
            <label className="grid gap-1 text-[13px] font-semibold text-muted-foreground">Pattern name
              <input autoFocus maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My breakout setup" className="h-11 rounded-xl border border-(--dd-line) bg-card px-3 text-[16px] font-semibold text-foreground outline-hidden focus:border-brand" />
            </label>
            <button type="submit" className={primary} disabled={saveMutation.isPending || !name.trim()}>{saveMutation.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}Save pattern</button>
            {saveMutation.isError && <p role="alert" className="text-[13.5px] font-semibold text-short">{saveMutation.error.message}</p>}
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent>
          <DialogTitle>How Sketch works</DialogTitle>
          <DialogDescription>One shape, compared with {TOTAL} charts.</DialogDescription>
          <div className="grid gap-3 text-[13.5px]">
            <p><strong className="block">1 · Choose or draw</strong>Pick a classic pattern, draw one line from left to right, or load a saved shape.</p>
            <p><strong className="block">2 · Search every timeframe</strong>Each chart is read as its own swing highs and lows on Monthly, Weekly, Daily and 4H candles, the higher timeframes first. A classic pattern is found by its own rules, not by looks: a double top needs a run-up, two highs at the same price and price now at the dip between them; a flag needs a sharp move, then a pause held between two parallel lines; a triangle's highs must step down and its lows step up. A chart that breaks one rule is not listed, and neither is a pattern that broke out long ago. The score is how clean the pattern is. The dashed line on a card joins the chart's own turns and the solid lines are the pattern's trendlines. A shape you draw yourself is paired turn for turn with the chart's latest swings instead.</p>
            <p><strong className="block">3 · Read the history</strong>Past results count the separate earlier times the same stock made the pattern on that timeframe at 80% or more. The moves shown are averages 5, 10 and 20 candles later — what happened before, not a forecast.</p>
            <p className="text-muted-foreground">4H candles join regular-session hourly prices into four-hour blocks. Prices are kept for 30 minutes; this is not a live quote feed.</p>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={stats} onOpenChange={setStats}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto max-sm:p-4 sm:max-w-2xl">
          <DialogTitle>Scan stats</DialogTitle>
          <DialogDescription>The last {TRACK_DAYS} days. Strict scans use a minimum match of {STRICT_AT}% or more; a higher save rate means the results were worth keeping.</DialogDescription>
          {tracking.isError ? (
            <div role="alert" className="grid justify-items-start gap-2 text-[13.5px]">Scan stats could not be loaded.<button type="button" className={ghost} onClick={() => void tracking.refetch()}>Try again</button></div>
          ) : !tracking.data ? (
            <p className="inline-flex items-center gap-2 text-[13.5px] text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden />Loading…</p>
          ) : (
            <StatsView data={tracking.data} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showFailures} onOpenChange={setShowFailures}>
        <DialogContent>
          <DialogTitle>Scan coverage</DialogTitle>
          <DialogDescription>{failed.length} charts unavailable; {skipped} have too few candles on a timeframe. No ticker was swapped for another.</DialogDescription>
          <ul className="grid max-h-72 gap-1 overflow-y-auto text-[13.5px]">{failed.map((f) => <li key={f.ticker} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2"><strong>{f.ticker}</strong><span className="text-muted-foreground">{f.reason}</span></li>)}</ul>
        </DialogContent>
      </Dialog>

      <Dialog open={detailMatch != null} onOpenChange={(open) => { if (!open) { setDetailMatch(null); detailRequest.current++; } }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto max-sm:p-4 sm:max-w-2xl">
          <DialogTitle>{detailMatch?.ticker} · Pattern history</DialogTitle>
          <DialogDescription>{detailMatch?.timeframe} prices · the pattern's {detailMatch ? detailMatch.candles.length - detailMatch.pad : 0} candles are shaded</DialogDescription>
          {detailError ? (
            <div role="alert" className="grid justify-items-start gap-2 text-[13.5px]">{detailError}<button type="button" className={ghost} onClick={() => detailMatch && void expand(detailMatch)}>Try again</button></div>
          ) : !detail ? (
            <p className="inline-flex items-center gap-2 text-[13.5px] text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden />Loading price history…</p>
          ) : (
            <div className="grid gap-3">
              <PriceChart candles={detail.candles} view={view} tall shade={(detailMatch ? detailMatch.candles.length - detailMatch.pad : 0) / Math.max(1, detail.candles.length)} />
              <p className="flex justify-between text-[12px] font-semibold text-muted-foreground"><span>{dateOf(detail.candles[0]?.time)}</span><span>{dateOf(detail.candles.at(-1)?.time)}</span></p>
              <h3 className="text-[14.5px] font-bold">Closest past times this shape showed up</h3>
              {!detail.occurrences.length ? <p className="text-[13.5px] text-muted-foreground">No earlier stretch reached an 80% match.</p> : detail.occurrences.map((o) => (
                <div key={o.start} className="grid gap-2 rounded-xl border border-(--dd-line) p-2.5">
                  <p className="flex justify-between text-[13.5px] font-semibold"><strong>{dateOf(o.date)}</strong><span className="tabular-nums text-brand">{o.score.toFixed(1)}% match</span></p>
                  <PriceChart candles={o.candles} view={view} line={o.line} pad={o.pad} turns={o.turns} lines={o.lines} />
                  <Returns values={o.returns} label={(n) => `${n} candles later`} />
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
