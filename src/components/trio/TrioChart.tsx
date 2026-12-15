// One crisp candle chart for the FoELYDPot page. The candles set the price scale, so they stay long;
// a level far from them is left off the drawing (the page lists its value under the chart).
import { useId } from "react";
import { useCrispBox } from "@/components/PageChrome";
import { clock, et } from "@/lib/elly/engine";

export type ChartBarLike = { t: number; o: number; h: number; l: number; c: number };
export type ChartLine = { key: string; values: (number | null)[]; cls: string; width?: number; dash?: string };
export type ChartLevel = { p: number; label: string; cls: string; dash?: string };
export type ChartMark = { i: number; up: boolean; price: number; text: string };
export type ChartBox = { fromI: number; top: number; floor: number; cb: number; contacts: { i: number; kind: "H" | "L"; price: number }[]; space?: { a: number; b: number } | undefined };

const px = (n: number) => (n >= 1000 ? n.toFixed(1) : n.toFixed(2));

export function TrioChart({ title, bars, lines = [], levels = [], marks = [], box, empty }: {
  title: string; bars: ChartBarLike[]; lines?: ChartLine[]; levels?: ChartLevel[]; marks?: ChartMark[]; box?: ChartBox | undefined; empty: string;
}) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(420, 200);
  const clip = useId().replace(/[^a-zA-Z0-9]/g, "");
  const H = W < 300 ? 420 : 520, padR = 64, padT = 16, axis = 20, padL = 4;
  const last = bars[bars.length - 1];
  if (bars.length < 2 || !last) {
    return <div ref={holder} className="min-w-0"><p style={{ height: H }} className="grid place-items-center rounded-md bg-chart-surface p-5 text-center text-[13.5px] text-muted-foreground ring-1 ring-inset ring-border">{empty}</p></div>;
  }
  const hod = Math.max(...bars.map((b) => b.h)), lod = Math.min(...bars.map((b) => b.l));
  const reach = (hod - lod) * 0.2 || hod * 0.001 || 1;
  const boxPrices = box ? [box.top, box.floor].filter((p) => p <= hod + reach * 2 && p >= lod - reach * 2) : [];
  const near = levels.filter((l) => l.p <= hod + reach && l.p >= lod - reach);
  const all = [hod, lod, ...boxPrices, ...near.map((l) => l.p)];
  const lo = Math.min(...all), hi = Math.max(...all), plotH = H - padT - axis - 10;
  const y = (p: number) => padT + ((hi - p) / (hi - lo || 1)) * plotH;
  const plotW = W - padR - padL, step = plotW / Math.max(bars.length + 1, 12);
  const x = (i: number) => padL + (i + 0.5) * step;
  // Bodies are an odd number of pixels wide so the 1px wick sits dead centre.
  const half = Math.max(0, Math.round((Math.min(26, step * 0.72) - 1) / 2));
  const path = (values: (number | null)[]) => {
    let d = "", pen = false;
    values.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `; pen = true; });
    return d;
  };
  const labels = near.map((l) => ({ text: `${l.label} ${px(l.p)}`, at: y(l.p), cls: l.cls })).sort((p, q) => p.at - q.at);
  for (let i = 1; i < labels.length; i++) if (labels[i]!.at - labels[i - 1]!.at < 12) labels[i]!.at = labels[i - 1]!.at + 12;
  const tagY = Math.max(10, Math.min(H - axis - 10, y(last.c)));
  // Time marks: the clock along a day, the date where a new day begins.
  const every = Math.max(1, Math.ceil(62 / step)), ticks: { i: number; text: string }[] = [];
  let seenDay = "";
  for (let i = 0; i < bars.length; i += every) {
    const day = et(bars[i]!.t).day;
    ticks.push({ i, text: seenDay && day !== seenDay ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : clock(bars[i]!.t) });
    seenDay = day;
  }
  const boxX = box ? Math.round(padL + Math.max(0, box.fromI) * step) : 0;
  return (
    <div ref={holder} className="min-w-0 overflow-hidden">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={snap} role="img" aria-label={title} className="block select-none rounded-md bg-chart-surface ring-1 ring-inset ring-border">
        <defs><clipPath id={clip}><rect x={0} y={0} width={W - padR} height={H - axis} /></clipPath></defs>
        <g clipPath={`url(#${clip})`}>
          {box && <>
            {box.space && <rect x={0} width={W - padR} y={Math.round(Math.min(y(box.space.a), y(box.space.b)))} height={Math.max(1, Math.round(Math.abs(y(box.space.a) - y(box.space.b))))} className="fill-brand/10" />}
            <rect x={boxX + 0.5} y={Math.round(y(box.top)) + 0.5} width={Math.max(1, W - padR - boxX - 1)} height={Math.max(1, Math.round(y(box.floor) - y(box.top)))} strokeWidth={1} className="fill-foreground/5 stroke-foreground/60" />
            <line x1={boxX} x2={W - padR} y1={Math.round(y(box.cb)) + 0.5} y2={Math.round(y(box.cb)) + 0.5} strokeWidth={1} strokeDasharray="5 4" shapeRendering="crispEdges" className="stroke-foreground" />
          </>}
          {near.map((l) => <line key={l.label} x1={0} x2={W - padR} y1={Math.round(y(l.p))} y2={Math.round(y(l.p))} strokeWidth={2} strokeDasharray={l.dash ?? ""} shapeRendering="crispEdges" className={l.cls} />)}
          {bars.map((b, i) => (
            <g key={b.t} shapeRendering="crispEdges" className={b.c >= b.o ? "fill-long" : "fill-short"}>
              <rect x={Math.round(x(i))} y={Math.round(y(b.h))} width={1} height={Math.max(1, Math.round(y(b.l)) - Math.round(y(b.h)))} />
              <rect x={Math.round(x(i)) - half} y={Math.round(y(Math.max(b.o, b.c)))} width={half * 2 + 1} height={Math.max(1, Math.round(Math.abs(y(b.o) - y(b.c))))} />
            </g>
          ))}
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
        {ticks.map((t) => <text key={t.i} x={t.i ? x(t.i) : 3} y={H - 6} textAnchor={t.i ? "middle" : "start"} className="fill-muted-foreground text-[10px] font-semibold tabular-nums">{t.text}</text>)}
        {labels.map((l) => <text key={l.text} x={W - padR + 4} y={l.at + 3} className={`text-[10px] font-semibold tabular-nums ${l.cls.replace(/stroke-\S+\s*/g, "")}`}>{l.text}</text>)}
        <rect x={W - padR + 2} y={tagY - 9} width={padR - 4} height={18} rx={9} className="fill-foreground" />
        <text x={W - padR / 2} y={tagY + 4} textAnchor="middle" className="fill-background text-[11px] font-bold tabular-nums">{px(last.c)}</text>
      </svg>
    </div>
  );
}
