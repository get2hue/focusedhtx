import { useCrispBox } from "@/components/PageChrome";
import { ChartBackgroundPicker } from "@/components/ChartBackgroundPicker";
import { chartBackground, outlinedCandles, type ChartBgId } from "@/lib/chart-bg";
import { CHART, chartFrame, spreadLabels } from "@/lib/matty/chart-scale";
import { TF_NAME, type Level, type Setup, type Signal } from "@/lib/matty/engine";
import { entryAt, price } from "./shared";

const ZONE_WORD: Record<Setup, string> = { "Box": "Box", "Gap Fill": "Gap", "Get Money": "Trapped level", "Blind Man": "Swept level" };
const dayWord = (t: number, intraday: boolean) => new Date(t * 1000).toLocaleString("en-US", intraday
  ? { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" }
  : { month: "short", day: "numeric", timeZone: "America/New_York" });

/** The playbook's picture of one setup: candles, major levels, the box / gap / trapped or swept level, the huge candle, entry, stop, targets, price now. */
export function SetupChart({ s, now, levels, dark, bg, onBg, height = 380 }: { s: Signal; now: number; levels: Level[]; dark: boolean; bg: ChartBgId; onBg: (bg: ChartBgId) => void; height?: number }) {
  const [holder, W, snap] = useCrispBox<HTMLDivElement>(640);
  const { toneCls, surface } = chartBackground(bg);
  const outlined = outlinedCandles(dark, bg);
  const bars = s.bars;
  if (bars.length < 2) return <p style={surface} className={`grid h-40 place-items-center rounded-md border border-chart-frame bg-chart-surface text-[13px] text-muted-foreground ${toneCls}`}>No candles for this setup yet.</p>;
  const H = height, padR = W < 420 ? 86 : 100, padTop = 16, padBottom = 20;
  const calls = s.side === "Calls", fired = s.status === "TRIGGERED", entry = entryAt(s);
  const sameStop = Math.abs(s.stop - entry) < 1e-9;
  const marks = [
    { key: "in", p: entry, label: sameStop ? "In / out" : fired ? "In" : calls ? "Above" : "Below", cls: "stroke-brand fill-brand" },
    ...(sameStop ? [] : [{ key: "stop", p: s.stop, label: "Out", cls: "stroke-short fill-short" }]),
    ...(s.t1 == null ? [] : [{ key: "t1", p: s.t1, label: "T1", cls: "stroke-long fill-long" }]),
    ...(s.t2 == null ? [] : [{ key: "t2", p: s.t2, label: "T2", cls: "stroke-long fill-long" }]),
    ...(Number.isFinite(now) ? [{ key: "now", p: now, label: "Now", cls: "stroke-foreground fill-foreground" }] : []),
  ];
  const frame = chartFrame(bars, [...marks, { key: "zl", p: s.zoneLow }, { key: "zh", p: s.zoneHigh }]);
  const { lo, hi } = frame;
  const y = (p: number) => padTop + ((hi - p) / (hi - lo || 1)) * (H - padTop - padBottom);
  const plotW = W - padR, step = plotW / bars.length;
  const x = (i: number) => (i + 0.5) * step;
  const bodyHalf = Math.max(1, Math.min(6, Math.round(step * 0.32)));
  const zoneX = Math.max(0, bars.findIndex((b) => b.t >= (s.zoneFrom ?? 0))) * step;
  const zTop = Math.max(padTop, y(s.zoneHigh)), zBot = Math.min(H - padBottom, y(s.zoneLow)), zoneShown = zBot > zTop || (s.zoneLow < hi && s.zoneHigh > lo);
  // Levels are the strategy: the major levels inside the picture, nearest to price first; a label only where it has room.
  const majors = levels.filter((l) => l.major && l.mid > lo && l.mid < hi && !(l.low <= s.zoneHigh && l.high >= s.zoneLow))
    .sort((a, b) => Math.abs(a.mid - now) - Math.abs(b.mid - now)).slice(0, 5);
  const taken: number[] = zoneShown ? [zTop + 11] : [];
  const levelLabel = majors.map((l) => { const at = y(l.mid) - 3; if (at < padTop + 8 || taken.some((t) => Math.abs(t - at) < 12)) return false; taken.push(at); return true; });
  const impFrom = s.impulse ? bars.findIndex((b) => b.t >= s.impulse!.from) : -1;
  const impTo = s.impulse ? bars.reduce((at, b, i) => (b.t < s.impulse!.to ? i : at), -1) : -1;
  const labelY = spreadLabels(marks.map((m) => (frame.off[m.key] === "above" ? padTop : frame.off[m.key] === "below" ? H - padBottom : y(m.p))), CHART.labelGap, padTop + 2, H - padBottom);
  const intraday = s.chartTf === "5m" || s.chartTf === "15m";
  const ticks = [0, Math.floor(bars.length / 2), bars.length - 1];
  return (
    <figure className="grid min-w-0 gap-1.5">
      <div ref={holder} className="min-w-0 overflow-hidden">
        <svg data-testid="setup-chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ ...snap, ...surface }} className={`block rounded-md bg-chart-surface ${toneCls}`} role="img" aria-label={`${s.ticker} ${TF_NAME[s.chartTf]} candles with the ${ZONE_WORD[s.setup].toLowerCase()}, the major levels, entry, stop and targets`}>
          {impFrom >= 0 && impTo >= impFrom && <>
            <rect data-mark="impulse" x={Math.round(impFrom * step)} y={0} width={Math.max(3, Math.round((impTo - impFrom + 1) * step))} height={H - padBottom} className="fill-brand/10" />
            <text x={Math.min(plotW - 96, Math.round(impFrom * step) + 3)} y={11} className="fill-brand text-[10px] font-bold">Huge candle to fade</text>
          </>}
          {majors.map((l, i) => (
            <g key={`${l.tf}-${l.mid}`} data-mark="level">
              <rect x={0} y={Math.round(y(l.high))} width={plotW} height={Math.max(1, Math.round(y(l.low) - y(l.high)))} className="fill-muted-foreground/10" />
              <line x1={0} x2={plotW} y1={Math.round(y(l.mid)) + 0.5} y2={Math.round(y(l.mid)) + 0.5} strokeWidth={1} shapeRendering="crispEdges" className="stroke-muted-foreground/50" />
            </g>
          ))}
          {zoneShown && <>
            <rect data-mark="zone" x={Math.round(zoneX) + 0.5} y={Math.round(zTop) + 0.5} width={Math.max(2, Math.round(plotW - zoneX) - 1)} height={Math.max(2, Math.round(zBot - zTop))} className="fill-foreground/10 stroke-foreground/50" strokeWidth={1} />
          </>}
          {bars.map((b, i) => {
            const bx = Math.round(x(i)) - bodyHalf, by = Math.round(y(Math.max(b.o, b.c))), bw = bodyHalf * 2 + 1;
            const bh = Math.max(outlined ? 3 : 1, Math.round(Math.abs(y(b.o) - y(b.c))));
            return (
              <g key={b.t} data-mark="candle" className={b.c >= b.o ? "stroke-long fill-long" : "stroke-short fill-short"}>
                <line x1={Math.round(x(i)) + 0.5} x2={Math.round(x(i)) + 0.5} y1={Math.round(y(b.h))} y2={Math.round(y(b.l))} strokeWidth={1} shapeRendering="crispEdges" className={outlined ? "stroke-candle-edge" : undefined} />
                <rect x={bx} y={by} width={bw} height={bh} stroke="none" shapeRendering="crispEdges" className={outlined ? "fill-candle-edge" : undefined} data-edge={outlined || undefined} />
                {outlined && <rect x={bx + 1} y={by + 1} width={bw - 2} height={bh - 2} stroke="none" shapeRendering="crispEdges" />}
              </g>
            );
          })}
          {majors.map((l, i) => levelLabel[i] && <text key={`${l.tf}-${l.mid}`} x={4} y={Math.round(y(l.mid)) - 3} strokeWidth={3} className="fill-muted-foreground stroke-chart-surface text-[10px] font-semibold [paint-order:stroke]">{TF_NAME[l.tf]} · {l.touches} touches</text>)}
          {zoneShown && <text x={Math.round(zoneX) + 4} y={Math.round(zTop) + 11} strokeWidth={3} className="fill-foreground stroke-chart-surface text-[10px] font-bold [paint-order:stroke]">{ZONE_WORD[s.setup]}{s.touches > 0 ? ` · ${s.touches} ${s.setup === "Box" ? "bounces" : "touches"}` : ""}</text>}
          {marks.map((m) => !frame.off[m.key] && <line key={m.key} data-mark={m.key} x1={0} x2={plotW} y1={Math.round(y(m.p)) + 0.5} y2={Math.round(y(m.p)) + 0.5} strokeWidth={m.key === "in" ? 1.5 : 1} strokeDasharray={m.key === "now" ? "1 3" : m.key === "in" ? undefined : "4 3"} shapeRendering="crispEdges" className={m.cls} />)}
          <line x1={plotW + 0.5} x2={plotW + 0.5} y1={0} y2={H - padBottom} strokeWidth={1} className="stroke-border" />
          {marks.map((m, i) => (
            <text key={m.key} data-label={m.key} x={plotW + 6} y={Math.round(labelY[i]!) + 4} stroke="none" className={`text-[11px] font-bold tabular-nums ${m.cls.replace(/stroke-\S+\s*/, "")}`}>
              {m.label} {price(m.p)}{frame.off[m.key] === "above" ? " ↑" : frame.off[m.key] === "below" ? " ↓" : ""}
            </text>
          ))}
          {ticks.map((i, k) => bars[i] && <text key={i} x={k === 0 ? 4 : k === 1 ? Math.round(x(i)) : plotW - 4} y={H - 6} textAnchor={k === 0 ? "start" : k === 1 ? "middle" : "end"} className="fill-muted-foreground text-[10px] font-semibold">{dayWord(bars[i]!.t, intraday)}</text>)}
          <rect data-frame x={0.5} y={0.5} width={W - 1} height={H - 1} rx={4} fill="none" strokeWidth={1} pointerEvents="none" className="stroke-chart-frame" />
        </svg>
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span>{TF_NAME[s.chartTf]} candles{s.chartTf !== s.confirmTf ? ` · entry on the ${TF_NAME[s.confirmTf]} close` : ""} · grey bands are major levels · ↑ ↓ means the price is off the picture</span>
        <ChartBackgroundPicker value={bg} onChange={onBg} />
      </figcaption>
    </figure>
  );
}
