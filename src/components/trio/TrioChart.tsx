// One crisp candle chart for the FoELYDPot page. The candles set the price scale, so they stay long;
// a level far from them is left off the drawing (the page lists its value under the chart).
// It starts locked on all its candles; unlocked, it zooms and pans inside them and the price scale
// on the right stretches the candles' height (`src/lib/chart-view.ts`, as on EllyD's chart).
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { usePinch } from "@/hooks/use-pinch";
import { FlipVertical2, Minus, MousePointer2, Square, Trash2 } from "lucide-react";
import { DRAW_COLORS, slotAtTime, timeAtSlot, type CrossStore, type Drawing, type DrawTool } from "@/lib/chart-cross";
import { INVERT_LINES, invertEdge } from "@/lib/chart-invert";
import { useCrispBox } from "@/components/PageChrome";
import { ChartBackgroundPicker } from "@/components/ChartBackgroundPicker";
import { chartBackground, DEFAULT_CHART_BG, type ChartBgId } from "@/lib/chart-bg";
import { clampStretch, clampView, followView, isDefaultView, MIN_VIEW_BARS, panView, remapView, stretchRange, zoomView, type ChartView, maxViewSpan } from "@/lib/chart-view";
import { clock, et } from "@/lib/elly/engine";
import { computePriceTicks } from "@/lib/chart-math";

export type ChartBarLike = { t: number; o: number; h: number; l: number; c: number };
export type ChartLine = { key: string; values: (number | null)[]; cls: string; width?: number; dash?: string };
export type ChartLevel = { p: number; label: string; cls: string; dash?: string };
/** A price zone drawn behind the candles from the candle that made it (`t`) to the newest candle; `edge` is its wick side, `tone` its colour (untouched high, untouched low, or closed over). */
export type ChartZone = { t: number; top: number; bottom: number; edge: "top" | "bottom"; tone: "res" | "sup" | "broken" };
export type ChartMark = { i: number; up: boolean; price: number; text: string };
export type ChartBox = { /** Last candle of a box that has ended: it is drawn over its own candles only, its walls carried on as thin lines. */ toI?: number | undefined; fromI: number; top: number; floor: number; cb: number; contacts: { i: number; kind: "H" | "L"; price: number }[]; space?: { a: number; b: number } | undefined };

const px = (n: number) => (n >= 1000 ? n.toFixed(1) : n.toFixed(2));
/** The narrowest candle slot a chart opens with: at this width a body is 5px with a 1px edge, as the 10 min candles are at three charts a line. */
export const MIN_SLOT_PX = 6;
const TOOL = "h-7 min-w-7 rounded-full border border-border bg-muted px-2.5 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-40";
/** Icon tools are round and narrow, so the whole row fits one line under a chart. */
const ICON = `${TOOL} w-7 px-0!`;

export function TrioChart({ title, name, viewKey, timeframe, bars, lines = [], levels = [], marks = [], zones = [], zonesOn = false, onZones, bg = DEFAULT_CHART_BG, onBg, box, empty, height, outline: outlineProp = false, cross, invert, draw, room = false, priceNumbers = false }: {
  /** Numeric price ticks, enabled by the Combined page. */ priceNumbers?: boolean;
  /** Zoomed out a little: room right of the candles and above and below them. */ room?: boolean | "full"; title: string; /** Short name for the zoom controls, e.g. "SPY Focused". */ name: string; /** A new ticker returns the chart to its locked whole view. */ viewKey: string; /** Candle size: changing it keeps the same relative zoom and position. */ timeframe: number;
  bars: ChartBarLike[]; lines?: ChartLine[]; levels?: ChartLevel[]; marks?: ChartMark[]; zones?: ChartZone[]; /** The zones switch: shown under the chart when `onZones` is given. */ zonesOn?: boolean; onZones?: (() => void) | undefined; /** The bulb: the chart background picked for the page's charts (inside the frame only); shown when `onBg` is given. */ bg?: ChartBgId; onBg?: ((id: ChartBgId) => void) | undefined; box?: ChartBox | undefined; empty: string; /** Chart height in pixels (the page sets it by how many charts share the line). */ height?: number; /** Candle borders and wicks in the outline colour (the Focused chart). */ outline?: boolean;
  /** Drawing tools, offered while the shared pointer is on: a ray or a rectangle drawn on one chart shows on the ticker's other charts at the same time and price. */ draw?: { tool: DrawTool | null; onTool: (tool: DrawTool | null) => void; color: string; onColor: (color: string) => void; items: Drawing[]; onAdd: (d: Drawing) => void; /** The drawing picked by a click: the bin and the colour row act on it alone. */ picked: string | null; onPick: (id: string | null) => void; onRemove: (id: string) => void } | undefined;
  /** The invert switch (beside the mouse icon): the chart is drawn upside down, so highs are at the bottom, with the candle colours swapped. The page picks the black background. */ invert?: { on: boolean; onToggle: () => void } | undefined;
  /** The shared pointer (the mouse icon by the bulb): while on, the mouse's time and price on one chart are marked on the ticker's other charts. */ cross?: { on: boolean; onToggle: () => void; store: CrossStore; id: string } | undefined;
}) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(420, 200);
  const clip = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [zoomOn, setZoomOn] = useState(false);
  const [zoom, setZoom] = useState<{ vp: ChartView; def: ChartView; timeframe: number } | null>(null);
  const [stretch, setStretch] = useState(1);
  // A picked background brings the colours that read on it, whatever the page's look.
  const { toneCls, surface } = chartBackground(bg);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; vp: ChartView; stretch: number | null } | null>(null);
  // A rectangle being dragged out, and the colour row of the drawing tools.
  const [draft, setDraft] = useState<{ t1: number; p1: number; t2: number; p2: number } | null>(null);
  const [colorsOpen, setColorsOpen] = useState(false);
  // Phones: two fingers zoom the unlocked chart about the point between them.
  const pinch = usePinch<{ vp: ChartView; anchor: number }>();
  useEffect(() => { if (!zoomOn) pinch.clear(); }, [zoomOn, pinch]);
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

  const H = height ?? (W < 300 ? 420 : 520), padR = priceNumbers ? 48 : 40, padT = 16, axis = 20, padL = 4;
  if (!drawn || !last) {
    return <div ref={holder} className="min-w-0"><p style={{ height: H, ...surface }} className={`grid place-items-center rounded-md border border-chart-frame bg-chart-surface p-5 text-center text-[13.5px] text-muted-foreground ${toneCls}`}>{empty}</p></div>;
  }
  // Zoomed out a little (`room`, the user's request for the Focused and EllyD charts): empty room right of the candles and above and below them.
  const def: ChartView = { startIndex: 0, endIndex: Math.max(room === true ? Math.ceil(bars.length * 1.30) + 1 : bars.length + 1, 12) - 1 };
  // Every candle size opens with candles as wide as the 10, 15 and 30 min ones (the user's rule): a dense size
  // (5 min) opens on its newest candles instead of squeezing the whole day into sticks; the earlier candles are
  // a pan or zoom-out away once the chart is unlocked. `def` stays the whole range the view may move in.
  const slots = Math.floor((W - padR - padL) / MIN_SLOT_PX), fullSpan = def.endIndex - def.startIndex;
  const home: ChartView = room && slots >= 12 && fullSpan + 1 > slots ? { startIndex: def.endIndex - (slots - 1), endIndex: def.endIndex } : def;
  const view = zoom ? (zoom.timeframe === timeframe ? followView(zoom.vp, zoom.def, def) : remapView(zoom.vp, zoom.def, def)) : home;
  const zoomed = !isDefaultView(view, home), span = view.endIndex - view.startIndex;
  const first = Math.max(0, Math.floor(view.startIndex)), end = Math.min(bars.length - 1, Math.ceil(view.endIndex));
  const seen = (zoomed || home !== def) && end >= first ? bars.slice(first, end + 1) : bars;
  const hod = Math.max(...seen.map((b) => b.h)), lod = Math.min(...seen.map((b) => b.l));
  const reach = (hod - lod) * 0.2 || hod * 0.001 || 1;
  const boxPrices = box ? [box.top, box.floor].filter((p) => p <= hod + reach * 2 && p >= lod - reach * 2) : [];
  const near = levels.filter((l) => l.p <= hod + reach && l.p >= lod - reach);
  const all = [hod, lod, ...boxPrices, ...near.map((l) => l.p)];
  const allLo = Math.min(...all), allHi = Math.max(...all), air = room ? (allHi - allLo) * (room === "full" ? 0.10 : 0.20) : 0;
  const [lo, hi] = stretchRange(allLo - air, allHi + air, stretch);
  const plotH = H - padT - axis - 10;
  const flip = !!invert?.on;
  // Upside down every candle is outlined, in a lighter shade of its own colour (`invertEdge`).
  const outline = outlineProp || flip;
  // Inverted, the scale runs the other way: every line, zone, box and tag follows from this one mapping.
  const y = (p: number) => padT + ((flip ? p - lo : hi - p) / (hi - lo || 1)) * plotH;
  // Upside down on black the candles take solid, saturated colours: the page's soft tones read as blurred there.
  const upCls = flip ? "fill-[#f6465d]" : "fill-long", downCls = flip ? "fill-[#0ecb81]" : "fill-short";
  const plotW = W - padR - padL, step = plotW / (span + 1);
  const x = (i: number) => padL + (i - view.startIndex + 0.5) * step;
  // Bodies are an odd number of pixels wide so the 1px wick sits dead centre.
  // Full-session 10m candles need a visible coloured interior like 15m candles;
  // keep the same 1px edge and only widen the minimum when their slots have room.
  const minHalf = outline ? (room === "full" && step >= 6 ? 2 : 1) : 0;
  const half = Math.max(minHalf, Math.round((Math.min(room === "full" ? 18 : 26, step * (room === "full" ? 0.56 : 0.72)) - 1) / 2));
  // Dense 5m candles must not turn into black sticks: keep a coloured centre and a crisp half-pixel edge.
  const candleEdge = outline && half < 2 ? 0.5 : 1;
  const path = (values: (number | null)[]) => {
    let d = "", pen = false;
    values.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `; pen = true; });
    return d;
  };
  const labels = near.map((l) => ({ label: l.label, at: y(l.p), cls: l.cls })).filter((l) => l.at > 4 && l.at < H - axis).sort((p, q) => p.at - q.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 17) labels[i]!.at = labels[i - 1]!.at + 17;
  const tagY = Math.max(10, Math.min(H - axis - 10, y(last.c)));
  const priceTicks = priceNumbers ? computePriceTicks({ min: lo, max: hi, span: hi - lo }, Math.floor(plotH / 65))
    .filter((p) => Math.abs(y(p) - tagY) > 20 && labels.every((l) => Math.abs(y(p) - l.at) > 18)) : [];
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
    const top = Math.min(y(z.top), y(z.bottom)), bottom = Math.max(y(z.top), y(z.bottom));
    if (bottom < 0 || top > H - axis) return [];
    let i = 0;
    while (i + 1 < bars.length && bars[i + 1]!.t <= z.t) i++;
    const from = Math.round(Math.max(0, padL + (i - view.startIndex) * step));
    return from < zoneEnd ? [{ key: `${z.t}${z.edge}`, from, top, h: Math.max(1, bottom - top), tone: z.tone, line: Math.round((z.edge === "top") !== flip ? top : bottom), fill: z.tone === "res" ? "fill-zone-res" : z.tone === "sup" ? "fill-zone-sup" : "fill-zone" }] : [];
  });
  const boxX = box ? Math.max(0, Math.round(padL + (box.fromI - view.startIndex) * step)) : 0;
  const boxEnd = box?.toI != null ? Math.max(boxX + 1, Math.min(W - padR, Math.round(padL + (box.toI - view.startIndex + 1) * step))) : W - padR;
  const move = (next: ChartView) => { const vp = clampView(next, def); setZoom(isDefaultView(vp, home) ? null : { vp, def, timeframe }); };
  onWheel.current = (e) => {
    if (!zoomOn || !svgRef.current) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1, at = e.clientX - svgRef.current.getBoundingClientRect().left;
    if (at >= W - padR) { setStretch((f) => clampStretch(f * Math.exp(-e.deltaY * unit * 0.0015))); return; }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { move(panView(view, def, (e.deltaX * unit) / step)); return; }
    move(zoomView(view, def, Math.exp(-e.deltaY * unit * 0.0015), view.startIndex + (at - padL) / step - 0.5));
  };
  const drawing = cross?.on && draw ? draw : undefined, tooling = drawing?.tool ?? null;
  // The time and price under the mouse; past the newest candle the time is that candle's.
  const spot = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect(), mx = Math.max(0, Math.min(W - padR, e.clientX - r.left)), my = Math.max(0, Math.min(H - axis, e.clientY - r.top));
    const frac = (my - padT) / plotH;
    return { t: timeAtSlot(bars, view.startIndex + (mx - padL) / step - 0.5, timeframe * 60) ?? last.t, p: flip ? lo + frac * (hi - lo) : hi - frac * (hi - lo) };
  };
  // Where a drawing's time falls on this chart: before its first candle is the left edge, after its newest the right.
  const xAt = (t: number) => { const slot = slotAtTime(bars, t, timeframe * 60); return slot == null ? (t < bars[0]!.t ? 0 : W - padR) : Math.max(0, Math.min(W - padR, padL + (slot - view.startIndex + 0.5) * step)); };
  const newId = () => `${Date.now().toString(36)}${Math.round(Math.random() * 1e6).toString(36)}`;
  return (
    <div ref={holder} className="grid min-w-0 gap-1.5">
      <svg ref={svgRef} data-inverted={flip || undefined} width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ ...snap, ...surface, ...(flip ? INVERT_LINES : null), touchAction: zoomOn ? "pan-y" : undefined }} role="img" aria-label={title}
        onPointerDown={(e) => {
          if (drawing && tooling && e.button <= 0) {
            const at = spot(e);
            if (tooling === "ray") { drawing.onAdd({ id: newId(), kind: "ray", color: drawing.color, t: at.t, p: at.p }); drawing.onTool(null); }
            else { setDraft({ t1: at.t, p1: at.p, t2: at.t, p2: at.p }); e.currentTarget.setPointerCapture?.(e.pointerId); }
            return;
          }
          if (drawing?.picked && !(e.target as Element).closest("[data-drawing]")) drawing.onPick(null);
          if (!zoomOn || e.button > 0) return; e.currentTarget.setPointerCapture?.(e.pointerId);
          const left = e.currentTarget.getBoundingClientRect().left;
          if (pinch.down(e, (midX) => ({ vp: view, anchor: view.startIndex + (midX - left - padL) / step - 0.5 }))) { drag.current = null; return; }
          const onScale = e.clientX - e.currentTarget.getBoundingClientRect().left >= W - padR; drag.current = { x: e.clientX, y: e.clientY, vp: view, stretch: onScale ? stretch : null }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerLeave={() => { if (cross?.on) cross.store.set(null); }}
        onPointerMove={(e) => { const d = drag.current;
          if (draft) { const at = spot(e); setDraft({ ...draft, t2: at.t, p2: at.p }); }
          if (cross?.on && !d) {
            const r = e.currentTarget.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
            cross.store.set(mx >= 0 && mx <= W - padR && my >= 0 && my <= H - axis ? { t: timeAtSlot(bars, view.startIndex + (mx - padL) / step - 0.5, timeframe * 60), p: flip ? lo + ((my - padT) / plotH) * (hi - lo) : hi - ((my - padT) / plotH) * (hi - lo), from: cross.id } : null);
          }
          const two = pinch.move(e);
          if (two) { if (zoomOn) move(zoomView(two.start.vp, def, two.factor, two.start.anchor)); return; }
          if (!zoomOn || !d) return; if (d.stretch != null) setStretch(clampStretch(d.stretch * Math.exp((d.y - e.clientY) * 0.006))); else move(panView(d.vp, def, -(e.clientX - d.x) / step)); }}
        onPointerUp={(e) => {
          pinch.up(e); drag.current = null;
          if (draft && drawing) {
            // A rectangle needs some size: a plain click draws nothing.
            if (Math.abs(xAt(draft.t2) - xAt(draft.t1)) > 3 && Math.abs(y(draft.p2) - y(draft.p1)) > 3) drawing.onAdd({ id: newId(), kind: "rect", color: drawing.color, t1: Math.min(draft.t1, draft.t2), t2: Math.max(draft.t1, draft.t2), p1: Math.max(draft.p1, draft.p2), p2: Math.min(draft.p1, draft.p2) });
            drawing.onTool(null);
          }
          setDraft(null);
        }} onPointerCancel={(e) => { pinch.up(e); drag.current = null; setDraft(null); }}
        className={`block select-none rounded-md bg-chart-surface ${toneCls} ${tooling ? "cursor-crosshair" : zoomOn ? "cursor-grab active:cursor-grabbing" : ""}`}>
        <defs><clipPath id={clip}><rect x={0} y={0} width={W - padR} height={H - axis} /></clipPath></defs>
        <g clipPath={`url(#${clip})`}>
          {zoneBoxes.map((z) => (
            <g key={z.key} data-zone={z.key} shapeRendering="crispEdges">
              <rect x={z.from} y={z.top} width={zoneEnd - z.from} height={z.h} className={z.fill} data-tone={z.tone} />
              {/* A broken zone carries a 1px outline all round; an untouched one keeps its blue wick edge. */}
              {z.fill === "fill-zone"
                ? <rect data-zone-outline x={z.from + 0.5} y={z.top + 0.5} width={Math.max(0, zoneEnd - z.from - 1)} height={Math.max(0, z.h - 1)} fill="none" strokeWidth={1} className="stroke-zone-line" />
                : <rect x={z.from} y={z.line} width={zoneEnd - z.from} height={1} className="fill-zone-edge" />}
            </g>
          ))}
          {box && <>
            {box.space && <rect x={0} width={W - padR} y={Math.round(Math.min(y(box.space.a), y(box.space.b)))} height={Math.max(1, Math.round(Math.abs(y(box.space.a) - y(box.space.b))))} className="fill-brand/10" />}
            <rect x={boxX + 0.5} y={Math.round(Math.min(y(box.top), y(box.floor))) + 0.5} width={Math.max(1, boxEnd - boxX - 1)} height={Math.max(1, Math.round(Math.abs(y(box.floor) - y(box.top))))} strokeWidth={1} fill="#facc15" fillOpacity={0.4} data-box className="stroke-foreground/60" />
            {boxEnd < W - padR && [box.top, box.floor].map((p) => <line key={p} data-wall x1={boxEnd} x2={W - padR} y1={Math.round(y(p)) + 0.5} y2={Math.round(y(p)) + 0.5} strokeWidth={1} strokeDasharray="2 4" shapeRendering="crispEdges" className="stroke-foreground/50" />)}
            <line x1={boxX} x2={boxEnd} y1={Math.round(y(box.cb)) + 0.5} y2={Math.round(y(box.cb)) + 0.5} strokeWidth={1} strokeDasharray="5 4" shapeRendering="crispEdges" className="stroke-foreground" />
          </>}
          {near.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={Math.round(y(l.p))} y2={Math.round(y(l.p))} strokeWidth={2} strokeDasharray={l.dash ?? ""} shapeRendering="crispEdges" className={l.cls} />)}
          {bars.map((b, i) => (i < first - 1 || i > end + 1 ? null : (
            <g key={b.t} shapeRendering="crispEdges" className={b.c >= b.o ? upCls : downCls} style={flip ? invertEdge(b.c >= b.o) : undefined}>
              <rect x={Math.round(x(i))} y={Math.round(Math.min(y(b.h), y(b.l)))} width={candleEdge} height={Math.max(1, Math.abs(Math.round(y(b.l)) - Math.round(y(b.h))))} className={outline ? "fill-candle-edge" : undefined} />
              {(() => {
                // Outlined: every body has a one-pixel edge, even a doji; the candle's colour stays inside it.
                const bx = Math.round(x(i)) - half, by = Math.round(Math.min(y(b.o), y(b.c))), bw = half * 2 + 1, bh = Math.max(outline ? 3 : 1, Math.round(Math.abs(y(b.o) - y(b.c))));
                const edged = outline;
                return <><rect x={bx} y={by} width={bw} height={bh} className={edged ? "fill-candle-edge" : undefined} data-edge={edged || undefined} />{edged && <rect x={bx + candleEdge} y={by + candleEdge} width={bw - candleEdge * 2} height={bh - candleEdge * 2} />}</>;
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
            // A calls entry sits under its candle pointing up, a puts entry over it pointing down; upside down the alert reads exactly the same.
            const under = m.up, s = under ? 1 : -1, cx = x(m.i), tip = under ? Math.min(H - axis - 26, Math.max(y(b.l), y(b.h)) + 5) : Math.max(26, Math.min(y(b.l), y(b.h)) - 5);
            return (
              <g key={`${m.i}${m.text}`} data-entry={m.up ? "LONG" : "SHORT"} className={under ? "fill-long stroke-long" : "fill-short stroke-short"}>
                <circle cx={cx} cy={y(m.price)} r={4} strokeWidth={2} className="fill-chart-surface" />
                <path d={`M${cx},${tip} l-5,${s * 9} h10 z`} stroke="none" />
                <text x={cx} y={tip + s * 12 + (under ? 9 : 0)} textAnchor={cx < 60 ? "start" : cx > W - padR - 60 ? "end" : "middle"} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" className="stroke-chart-surface text-[10.5px] font-bold tabular-nums">{m.text}</text>
              </g>
            );
          })}
        </g>
        {ticks.map((t, n) => <text key={t.i} x={n ? x(t.i) : Math.max(3, x(t.i) - 14)} y={H - 6} textAnchor={n ? "middle" : "start"} className="fill-muted-foreground text-[10px] font-semibold tabular-nums">{t.text}</text>)}
        {priceTicks.map((p) => <text key={p} data-price-tick x={W - 4} y={y(p) + 3} textAnchor="end" className="fill-muted-foreground text-[9px] font-medium tabular-nums">{p.toFixed(2)}</text>)}
        {labels.map((l) => <g key={l.label}><rect x={W - padR + 1} y={l.at - 8} width={padR - 2} height={16} rx={2} className={l.cls.replace(/stroke-\S+\s*/g, "")} /><text x={W - padR / 2} y={l.at + 3} textAnchor="middle" className="fill-white text-[9.5px] font-bold tabular-nums">{l.label}</text></g>)}
        <rect data-price-pill x={W - padR - 5} y={tagY - 9} width={padR + 3} height={18} rx={9} className="fill-foreground" />
        <text x={W - padR / 2 - 3.5} y={tagY + 4} textAnchor="middle" className="fill-background text-[10px] font-bold tabular-nums">{px(last.c)}</text>
        {drawing && <g data-drawings clipPath={`url(#${clip})`}>
          {[...drawing.items, ...(draft ? [{ id: "draft", kind: "rect" as const, color: drawing.color, ...draft }] : [])].map((d) => {
            const live = d.id !== "draft" && !tooling, on = drawing.picked === d.id, tip = "Click to pick it, then the bin removes it · double-click removes it at once";
            const act = live ? { "data-drawing": d.id, onClick: () => drawing.onPick(on ? null : d.id), onDoubleClick: () => drawing.onRemove(d.id), style: { cursor: "pointer" } } : { pointerEvents: "none" as const };
            if (d.kind === "ray") {
              const ry = Math.round(y(d.p)), from = xAt(d.t);
              if (ry < 0 || ry > H - axis) return null;
              return <g key={d.id} data-ray={d.id} data-picked={on || undefined}><line x1={from} x2={W - padR} y1={ry} y2={ry} stroke={d.color} strokeWidth={on ? 4 : 2} shapeRendering="crispEdges" pointerEvents="none" /><circle cx={from} cy={ry} r={on ? 5 : 3} fill={d.color} pointerEvents="none" /><line x1={from} x2={W - padR} y1={ry} y2={ry} stroke="transparent" strokeWidth={11} {...act}>{live && <title>{`${px(d.p)} · ${tip}`}</title>}</line></g>;
            }
            const x1 = Math.min(xAt(d.t1), xAt(d.t2)), x2 = Math.max(xAt(d.t1), xAt(d.t2)), y1 = Math.min(y(d.p1), y(d.p2)), y2 = Math.max(y(d.p1), y(d.p2));
            return <rect key={d.id} data-rect={d.id} x={Math.round(x1) + 0.5} y={Math.round(y1) + 0.5} width={Math.max(1, Math.round(x2 - x1))} height={Math.max(1, Math.round(y2 - y1))} fill={d.color} fillOpacity={on ? 0.3 : 0.16} stroke={d.color} strokeWidth={on ? 3 : 1.5} strokeDasharray={on ? "6 3" : undefined} data-picked={on || undefined} {...act}>{live && <title>{`${px(Math.max(d.p1, d.p2))} – ${px(Math.min(d.p1, d.p2))} · ${tip}`}</title>}</rect>;
          })}
        </g>}
        {drawing?.items.map((d) => { if (d.kind !== "ray") return null; const ry = Math.round(y(d.p)); return ry < 8 || ry > H - axis - 8 ? null : <g key={d.id} pointerEvents="none"><rect x={W - padR + 1} y={ry - 8} width={padR - 2} height={16} rx={2} fill={d.color} /><text x={W - padR / 2} y={ry + 3} textAnchor="middle" className="fill-white text-[9px] font-bold tabular-nums">{px(d.p)}</text></g>; })}
        {cross?.on && <CrossLines store={cross.store} xOf={(t) => { const slot = slotAtTime(bars, t, timeframe * 60); return slot == null ? null : padL + (slot - view.startIndex + 0.5) * step; }} yOf={y} W={W} H={H} padR={padR} axis={axis} />}
        {/* The frame: one black pixel all round, on top of everything, no shadow. */}
        <rect data-frame x={0.5} y={0.5} width={W - 1} height={H - 1} rx={4} fill="none" strokeWidth={1} pointerEvents="none" className="stroke-chart-frame" />
        {zoomOn && <rect data-testid="price-scale" x={W - padR} y={0} width={padR} height={H} fill="transparent" style={{ touchAction: "none" }} className="cursor-ns-resize" onDoubleClick={() => setStretch(1)}><title>Drag up or down to change the candles' height · double-click to reset</title></rect>}
      </svg>
      <div role="group" aria-label={`${name} chart zoom and pan`} className="flex flex-wrap items-center gap-0.5">
        <button type="button" aria-pressed={zoomOn} title={zoomOn ? "Lock the chart where it is" : "Unlock to zoom, pan and change the candles' height"} onClick={() => setZoomOn((on) => !on)} className={`${TOOL} ${zoomOn ? "border-brand bg-brand text-on-brand hover:text-on-brand" : ""}`}>{zoomOn ? "Zoom on" : "Zoom locked"}</button>
        {onZones && <button type="button" aria-pressed={zonesOn} aria-label={`${zonesOn ? "Hide" : "Show"} the zones on the ${name} chart`} title={zonesOn ? "Hide the zones on this chart" : "Show the zones on this chart"} onClick={onZones} className={`${ICON} grid place-items-center ${zonesOn ? "border-brand! bg-brand! text-on-brand!" : ""}`}>
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3" y="5" width="18" height="5" rx="1" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" /><rect x="3" y="14" width="18" height="5" rx="1" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" /></svg>
        </button>}
        {onBg && <ChartBackgroundPicker value={bg} onChange={onBg} toolClass={ICON} />}
        {cross && <button type="button" aria-pressed={cross.on} aria-label="Show the mouse position on the other charts" title={cross.on ? "Stop marking the mouse position on the other charts" : "Mark the mouse position on the other charts"} onClick={cross.onToggle} className={`${ICON} grid place-items-center ${cross.on ? "border-brand! bg-brand! text-on-brand!" : ""}`}><MousePointer2 className="size-[15px]" aria-hidden /></button>}
        {drawing && <>
          <button type="button" aria-pressed={tooling === "ray"} aria-label="Draw a horizontal ray" title="Horizontal ray: click the chart where it starts; it shows on the other charts at the same price" onClick={() => drawing.onTool(tooling === "ray" ? null : "ray")} className={`${ICON} grid place-items-center ${tooling === "ray" ? "border-brand! bg-brand! text-on-brand!" : ""}`}><Minus className="size-[15px]" aria-hidden /></button>
          <button type="button" aria-pressed={tooling === "rect"} aria-label="Draw a rectangle" title="Rectangle: drag it out on the chart; it shows on the other charts over the same time and prices" onClick={() => drawing.onTool(tooling === "rect" ? null : "rect")} className={`${ICON} grid place-items-center ${tooling === "rect" ? "border-brand! bg-brand! text-on-brand!" : ""}`}><Square className="size-[14px]" aria-hidden /></button>
          <button type="button" aria-expanded={colorsOpen} aria-label="Drawing colour" title={drawing.picked ? "Colour of the picked drawing" : "Colour of the next drawing"} onClick={() => setColorsOpen((on) => !on)} className={`${ICON} grid place-items-center`}><span aria-hidden className="block size-3.5 rounded-full border border-chart-frame" style={{ background: drawing.color }} /></button>
          {colorsOpen && <span role="group" aria-label="Drawing colours" className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-1">
            {DRAW_COLORS.map((c) => <button key={c} type="button" aria-pressed={drawing.color === c} aria-label={`Drawing colour ${c}`} title={c} onClick={() => { drawing.onColor(c); setColorsOpen(false); }} style={{ background: c }} className={`size-5 shrink-0 rounded-full border border-chart-frame ${drawing.color === c ? "outline-2 outline-offset-1 outline-brand" : ""}`} />)}
          </span>}
          {drawing.picked && drawing.items.some((d) => d.id === drawing.picked) && <button type="button" aria-label="Delete the picked drawing" title="Delete the picked drawing" onClick={() => drawing.onRemove(drawing.picked!)} className={`${ICON} grid place-items-center border-short! text-short!`}><Trash2 className="size-[14px]" aria-hidden /></button>}
        </>}
        {invert && <button type="button" aria-pressed={invert.on} aria-label="Invert the charts" title={invert.on ? "Turn the charts the right way up" : "Invert the charts: upside down on black, candle colours swapped"} onClick={invert.onToggle} className={`${ICON} grid place-items-center ${invert.on ? "border-brand! bg-brand! text-on-brand!" : ""}`}><FlipVertical2 className="size-[15px]" aria-hidden /></button>}
        {zoomOn && <>
          <button type="button" className={TOOL} aria-label="Move chart earlier" title="Earlier" disabled={view.startIndex <= def.startIndex + 1e-6} onClick={() => move(panView(view, def, -Math.max(1, span * 0.25)))}>‹</button>
          <button type="button" className={TOOL} aria-label="Zoom chart out" title="Zoom out" disabled={span >= maxViewSpan(def) - 1e-6} onClick={() => move(zoomView(view, def, 1 / 1.5))}>−</button>
          <button type="button" className={TOOL} aria-label="Zoom chart in" title="Zoom in" disabled={span <= Math.min(def.endIndex, MIN_VIEW_BARS - 1) + 1e-6} onClick={() => move(zoomView(view, def, 1.5))}>+</button>
          <button type="button" className={TOOL} aria-label="Move chart later" title="Later" disabled={view.endIndex >= def.endIndex - 1e-6} onClick={() => move(panView(view, def, Math.max(1, span * 0.25)))}>›</button>
          <button type="button" className={TOOL} aria-label="Candles shorter" title="Shorter candles" disabled={stretch <= 0.25 + 1e-6} onClick={() => setStretch((f) => clampStretch(f / 1.25))}>↧</button>
          <button type="button" className={TOOL} aria-label="Candles taller" title="Taller candles" disabled={stretch >= 8 - 1e-6} onClick={() => setStretch((f) => clampStretch(f * 1.25))}>↥</button>
        </>}
        {/* Locking keeps the view where it was placed: Reset stays in reach on a zoomed chart. */}
        {(zoomed || stretch !== 1) && <button type="button" className={TOOL} aria-label="Reset chart" title="Back to the whole chart" onClick={() => { setZoom(null); setStretch(1); }}>Reset</button>}
      </div>
    </div>
  );
}

/** The shared pointer's lines on one chart: the same time (upright) and price (level), each only where this chart reaches it. */
function CrossLines({ store, xOf, yOf, W, H, padR, axis }: { store: CrossStore; xOf: (t: number) => number | null; yOf: (p: number) => number; W: number; H: number; padR: number; axis: number }) {
  const c = useSyncExternalStore(store.subscribe, store.get, () => null);
  if (!c) return null;
  const rawX = c.t == null ? null : xOf(c.t), cx = rawX != null && rawX >= 0 && rawX <= W - padR ? Math.round(rawX) + 0.5 : null;
  const rawY = yOf(c.p), cy = rawY >= 0 && rawY <= H - axis ? Math.round(rawY) + 0.5 : null;
  return (
    <g data-cross={c.from} pointerEvents="none" shapeRendering="crispEdges">
      {cx != null && <line data-cross-x x1={cx} x2={cx} y1={0} y2={H - axis} strokeWidth={1} strokeDasharray="4 3" className="stroke-foreground/70" />}
      {cy != null && <line data-cross-y x1={0} x2={W - padR} y1={cy} y2={cy} strokeWidth={1} strokeDasharray="4 3" className="stroke-foreground/70" />}
      {cx != null && c.t != null && <g><rect x={Math.max(1, Math.min(W - padR - 39, cx - 19))} y={H - axis + 1} width={38} height={16} rx={3} className="fill-foreground" /><text x={Math.max(20, Math.min(W - padR - 20, cx))} y={H - axis + 12.5} textAnchor="middle" className="fill-background text-[10px] font-bold tabular-nums">{clock(c.t)}</text></g>}
      {cy != null && <g><rect x={W - padR - 5} y={cy - 8.5} width={padR + 3} height={17} rx={3} className="fill-brand" /><text x={W - padR / 2 - 3.5} y={cy + 3.5} textAnchor="middle" className="fill-on-brand text-[10px] font-bold tabular-nums">{px(c.p)}</text></g>}
    </g>
  );
}
