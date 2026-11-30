import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { yToPrice } from "@/lib/chart-math";
import {
  computeRenderMetrics,
  indexToX,
  renderTradingChart,
  xToIndex,
  type ChartViewport,
  type CrosshairPoint,
  type RenderMetrics,
} from "@/lib/chart-renderer";
import type { ChartDataset } from "@/lib/qqq-data";

interface TradingChartProps {
  dataset: ChartDataset;
}

export function TradingChart({ dataset }: TradingChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const metricsRef = useRef<RenderMetrics | null>(null);
  const dragRef = useRef<{ startX: number; startViewport: ChartViewport } | null>(null);

  const [size, setSize] = useState({ width: 960, height: 560 });
  const [viewport, setViewport] = useState<ChartViewport>({
    startIndex: dataset.defaultStartIndex,
    endIndex: dataset.defaultEndIndex,
  });
  const [crosshair, setCrosshair] = useState<CrosshairPoint | null>(null);

  // Reset viewport when switching between 15m Breaks and 2m Entries
  useEffect(() => {
    setViewport({ startIndex: dataset.defaultStartIndex, endIndex: dataset.defaultEndIndex });
    setCrosshair(null);
  }, [dataset]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(300, Math.floor(entry.contentRect.width));
      const h = Math.max(320, Math.floor(entry.contentRect.height));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    metricsRef.current = renderTradingChart(ctx, dataset, viewport, size.width, size.height, crosshair);
  }, [dataset, viewport, size, crosshair]);

  const clampViewport = useCallback(
    (nextStart: number, nextEnd: number): ChartViewport => {
      const maxIndex = dataset.candles.length - 1;
      const span = Math.max(14, Math.min(maxIndex, nextEnd - nextStart));
      let start = nextStart;
      let end = start + span;
      if (end > maxIndex) {
        end = maxIndex;
        start = Math.max(0, end - span);
      }
      if (start < 0) {
        start = 0;
        end = Math.min(maxIndex, span);
      }
      return { startIndex: start, endIndex: end };
    },
    [dataset.candles.length],
  );

  const zoomBy = useCallback(
    (factor: number, anchorRatio = 0.75) => {
      setViewport((prev) => {
        const span = prev.endIndex - prev.startIndex;
        const nextSpan = Math.max(14, Math.min(dataset.candles.length - 1, span * factor));
        const anchor = prev.startIndex + span * anchorRatio;
        return clampViewport(anchor - nextSpan * anchorRatio, anchor + nextSpan * (1 - anchorRatio));
      });
    },
    [clampViewport, dataset.candles.length],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startViewport: viewport };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const metrics = metricsRef.current ?? computeRenderMetrics(dataset, viewport, size.width, size.height);

    if (dragRef.current) {
      const dx = e.clientX - dragRef.current.startX;
      const deltaBars = -dx / Math.max(metrics.slotWidth, 1);
      setViewport(
        clampViewport(
          dragRef.current.startViewport.startIndex + deltaBars,
          dragRef.current.startViewport.endIndex + deltaBars,
        ),
      );
      return;
    }

    if (x >= metrics.plotLeft && x <= metrics.plotLeft + metrics.plotWidth && y <= metrics.plotHeight) {
      const rawIdx = xToIndex(x, viewport, metrics);
      const candleIndex = Math.max(0, Math.min(dataset.candles.length - 1, rawIdx));
      const snappedX = indexToX(candleIndex, viewport, metrics);
      const price = yToPrice(y, metrics.range, metrics.plotTop, metrics.plotHeight);
      setCrosshair({ x: snappedX, y, candleIndex, price });
    } else {
      setCrosshair(null);
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const metrics = metricsRef.current;
    const anchorRatio = metrics
      ? Math.max(0.1, Math.min(0.95, (e.clientX - rect.left) / Math.max(metrics.plotWidth, 1)))
      : 0.75;
    zoomBy(e.deltaY > 0 ? 1.14 : 0.88, anchorRatio);
  };

  const activeIndex = crosshair ? crosshair.candleIndex : dataset.candles.length - 1;
  const activeCandle = dataset.candles[activeIndex] ?? dataset.candles[dataset.candles.length - 1];
  const prevCandle = dataset.candles[Math.max(0, activeIndex - 1)];
  const change = activeCandle && prevCandle ? activeCandle.close - prevCandle.close : 0;
  const changePct = prevCandle && prevCandle.close > 0 ? (change / prevCandle.close) * 100 : 0;
  const isPositive = change >= 0;
  const ema13Val = dataset.emas.ema13[activeIndex];
  const ema48Val = dataset.emas.ema48[activeIndex];
  const ema200Val = dataset.emas.ema200[activeIndex];

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none bg-card">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-crosshair touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current = null;
          setCrosshair(null);
        }}
        onWheel={handleWheel}
        aria-label={`${dataset.title} interactive candlestick chart`}
      />

      {/* Top-left TradingView OHLC & EMA readout */}
      <div className="pointer-events-none absolute top-2 left-2.5 flex max-w-[calc(100%-124px)] flex-col gap-0.5 text-xs">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 rounded bg-card/80 px-2 py-1 backdrop-blur-[2px]">
          <span className="font-semibold tracking-tight text-foreground">{dataset.subtitle}</span>
          {activeCandle && (
            <span className="flex flex-wrap items-center gap-x-2 font-mono text-[11px] tabular-nums">
              <span className="text-muted-foreground">
                O <strong className={isPositive ? "text-candle-up" : "text-candle-down"}>{activeCandle.open.toFixed(2)}</strong>
              </span>
              <span className="text-muted-foreground">
                H <strong className={isPositive ? "text-candle-up" : "text-candle-down"}>{activeCandle.high.toFixed(2)}</strong>
              </span>
              <span className="text-muted-foreground">
                L <strong className={isPositive ? "text-candle-up" : "text-candle-down"}>{activeCandle.low.toFixed(2)}</strong>
              </span>
              <span className="text-muted-foreground">
                C <strong className={isPositive ? "text-candle-up" : "text-candle-down"}>{activeCandle.close.toFixed(2)}</strong>
              </span>
              <span className={isPositive ? "text-candle-up" : "text-candle-down"}>
                {isPositive ? "+" : ""}
                {change.toFixed(2)} ({isPositive ? "+" : ""}
                {changePct.toFixed(2)}%)
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded bg-card/75 px-2 py-0.5 font-mono text-[11px] tabular-nums backdrop-blur-[2px]">
          <span className="text-ema-13">EMA 13 {ema13Val !== undefined ? ema13Val.toFixed(2) : "—"}</span>
          <span className="text-ema-48">EMA 48 {ema48Val !== undefined ? ema48Val.toFixed(2) : "—"}</span>
          <span className="text-ema-200">EMA 200 {ema200Val !== undefined ? ema200Val.toFixed(2) : "—"}</span>
        </div>
      </div>

      {/* Minimal bottom-left zoom controls */}
      <div className="absolute bottom-9 left-2.5 flex items-center gap-1 rounded border border-border bg-card/90 p-0.5 shadow-xs">
        <button
          type="button"
          onClick={() => zoomBy(0.8)}
          className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Zoom in"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.25)}
          className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Zoom out"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setViewport({ startIndex: dataset.defaultStartIndex, endIndex: dataset.defaultEndIndex })}
          className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Reset chart scale"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}