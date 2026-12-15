// One crisp candle chart for the FoELYDPot page. The candles set the price scale, so they stay long;
// a level far from them is left off the drawing (the page lists its value under the chart).
// It starts locked on all its candles; unlocked, it zooms and pans inside them and the price scale
// on the right stretches the candles' height (`src/lib/chart-view.ts`, as on EllyD's chart).
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Lightbulb } from "lucide-react";
import { useCrispBox } from "@/components/PageChrome";
import { CHART_BGS, type ChartBgId } from "@/lib/chart-bg";
import { clampStretch, clampView, followView, isDefaultView, MIN_VIEW_BARS, panView, stretchRange, zoomView, type ChartView } from "@/lib/chart-view";
import { clock, et } from "@/lib/elly/engine";

export type ChartBarLike = { t: number; o: number; h: number; l: number; c: number };
export type ChartLine = { key: string; values: (number | null)[]; cls: string; width?: number; dash?: string };
export type ChartLevel = { p: number; label: string; cls: string; dash?: string };
/** A price zone drawn behind the candles from the candle that made it (`t`) to the newest candle; `edge` is its wick side, `tone` its colour (untouched high, untouched low, or closed over). */
export type ChartZone = { t: number; top: number; bottom: number; edge: "top" | "bottom"; tone: "res" | "sup" | "broken" };
export type ChartMark = { i: number; up: boolean; price: number; text: string };
export type ChartBox = { /** Last candle of a box that has ended: it is drawn over its own candles only, its walls carried on as thin lines. */ toI?: number | undefined; fromI: number; top: number; floor: number; cb: number; contacts: { i: number; kind: "H" | "L"; price: number }[]; space?: { a: number; b: number } | undefined };

const px = (n: number) => (n >= 1000 ? n.toFixed(1) : n.toFixed(2));
const TOOL = "h-7 min-w-7 rounded-full border border-border bg-muted px-2.5 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-40";

export function TrioChart({ title, name, viewKey, bars, lines = [], levels = [], marks = [], zones = [], zonesOn = false, onZones, bg = "", onBg, box, empty, height, outline = false }: {
  title: string; /** Short name for the zoom controls, e.g. "SPY Focused". */ name: string; /** A new ticker or candle size returns the chart to its locked whole view. */ viewKey: string;
  bars: ChartBarLike[]; lines?: ChartLine[]; levels?: ChartLevel[]; marks?: ChartMark[]; zones?: ChartZone[]; /** The zones switch: shown under the chart when `onZones` is given. */ zonesOn?: boolean; onZones?: (() => void) | undefined; /** The bulb: the chart background picked for the page's charts (inside the frame only); shown when `onBg` is given. */ bg?: ChartBgId; onBg?: ((id: ChartBgId) => void) | undefined; box?: ChartBox | undefined; empty: string; /** Chart height in pixels (the page sets it by how many charts share the line). */ height?: number; /** Candle borders and wicks in the outline colour (the Focused chart). */ outline?: boolean;
}) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(420, 200);
  const clip = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [zoomOn, setZoomOn] = useState(false);
  const [zoom, setZoom] = useState<{ vp: ChartView; def: ChartView } | null>(null);
  const [stretch, setStretch] = useState(1);
  const [bgOpen, setBgOpen] = useState(false);
  const tone = CHART_BGS.find((c) => c.id === bg && c.id);
  // A picked background brings the colours that read on it, whatever the page's look.
  const toneCls = tone ? (tone.dark ? "chart-tone-dark" : "chart-tone-light") : "";
  const surface = { "--chart-surface": tone ? tone.bg : "var(--chart-std)" } as CSSProperties;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; vp: ChartView; stretch: number | null } | null>(null);
  useEffect(() => { setZoom(null); setStretch(1); }, [viewKey]);
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  const last = bars[bars.length - 1], drawn = bars.length >= 2 && !!last;
  // Wheel zoom needs a non-passive listener (React's onWheel cannot stop the page scrolling).
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => onWheel.current(e);
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, [drawn]);

  const H = height ?? (W < 300 ? 420 : 520), padR = 64, padT = 16, axis = 20, padL = 4;
  if (!drawn || !last) {
    return <div ref={holder} className="min-w-0"><p style={{ height: H, ...surface }} className={`grid place-items-center rounded-md border border-chart-frame bg-chart-surface p-5 text-center text-[13.5px] text-muted-foreground ${toneCls}`}>{empty}</p></div>;
  }
  const def: ChartView = { startIndex: 0, endIndex: Math.max(bars.length + 1, 12) - 1 };
  const view = zoom ? followView(zoom.vp, zoom.def, def) : def;
  const zoomed = !isDefaultView(view, def), span = view.endIndex - view.startIndex;
  const first = Math.max(0, Math.floor(view.startIndex)), end = Math.min(bars.length - 1, Math.ceil(view.endIndex));
  const seen = zoomed && end >= first ? bars.slice(first, end + 1) : bars;
  const hod = Math.max(...seen.map((b) => b.h)), lod = Math.min(...seen.map((b) => b.l));
  const reach = (hod - lod) * 0.2 || hod * 0.001 || 1;
  const boxPrices = box ? [box.top, box.floor].filter((p) => p <= hod + reach * 2 && p >= lod - reach * 2) : [];
  const near = levels.filter((l) => l.p <= hod + reach && l.p >= lod - reach);
  const all = [hod, lod, ...boxPrices, ...near.map((l) => l.p)];
  const [lo, hi] = stretchRange(Math.min(...all), Math.max(...all), stretch);
  const plotH = H - padT - axis - 10;
  const y = (p: number) => padT + ((hi - p) / (hi - lo || 1)) * plotH;
  const plotW = W - padR - padL, step = plotW / (span + 1);
  const x = (i: number) => padL + (i - view.startIndex + 0.5) * step;
  // Bodies are an odd number of pixels wide so the 1px wick sits dead centre.
  const half = Math.max(0, Math.round((Math.min(26, step * 0.72) - 1) / 2));
  const path = (values: (number | null)[]) => {
    let d = "", pen = false;
    values.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `; pen = true; });
    return d;
  };
  const labels = near.map((l) => ({ text: `${l.label} ${px(l.p)}`, at: y(l.p), cls: l.cls })).filter((l) => l.at > 4 && l.at < H - axis).sort((p, q) => p.at - q.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 12) labels[i]!.at = labels[i - 1]!.at + 12;
  const tagY = Math.max(10, Math.min(H - axis - 10, y(last.c)));
  // Time marks: the clock along a day, the date where a new day begins.
  const every = Math.max(1, Math.ceil(62 / step)), ticks: { i: number; text: string }[] = [];
  let seenDay = "";
  for (let i = first; i <= end; i += every) {
    const day = et(bars[i]!.t).day;
    ticks.push({ i, text: seenDay && day !== seenDay ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : clock(bars[i]!.t) });
    seenDay = day;
  }
  // Zones never set the price scale: one beyond the candles is clipped at the chart edge or left out.
  const zoneEnd = Math.round(Math.min(W - padR, padL + (bars.length - view.startIndex) * step));
  const zoneBoxes = (zonesOn ? zones : []).flatMap((z) => {
    const top = y(z.top), bottom = y(z.bottom);
    if (bottom < 0 || top > H - axis) return [];
    let i = 0;
    while (i + 1 < bars.length && bars[i + 1]!.t <= z.t) i++;
    const from = Math.round(Math.max(0, padL + (i - view.startIndex) * step));
    return from < zoneEnd ? [{ key: `${z.t}${z.edge}`, from, top, h: Math.max(1, bottom - top), tone: z.tone, line: Math.round(z.edge === "top" ? top : bottom), fill: z.tone === "res" ? "fill-zone-res" : z.tone === "sup" ? "fill-zone-sup" : "fill-zone" }] : [];
  });
  const boxX = box ? Math.max(0, Math.round(padL + (box.fromI - view.startIndex) * step)) : 0;
  const boxEnd = box?.toI != null ? Math.max(boxX + 1, Math.min(W - padR, Math.round(padL + (box.toI - view.startIndex + 1) * step))) : W - padR;
  const move = (next: ChartView) => { const vp = clampView(next, def); setZoom(isDefaultView(vp, def) ? null : { vp, def }); };
  onWheel.current = (e) => {
    if (!zoomOn || !svgRef.current) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1, at = e.clientX - svgRef.current.getBoundingClientRect().left;
    if (at >= W - padR) { setStretch((f) => clampStretch(f * Math.exp(-e.deltaY * unit * 0.0015))); return; }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { move(panView(view, def, (e.deltaX * unit) / step)); return; }
    move(zoomView(view, def, Math.exp(-e.deltaY * unit * 0.0015), view.startIndex + (at - padL) / step - 0.5));
  };
  return (
    <div ref={holder} className="grid min-w-0 gap-1.5">
      <svg ref={svgRef} width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ ...snap, ...surface, touchAction: zoomOn ? "pan-y" : undefined }} role="img" aria-label={title}
        onPointerDown={(e) => { if (!zoomOn || e.button > 0) return; const onScale = e.clientX - e.currentTarget.getBoundingClientRect().left >= W - padR; drag.current = { x: e.clientX, y: e.clientY, vp: view, stretch: onScale ? stretch : null }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => { const d = drag.current; if (!zoomOn || !d) return; if (d.stretch != null) setStretch(clampStretch(d.stretch * Math.exp((d.y - e.clientY) * 0.006))); else move(panView(d.vp, def, -(e.clientX - d.x) / step)); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        className={`block select-none rounded-md bg-chart-surface ${toneCls} ${zoomOn ? "cursor-grab active:cursor-grabbing" : ""}`}>
        <defs><clipPath id={clip}><rect x={0} y={0} width={W - padR} height={H - axis} /></clipPath></defs>
        <g clipPath={`url(#${clip})`}>
          {zoneBoxes.map((z) => (
            <g key={z.key} data-zone={z.key} shapeRendering="crispEdges">
              <rect x={z.from} y={z.top} width={zoneEnd - z.from} height={z.h} className={z.fill} data-tone={z.tone} />
              <rect x={z.from} y={z.line} width={zoneEnd - z.from} height={1} className="fill-zone-edge" />
            </g>
          ))}
          {box && <>
            {box.space && <rect x={0} width={W - padR} y={Math.round(Math.min(y(box.space.a), y(box.space.b)))} height={Math.max(1, Math.round(Math.abs(y(box.space.a) - y(box.space.b))))} className="fill-brand/10" />}
            <rect x={boxX + 0.5} y={Math.round(y(box.top)) + 0.5} width={Math.max(1, boxEnd - boxX - 1)} height={Math.max(1, Math.round(y(box.floor) - y(box.top)))} strokeWidth={1} className="fill-foreground/5 stroke-foreground/60" />
            {boxEnd < W - padR && [box.top, box.floor].map((p) => <line key={p} data-wall x1={boxEnd} x2={W - padR} y1={Math.round(y(p)) + 0.5} y2={Math.round(y(p)) + 0.5} strokeWidth={1} strokeDasharray="2 4" shapeRendering="crispEdges" className="stroke-foreground/50" />)}
            <line x1={boxX} x2={boxEnd} y1={Math.round(y(box.cb)) + 0.5} y2={Math.round(y(box.cb)) + 0.5} strokeWidth={1} strokeDasharray="5 4" shapeRendering="crispEdges" className="stroke-foreground" />
          </>}
          {near.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={Math.round(y(l.p))} y2={Math.round(y(l.p))} strokeWidth={2} strokeDasharray={l.dash ?? ""} shapeRendering="crispEdges" className={l.cls} />)}
          {bars.map((b, i) => (i < first - 1 || i > end + 1 ? null : (
            <g key={b.t} shapeRendering="crispEdges" className={b.c >= b.o ? "fill-long" : "fill-short"}>
              <rect x={Math.round(x(i))} y={Math.round(y(b.h))} width={1} height={Math.max(1, Math.round(y(b.l)) - Math.round(y(b.h)))} className={outline ? "fill-candle-edge" : undefined} />
              {(() => {
                // Outlined: an edge-coloured body with the candle's colour inset by a pixel; a body too small for a border keeps its colour.
                const bx = Math.round(x(i)) - half, by = Math.round(y(Math.max(b.o, b.c))), bw = half * 2 + 1, bh = Math.max(1, Math.round(Math.abs(y(b.o) - y(b.c))));
                const edged = outline && bw >= 3 && bh >= 3;
                return <><rect x={bx} y={by} width={bw} height={bh} className={edged ? "fill-candle-edge" : undefined} data-edge={edged || undefined} />{edged && <rect x={bx + 1} y={by + 1} width={bw - 2} height={bh - 2} />}</>;
              })()}
            </g>
          )))}
          <g fill="none" strokeLinejoin="round" strokeLinecap="round">
            {lines.map((l) => <path key={l.key} d={path(l.values)} strokeWidth={l.width ?? 1.5} strokeDasharray={l.dash ?? ""} className={l.cls} />)}
          </g>
          {box?.contacts.filter((c) => c.i >= 0).map((c, n) => <circle key={`${c.kind}${n}`} cx={x(c.i)} cy={y(c.price)} r={3} strokeWidth={1} className="fill-brand stroke-background" />)}
          {marks.map((m) => {
            const b = bars[m.i];
            if (!b) return null;
            const s = m.up ? 1 : -1, cx = x(m.i), tip = m.up ? Math.min(H - axis - 26, y(b.l) + 5) : Math.max(26, y(b.h) - 5);
            return (
              <g key={`${m.i}${m.text}`} data-entry={m.up ? "LONG" : "SHORT"} className={m.up ? "fill-long stroke-long" : "fill-short stroke-short"}>
                <circle cx={cx} cy={y(m.price)} r={4} strokeWidth={2} className="fill-chart-surface" />
                <path d={`M${cx},${tip} l-5,${s * 9} h10 z`} stroke="none" />
                <text x={cx} y={tip + s * 12 + (m.up ? 9 : 0)} textAnchor={cx < 60 ? "start" : cx > W - padR - 60 ? "end" : "middle"} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" className="stroke-chart-surface text-[10.5px] font-bold tabular-nums">{m.text}</text>
              </g>
            );
          })}
        </g>
        {ticks.map((t, n) => <text key={t.i} x={n ? x(t.i) : Math.max(3, x(t.i) - 14)} y={H - 6} textAnchor={n ? "middle" : "start"} className="fill-muted-foreground text-[10px] font-semibold tabular-nums">{t.text}</text>)}
        {labels.map((l) => <text key={l.text} x={W - padR + 4} y={l.at + 3} className={`text-[10px] font-semibold tabular-nums ${l.cls.replace(/stroke-\S+\s*/g, "")}`}>{l.text}</text>)}
        <rect x={W - padR + 2} y={tagY - 9} width={padR - 4} height={18} rx={9} className="fill-foreground" />
        <text x={W - padR / 2} y={tagY + 4} textAnchor="middle" className="fill-background text-[11px] font-bold tabular-nums">{px(last.c)}</text>
        {/* The frame: one black pixel all round, on top of everything, no shadow. */}
        <rect data-frame x={0.5} y={0.5} width={W - 1} height={H - 1} rx={4} fill="none" strokeWidth={1} pointerEvents="none" className="stroke-chart-frame" />
        {zoomOn && <rect data-testid="price-scale" x={W - padR} y={0} width={padR} height={H} fill="transparent" style={{ touchAction: "none" }} className="cursor-ns-resize" onDoubleClick={() => setStretch(1)}><title>Drag up or down to change the candles' height · double-click to reset</title></rect>}
      </svg>
      <div role="group" aria-label={`${name} chart zoom and pan`} className="flex flex-wrap items-center gap-1">
        <button type="button" aria-pressed={zoomOn} title={zoomOn ? "Lock the chart where it is" : "Unlock to zoom, pan and change the candles' height"} onClick={() => setZoomOn((on) => !on)} className={`${TOOL} ${zoomOn ? "border-brand bg-brand text-on-brand hover:text-on-brand" : ""}`}>{zoomOn ? "Zoom on" : "Zoom locked"}</button>
        {onZones && <button type="button" aria-pressed={zonesOn} aria-label={`${zonesOn ? "Hide" : "Show"} the zones on the ${name} chart`} title={zonesOn ? "Hide the zones on this chart" : "Show the zones on this chart"} onClick={onZones} className={`${TOOL} grid place-items-center ${zonesOn ? "border-brand! bg-brand! text-on-brand!" : ""}`}>
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3" y="5" width="18" height="5" rx="1" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" /><rect x="3" y="14" width="18" height="5" rx="1" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" /></svg>
        </button>}
        {onBg && <button type="button" aria-pressed={!!tone} aria-expanded={bgOpen} aria-label="Chart background colour" title="Chart background colour" onClick={() => setBgOpen((on) => !on)} className={`${TOOL} grid place-items-center ${tone ? "border-brand! bg-brand! text-on-brand!" : ""}`}><Lightbulb className="size-[15px]" aria-hidden /></button>}
        {onBg && bgOpen && <span role="group" aria-label="Chart background colour" className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-1">
          {CHART_BGS.map((c) => <button key={c.id} type="button" aria-pressed={bg === c.id} aria-label={`${c.name} chart background`} title={c.name} onClick={() => { onBg(c.id); setBgOpen(false); }} style={c.bg ? { background: c.bg } : undefined} className={`size-5 rounded-full border border-chart-frame ${c.bg ? "" : "bg-(--chart-std)"} ${bg === c.id ? "outline-2 outline-offset-1 outline-brand" : ""}`} />)}
        </span>}
        {zoomOn && <>
          <button type="button" className={TOOL} aria-label="Move chart earlier" title="Earlier" disabled={!zoomed || view.startIndex <= def.startIndex + 1e-6} onClick={() => move(panView(view, def, -Math.max(1, span * 0.25)))}>‹</button>
          <button type="button" className={TOOL} aria-label="Zoom chart out" title="Zoom out" disabled={!zoomed} onClick={() => move(zoomView(view, def, 1 / 1.5))}>−</button>
          <button type="button" className={TOOL} aria-label="Zoom chart in" title="Zoom in" disabled={span <= Math.min(def.endIndex, MIN_VIEW_BARS - 1) + 1e-6} onClick={() => move(zoomView(view, def, 1.5))}>+</button>
          <button type="button" className={TOOL} aria-label="Move chart later" title="Later" disabled={!zoomed || view.endIndex >= def.endIndex - 1e-6} onClick={() => move(panView(view, def, Math.max(1, span * 0.25)))}>›</button>
          <button type="button" className={TOOL} aria-label="Candles shorter" title="Shorter candles" disabled={stretch <= 0.25 + 1e-6} onClick={() => setStretch((f) => clampStretch(f / 1.25))}>↧</button>
          <button type="button" className={TOOL} aria-label="Candles taller" title="Taller candles" disabled={stretch >= 8 - 1e-6} onClick={() => setStretch((f) => clampStretch(f * 1.25))}>↥</button>
        </>}
        {/* Locking keeps the view where it was placed: Reset stays in reach on a zoomed chart. */}
        {(zoomed || stretch !== 1) && <button type="button" className={TOOL} aria-label="Reset chart" title="Back to the whole chart" onClick={() => { setZoom(null); setStretch(1); }}>Reset</button>}
      </div>
    </div>
  );
}
