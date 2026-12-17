import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowRight, Bookmark, Check, ChevronRight, CircleHelp, Layers, LoaderCircle, PencilLine, RotateCcw, Search, Square, Trash2, X } from "lucide-react";
import { BackToTop, PageMenu, PageSelect, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { normalize, presets, resample, type Point, type Timeframe } from "@/lib/sketch/patterns";
import { getSeries, scanBatch, SCAN_BATCH } from "@/lib/sketch/scanner.functions";
import { deletePattern, listPatterns, savePattern } from "@/lib/sketch/store";
import { tickers } from "@/lib/sketch/universe";

const TITLE = "Sketch — draw a chart pattern and find the stocks that match";
const DESCRIPTION = "Draw a chart pattern or pick one of 12 classic formations, scan 311 stocks and funds on Yahoo Finance prices, and see what followed similar shapes in the past.";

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
const TIMEFRAMES = ["4H", "Daily", "Weekly", "Monthly"] as const;
const LENGTHS = [24, 40, 64] as const;
const CUSTOM = "Custom drawing";
const SAVED_KEY = ["sketch-patterns"] as const;

const card = "rounded-lg border-[1.5px] border-edge bg-card shadow-box";
const pill = (on: boolean) => `rounded-full border px-3 py-1.5 text-[13px] font-semibold ${on ? "border-transparent bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`;
const ghost = "inline-flex items-center gap-1.5 rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50";
const primary = "inline-flex items-center justify-center gap-2 rounded-full bg-brand px-5 py-2.5 text-[14.5px] font-bold text-on-brand disabled:opacity-50";
const money = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(v);
const ret = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);
const dateOf = (seconds: number | undefined) => new Date((seconds ?? 0) * 1000).toLocaleDateString();
const path = (points: Point[], w: number, h: number) => points.map((p, i) => `${i ? "L" : "M"}${(p.x * w).toFixed(2)},${((1 - p.y) * h).toFixed(2)}`).join(" ");
const spread = (values: number[]) => normalize(values).map((y, i) => ({ x: i / Math.max(1, values.length - 1), y: .1 + y * .8 }));

/** Closing prices as a line in the chart frame, with the drawn pattern over it and the current window shaded. */
function LineChart({ values, overlay, tall = false, shade = 0 }: { values: number[]; overlay?: number[]; tall?: boolean; shade?: number }) {
  const fill = useId();
  const d = path(spread(values), 800, 240);
  return (
    <svg viewBox="0 0 800 240" preserveAspectRatio="none" role="img" aria-label="Closing price chart" className={`block w-full rounded-md border border-chart-frame bg-(--chart-std) ${tall ? "h-56 sm:h-64" : "h-28"}`}>
      <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--long)" stopOpacity=".2" /><stop offset="100%" stopColor="var(--long)" stopOpacity="0" /></linearGradient></defs>
      {shade > 0 && <rect x={800 * (1 - shade)} y="0" width={800 * shade} height="240" fill="var(--brand)" opacity=".12" />}
      <path d={`${d} L800,240 L0,240 Z`} fill={`url(#${fill})`} />
      <path d={d} fill="none" stroke="var(--long)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {overlay && overlay.length > 1 && <path d={path(spread(overlay), 800, 240)} fill="none" stroke="var(--brand)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function Returns({ values, label }: { values: (number | null)[]; label: (n: number) => string }) {
  return (
    <dl className="grid grid-cols-3 gap-2">
      {[5, 10, 20].map((n, j) => (
        <div key={n} className="min-w-0 rounded-md bg-muted px-2 py-1.5">
          <dt className="truncate text-[12px] font-semibold text-muted-foreground">{label(n)}</dt>
          <dd className={`text-[14.5px] font-bold tabular-nums ${values[j] == null ? "text-muted-foreground" : (values[j] ?? 0) < 0 ? "text-short" : "text-long"}`}>{ret(values[j])}</dd>
        </div>
      ))}
    </dl>
  );
}

function Step({ n, title, children }: { n: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-foreground text-[12px] font-extrabold text-background">{n}</span>
      <h2 className="min-w-0 truncate text-[16px] font-bold">{title}</h2>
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
  const [timeframe, setTimeframe] = useState<Timeframe>("Daily");
  const [windowLen, setWindowLen] = useState<(typeof LENGTHS)[number]>(40);
  const [threshold, setThreshold] = useState(60);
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
  const [scanInput, setScanInput] = useState({ points, timeframe, windowLen, threshold });
  const cancel = useRef(false), drawing = useRef(false), detailRequest = useRef(0);

  const qc = useQueryClient();
  const savedQuery = useQuery({ queryKey: SAVED_KEY, queryFn: listPatterns, retry: 1 });
  const saved = savedQuery.data ?? [];
  const scanMutation = useMutation({ mutationFn: useServerFn(scanBatch) });
  const detailMutation = useMutation({ mutationFn: useServerFn(getSeries) });
  const saveMutation = useMutation({ mutationFn: savePattern, onSuccess: () => { void qc.invalidateQueries({ queryKey: SAVED_KEY }); setSaving(false); setName(""); setTab("saved"); } });
  const deleteMutation = useMutation({ mutationFn: deletePattern, onSuccess: () => qc.invalidateQueries({ queryKey: SAVED_KEY }), onError: (e) => setError(e.message) });

  async function scan() {
    const input = { points: [...points], timeframe, windowLen, threshold };
    setScanInput(input); cancel.current = false; setStopping(false); setRunning(true); setStatus("idle"); setMatches([]); setFailed([]); setScanned(0); setSkipped(0); setError("");
    try {
      for (let offset = 0; offset < TOTAL; offset += SCAN_BATCH) {
        if (cancel.current) break;
        const batch = await scanMutation.mutateAsync({ data: { ...input, offset } });
        setScanned(offset + batch.scanned);
        setFailed((p) => [...p, ...batch.failures]);
        setSkipped((p) => p + batch.insufficient);
        setMatches((p) => [...p, ...batch.matches].sort((a, b) => b.score - a.score));
      }
      setStatus(cancel.current ? "stopped" : "done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The scan could not finish. Please try again.");
      setStatus("stopped");
    } finally { setRunning(false); }
  }
  async function expand(m: Match) {
    const id = ++detailRequest.current;
    setDetailMatch(m); setDetail(null); setDetailError("");
    try {
      const d = await detailMutation.mutateAsync({ data: { ticker: m.ticker, points: scanInput.points, timeframe: scanInput.timeframe, windowLen: scanInput.windowLen } });
      if (detailRequest.current === id) setDetail(d);
    } catch (e) { if (detailRequest.current === id) setDetailError(e instanceof Error ? e.message : "History could not be loaded."); }
  }
  const position = (e: PointerEvent<SVGSVGElement>): Point => { const b = e.currentTarget.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: 1 - Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) }; };
  const load = (label: string, shape: Point[]) => { setUndo(points); setSelected(label); setPoints(shape); };
  const clear = () => load(CUSTOM, []);
  const first = points[0], last = points.at(-1);
  const allFailed = status === "done" && failed.length === TOTAL;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="sketch" />
        <PageMenu>
          <button type="button" onClick={() => setHelp(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-pill bg-card px-3 text-[13px] font-semibold shadow-box"><CircleHelp className="size-4" aria-hidden />How it works</button>
          <ThemeBulb dark={dark} onToggle={toggleTheme} />
        </PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1280px] gap-4 px-3 py-4 sm:gap-5 sm:px-6 sm:py-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight">Sketch</h1>
            <p className="mt-1 text-[14.5px] text-muted-foreground">Draw a shape or pick a classic pattern, then find the stocks whose chart looks like it now.</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold shadow-box"><Layers className="size-4" aria-hidden />{TOTAL} stocks and funds</span>
        </div>

        <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)] sm:gap-5">
          <section aria-label="Your pattern" className={`${card} grid content-start gap-3 p-3 sm:p-4`}>
            <Step n="1" title="Your pattern" />
            <div role="tablist" aria-label="Pattern input" className="grid grid-cols-3 gap-2">
              {([["library", "Library", Layers], ["draw", "Draw", PencilLine], ["saved", "Saved", Bookmark]] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`${pill(tab === id)} inline-flex items-center justify-center gap-1.5`}>
                  <Icon className="size-3.5" aria-hidden />{label}{id === "saved" && saved.length > 0 && <span className="tabular-nums">{saved.length}</span>}
                </button>
              ))}
            </div>
            {tab === "library" ? (
              <div className="grid grid-cols-3 gap-2">
                {presets.map((p) => {
                  const on = selected === p.name;
                  return (
                    <button key={p.name} type="button" aria-label={p.name} aria-pressed={on} onClick={() => load(p.name, p.points)}
                      className={`relative grid min-w-0 gap-1 rounded-md border bg-(--chart-std) px-1.5 pb-1.5 pt-2 ${on ? "border-brand outline-2 outline-brand" : "border-edge"}`}>
                      <svg viewBox="0 0 100 46" aria-hidden="true" className="h-10 w-full overflow-visible"><path d={path(p.points.map((a) => ({ ...a, y: .15 + a.y * .7 })), 100, 46)} fill="none" stroke={on ? "var(--brand)" : "currentColor"} strokeWidth="1.8" vectorEffect="non-scaling-stroke" /></svg>
                      <span className="truncate text-[11.5px] font-semibold">{p.name === "Inverse Head & Shoulders" ? "Inverse H & S" : p.name}</span>
                      {on && <Check className="absolute right-1 top-1 size-3 text-brand" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            ) : tab === "draw" ? (
              <div className="grid justify-items-start gap-2 rounded-md bg-muted p-3">
                <p className="text-[14.5px] font-bold">Make the pattern yours</p>
                <p className="text-[13.5px] text-muted-foreground">Drag one line from left to right on the canvas. Only the shape counts, not the price.</p>
                <button type="button" className={ghost} onClick={clear}>Start a new drawing<ArrowRight className="size-3.5" aria-hidden /></button>
              </div>
            ) : savedQuery.isError ? (
              <div className="grid justify-items-start gap-2 rounded-md bg-muted p-3" role="alert">
                <p className="text-[13.5px]">Saved patterns could not be loaded.</p>
                <button type="button" className={ghost} onClick={() => void savedQuery.refetch()}>Try again</button>
              </div>
            ) : !saved.length ? (
              <p className="rounded-md bg-muted p-3 text-[13.5px] text-muted-foreground">{savedQuery.isLoading ? "Loading your saved patterns…" : "Nothing saved yet. Use Save above the canvas to keep a shape for later scans; it stays private to your account."}</p>
            ) : (
              <ul className="grid max-h-72 gap-1.5 overflow-y-auto">
                {saved.map((p) => (
                  <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-md border border-edge bg-card">
                    <button type="button" onClick={() => load(p.name, p.points)} className="inline-flex min-w-0 items-center gap-2 px-2.5 py-2 text-left text-[13.5px] font-semibold"><Bookmark className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{p.name}</span></button>
                    <button type="button" aria-label={`Delete ${p.name}`} disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(p.id)} className="grid size-9 place-items-center text-muted-foreground disabled:opacity-50"><Trash2 className="size-4" aria-hidden /></button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Canvas and scan" className={`${card} grid content-start gap-3 p-3 sm:p-4`}>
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
                className="block h-56 w-full cursor-crosshair touch-none rounded-md border border-chart-frame bg-(--chart-std) sm:h-64"
                onPointerDown={(e) => { if (running) return; e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; setUndo(points); setSelected(CUSTOM); setPoints([position(e)]); }}
                onPointerMove={(e) => { if (!drawing.current) return; const p = position(e); setPoints((prev) => (p.x <= (prev.at(-1)?.x ?? 0) || prev.length >= 400 ? prev : [...prev, p])); }}
                onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }}>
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

            <div className="grid gap-3 border-t border-divider pt-3">
              <Step n="2" title="Set your scan" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div role="group" aria-label="Timeframe" className="grid gap-1.5">
                  <span className="text-[13px] font-semibold text-muted-foreground">Timeframe</span>
                  <div className="grid grid-cols-4 gap-1.5">{TIMEFRAMES.map((t) => <button key={t} type="button" disabled={running} aria-pressed={timeframe === t} onClick={() => setTimeframe(t)} className={`${pill(timeframe === t)} px-1!`}>{t}</button>)}</div>
                </div>
                <div role="group" aria-label="Pattern length" className="grid gap-1.5">
                  <span className="text-[13px] font-semibold text-muted-foreground">Pattern length (candles)</span>
                  <div className="grid grid-cols-3 gap-1.5">{LENGTHS.map((n) => <button key={n} type="button" disabled={running} aria-pressed={windowLen === n} onClick={() => setWindowLen(n)} className={pill(windowLen === n)}>{n}</button>)}</div>
                </div>
              </div>
              <label className="grid gap-1.5 text-[13px] font-semibold text-muted-foreground">
                <span className="flex justify-between">Minimum match<strong className="text-[14.5px] tabular-nums text-foreground">{threshold}%</strong></span>
                <input type="range" min="0" max="100" step="1" value={threshold} disabled={running} onChange={(e) => setThreshold(Number(e.target.value))} className="w-full accent-(--brand)" />
                <span className="flex justify-between text-[12px] font-normal"><span>More results</span><span>Closer shape</span></span>
              </label>
              {running
                ? <button type="button" className={`${primary} bg-short!`} disabled={stopping} onClick={() => { cancel.current = true; setStopping(true); }}><Square className="size-4" aria-hidden />{stopping ? "Stopping after this group…" : "Stop scan"}</button>
                : <button type="button" className={primary} disabled={points.length < 2} onClick={() => void scan()}><Search className="size-4" aria-hidden />Scan {TOTAL} stocks</button>}
            </div>
          </section>
        </div>

        <section aria-label="Matching charts" className="grid gap-3">
          <div className="grid gap-1">
            <Step n="3" title="Matching charts"><span className="rounded-full bg-muted px-2 py-0.5 text-[13px] font-bold tabular-nums">{matches.length}</span></Step>
            <p className="text-[13.5px] text-muted-foreground">{running ? "Matches appear as each group finishes." : status === "idle" ? "The closest matches to your pattern, best first." : `${scanInput.timeframe} · ${scanInput.windowLen} candles · ${scanInput.threshold}% minimum match · best first`}</p>
          </div>
          {(running || status !== "idle") && (
            <div className={`${card} grid gap-2 p-3`}>
              <div className="flex items-center justify-between gap-2 text-[13.5px] font-semibold">
                <span className="inline-flex items-center gap-1.5">{running ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}{running ? "Scanning" : status === "done" ? "Scan complete" : "Scan stopped"}</span>
                <strong className="tabular-nums">Scanned {scanned} / {TOTAL}</strong>
              </div>
              <div role="progressbar" aria-label="Scan progress" aria-valuenow={scanned} aria-valuemin={0} aria-valuemax={TOTAL} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand" style={{ width: `${(scanned / TOTAL) * 100}%` }} /></div>
              {(failed.length > 0 || skipped > 0) && <button type="button" onClick={() => setShowFailures(true)} className="inline-flex items-center gap-1 justify-self-start text-[13px] font-semibold text-muted-foreground underline">{failed.length} unavailable · {skipped} with too little history<ChevronRight className="size-3.5" aria-hidden /></button>}
            </div>
          )}
          {error && <p role="alert" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-short bg-card px-3 py-2 text-[13.5px] font-semibold text-short">{error}<button type="button" aria-label="Dismiss error" onClick={() => setError("")}><X className="size-4" aria-hidden /></button></p>}
          {!matches.length ? (
            <div className={`${card} grid justify-items-center gap-1 px-4 py-10 text-center`}>
              <h3 className="text-[16px] font-bold">{running ? "Looking for your pattern…" : allFailed ? "Price data is temporarily unavailable" : status !== "idle" ? "No close matches" : "Pick a shape and scan"}</h3>
              <p className="max-w-md text-[13.5px] text-muted-foreground">{running ? "Comparing closing-price shapes across the list." : allFailed ? "Yahoo Finance could not supply prices. Please try again later." : status !== "idle" ? "Nothing reached your minimum match. Try another pattern or lower the minimum." : "Choose a pattern, set the scan, and the matching charts show here."}</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {matches.map((m, i) => (
                <button key={m.ticker} type="button" onClick={() => void expand(m)} className={`${card} grid min-w-0 gap-2 p-3 text-left`}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                    <span className="flex min-w-0 items-baseline gap-2"><span className="text-[12px] font-bold text-muted-foreground">#{i + 1}</span><strong className="text-xl font-bold">{m.ticker}</strong><span className="truncate text-[13.5px] tabular-nums text-muted-foreground">{money(m.price)}</span></span>
                    <span className="text-xl font-bold tabular-nums text-brand">{m.score.toFixed(1)}<small className="ml-0.5 text-[12px] font-semibold text-muted-foreground">% match</small></span>
                  </div>
                  <LineChart values={m.closes} overlay={resample(scanInput.points, scanInput.windowLen)} />
                  <p className="flex flex-wrap gap-x-3 text-[12px] font-semibold text-muted-foreground"><span className="inline-flex items-center gap-1"><i className="h-0.5 w-4 bg-long" aria-hidden />Closing price</span><span className="inline-flex items-center gap-1"><i className="h-0 w-4 border-t-2 border-dashed border-brand" aria-hidden />Your pattern</span></p>
                  <p className="text-[13px] font-semibold">{m.stats.count} past {m.stats.count === 1 ? "time" : "times"} at 80%+ match · average move after</p>
                  <Returns values={m.stats.averages} label={(n) => `+${n} candles`} />
                </button>
              ))}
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
              <input autoFocus maxLength={60} required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My breakout setup" className="h-11 rounded-md border border-edge bg-card px-3 text-[16px] font-semibold text-foreground outline-hidden focus:border-brand" />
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
            <p><strong className="block">2 · Compare shapes</strong>Closing prices are scaled to the same height as your shape, then scored on point-by-point distance and on how they move together. Price level and size of the swings don't change the score.</p>
            <p><strong className="block">3 · Read the history</strong>Past results count separate 80%+ matches of the same stock. The moves shown are averages 5, 10 and 20 candles later — what happened before, not a forecast.</p>
            <p className="text-muted-foreground">4H candles join regular-session hourly prices into four-hour blocks. Prices are kept for 30 minutes; this is not a live quote feed.</p>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showFailures} onOpenChange={setShowFailures}>
        <DialogContent>
          <DialogTitle>Scan coverage</DialogTitle>
          <DialogDescription>{failed.length} unavailable; {skipped} have fewer than {scanInput.windowLen} candles. No ticker was swapped for another.</DialogDescription>
          <ul className="grid max-h-72 gap-1 overflow-y-auto text-[13.5px]">{failed.map((f) => <li key={f.ticker} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2"><strong>{f.ticker}</strong><span className="text-muted-foreground">{f.reason}</span></li>)}</ul>
        </DialogContent>
      </Dialog>

      <Dialog open={detailMatch != null} onOpenChange={(open) => { if (!open) { setDetailMatch(null); detailRequest.current++; } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogTitle>{detailMatch?.ticker} · Pattern history</DialogTitle>
          <DialogDescription>{scanInput.timeframe} closing prices · the current {scanInput.windowLen}-candle window is shaded</DialogDescription>
          {detailError ? (
            <div role="alert" className="grid justify-items-start gap-2 text-[13.5px]">{detailError}<button type="button" className={ghost} onClick={() => detailMatch && void expand(detailMatch)}>Try again</button></div>
          ) : !detail ? (
            <p className="inline-flex items-center gap-2 text-[13.5px] text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden />Loading price history…</p>
          ) : (
            <div className="grid gap-3">
              <LineChart values={detail.candles.map((c) => c.close)} tall shade={scanInput.windowLen / Math.max(1, detail.candles.length)} />
              <p className="flex justify-between text-[12px] font-semibold text-muted-foreground"><span>{dateOf(detail.candles[0]?.time)}</span><span>{dateOf(detail.candles.at(-1)?.time)}</span></p>
              <h3 className="text-[14.5px] font-bold">Closest past times this shape showed up</h3>
              {!detail.occurrences.length ? <p className="text-[13.5px] text-muted-foreground">No earlier stretch reached an 80% match.</p> : detail.occurrences.map((o) => (
                <div key={o.start} className="grid gap-2 rounded-md border border-edge p-2.5">
                  <p className="flex justify-between text-[13.5px] font-semibold"><strong>{dateOf(o.date)}</strong><span className="tabular-nums text-brand">{o.score.toFixed(1)}% match</span></p>
                  <LineChart values={o.candles.map((c) => c.close)} />
                  <Returns values={o.returns} label={(n) => `Next ${n} candles`} />
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
