import {
  computePriceTicks,
  computeTightCandleRange,
  layoutAxisTags,
  priceToY,
  type AxisTagInput,
  type PriceRange,
} from "./chart-math";
import type { ChartDataset, HorizontalZone } from "./qqq-data";

export interface ChartViewport {
  startIndex: number; // fractional index for smooth pan/zoom
  endIndex: number;
}

export interface CrosshairPoint {
  x: number;
  y: number;
  candleIndex: number;
  price: number;
}

export interface RenderMetrics {
  plotLeft: number;
  plotTop: number;
  plotWidth: number;
  plotHeight: number;
  axisWidth: number;
  timeAxisHeight: number;
  range: PriceRange;
  slotWidth: number;
}

// Exact TradingView-style palette from the chart specification
export const CHART_COLORS = {
  bg: "#f8fafc",
  sessionPremarket: "#f4ead5", // warm tan
  sessionRegular: "#e9eff6", // subtle blue/grey
  sessionAfterhours: "#e5e7ec", // cool grey
  gridLine: "rgba(100, 116, 139, 0.16)",
  openDivider: "rgba(51, 65, 85, 0.45)",
  axisBg: "#ffffff",
  axisBorder: "#cbd5e1",
  axisText: "#334155",
  candleUp: "#089981",
  candleDown: "#f23645",
  ema13: "#ff9800",
  ema48: "#9c27b0",
  ema200: "#e53935",
  pmLevel: "#e53935",
  pdLevel: "#9c27b0",
  pdZoneFill: "rgba(156, 39, 176, 0.14)",
  pdZoneBorder: "rgba(156, 39, 176, 0.35)",
  resistanceFill: "rgba(242, 54, 69, 0.16)",
  resistanceBorder: "rgba(242, 54, 69, 0.34)",
  supportFill: "rgba(8, 153, 129, 0.16)",
  supportBorder: "rgba(8, 153, 129, 0.34)",
  currentPrice: "#089981",
  crosshair: "rgba(30, 41, 59, 0.55)",
  crosshairPill: "#1e293b",
  tagText: "#ffffff",
} as const;

export function computeRenderMetrics(
  dataset: ChartDataset,
  viewport: ChartViewport,
  width: number,
  height: number,
): RenderMetrics {
  const axisWidth = width < 520 ? 100 : 112;
  const timeAxisHeight = 28;
  const plotLeft = 0;
  const plotTop = 0;
  const plotWidth = Math.max(80, width - axisWidth);
  const plotHeight = Math.max(120, height - timeAxisHeight);
  const visibleBars = Math.max(8, viewport.endIndex - viewport.startIndex + 1);
  const slotWidth = plotWidth / visibleBars;
  const range = computeTightCandleRange(
    dataset.candles,
    Math.floor(viewport.startIndex),
    Math.ceil(viewport.endIndex),
    0.025,
  );

  return {
    plotLeft,
    plotTop,
    plotWidth,
    plotHeight,
    axisWidth,
    timeAxisHeight,
    range,
    slotWidth,
  };
}

export function indexToX(index: number, viewport: ChartViewport, metrics: RenderMetrics): number {
  return metrics.plotLeft + (index - viewport.startIndex + 0.5) * metrics.slotWidth;
}

export function xToIndex(x: number, viewport: ChartViewport, metrics: RenderMetrics): number {
  return Math.round(viewport.startIndex + (x - metrics.plotLeft) / metrics.slotWidth - 0.5);
}

function drawZone(
  ctx: CanvasRenderingContext2D,
  zone: HorizontalZone,
  viewport: ChartViewport,
  metrics: RenderMetrics,
  fill: string,
  border: string,
) {
  const startX = Math.max(metrics.plotLeft, indexToX(zone.startIndex, viewport, metrics) - metrics.slotWidth * 0.5);
  const endX = metrics.plotLeft + metrics.plotWidth;
  if (startX >= endX) return;
  const yTop = priceToY(zone.top, metrics.range, metrics.plotTop, metrics.plotHeight);
  const yBottom = priceToY(zone.bottom, metrics.range, metrics.plotTop, metrics.plotHeight);
  const h = Math.max(2, yBottom - yTop);

  ctx.fillStyle = fill;
  ctx.fillRect(startX, yTop, endX - startX, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(startX, Math.round(yTop) + 0.5);
  ctx.lineTo(endX, Math.round(yTop) + 0.5);
  ctx.moveTo(startX, Math.round(yBottom) + 0.5);
  ctx.lineTo(endX, Math.round(yBottom) + 0.5);
  ctx.stroke();
}

function drawEmaLine(
  ctx: CanvasRenderingContext2D,
  values: number[],
  color: string,
  viewport: ChartViewport,
  metrics: RenderMetrics,
) {
  const start = Math.max(0, Math.floor(viewport.startIndex) - 1);
  const end = Math.min(values.length - 1, Math.ceil(viewport.endIndex) + 1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.lineJoin = "round";
  ctx.beginPath();
  let started = false;
  for (let i = start; i <= end; i++) {
    const val = values[i];
    if (val === undefined) continue;
    const x = indexToX(i, viewport, metrics);
    const y = priceToY(val, metrics.range, metrics.plotTop, metrics.plotHeight);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function renderTradingChart(
  ctx: CanvasRenderingContext2D,
  dataset: ChartDataset,
  viewport: ChartViewport,
  width: number,
  height: number,
  crosshair: CrosshairPoint | null,
): RenderMetrics {
  const metrics = computeRenderMetrics(dataset, viewport, width, height);
  const { plotLeft, plotTop, plotWidth, plotHeight, axisWidth, timeAxisHeight, range, slotWidth } = metrics;
  const plotRight = plotLeft + plotWidth;
  const plotBottom = plotTop + plotHeight;
  const candles = dataset.candles;
  const startIdx = Math.max(0, Math.floor(viewport.startIndex) - 1);
  const endIdx = Math.min(candles.length - 1, Math.ceil(viewport.endIndex) + 1);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = CHART_COLORS.bg;
  ctx.fillRect(0, 0, width, height);

  // 1. Clipped Plot Area
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotLeft, plotTop, plotWidth, plotHeight);
  ctx.clip();

  // 1a. Session background bands (premarket tan, regular blue/grey, after-hours grey)
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (!c) continue;
    const x0 = indexToX(i, viewport, metrics) - slotWidth * 0.5;
    const x1 = x0 + slotWidth + 0.6;
    ctx.fillStyle =
      c.session === "premarket"
        ? CHART_COLORS.sessionPremarket
        : c.session === "regular"
          ? CHART_COLORS.sessionRegular
          : CHART_COLORS.sessionAfterhours;
    ctx.fillRect(x0, plotTop, x1 - x0, plotHeight);
  }

  // 1b. Horizontal price gridlines & vertical time gridlines
  const priceTicks = computePriceTicks(range, Math.max(6, Math.floor(plotHeight / 62)));
  ctx.strokeStyle = CHART_COLORS.gridLine;
  ctx.lineWidth = 1;
  for (const tick of priceTicks) {
    const y = Math.round(priceToY(tick, range, plotTop, plotHeight)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
  }

  const minTimeGapPx = 76;
  const timeStepBars = Math.max(1, Math.ceil(minTimeGapPx / Math.max(slotWidth, 1)));
  const timeTicks: { index: number; label: string; x: number }[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (!c) continue;
    const isOpen = c.label === "09:30";
    if (isOpen || i % timeStepBars === 0) {
      const x = Math.round(indexToX(i, viewport, metrics)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, plotBottom);
      ctx.stroke();
      timeTicks.push({ index: i, label: c.label, x });
    }
  }

  // 1c. Vertical divider at 09:30 ET
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    if (c && c.session === "regular" && prev && prev.session === "premarket") {
      const x = Math.round(indexToX(i, viewport, metrics) - slotWidth * 0.5) + 0.5;
      ctx.save();
      ctx.strokeStyle = CHART_COLORS.openDivider;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, plotBottom);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 1d. PDH & PDL purple zones + recent resistance (red/pink) & support (green) zones
  drawZone(ctx, dataset.pdhZone, viewport, metrics, CHART_COLORS.pdZoneFill, CHART_COLORS.pdZoneBorder);
  drawZone(ctx, dataset.pdlZone, viewport, metrics, CHART_COLORS.pdZoneFill, CHART_COLORS.pdZoneBorder);
  drawZone(ctx, dataset.resistanceZone, viewport, metrics, CHART_COLORS.resistanceFill, CHART_COLORS.resistanceBorder);
  drawZone(ctx, dataset.supportZone, viewport, metrics, CHART_COLORS.supportFill, CHART_COLORS.supportBorder);

  // 1e. Horizontal key level lines: PMH/PML solid RED, PDH/PDL solid PURPLE
  const levelLines = [
    { price: dataset.pmh, color: CHART_COLORS.pmLevel },
    { price: dataset.pml, color: CHART_COLORS.pmLevel },
    { price: dataset.pdh, color: CHART_COLORS.pdLevel },
    { price: dataset.pdl, color: CHART_COLORS.pdLevel },
  ];
  for (const level of levelLines) {
    const y = Math.round(priceToY(level.price, range, plotTop, plotHeight)) + 0.5;
    if (y >= plotTop && y <= plotBottom) {
      ctx.strokeStyle = level.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(plotLeft, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();
    }
  }

  // 1f. EMA lines: 13 EMA #ff9800, 48 EMA #9c27b0, 200 EMA red
  drawEmaLine(ctx, dataset.emas.ema200, CHART_COLORS.ema200, viewport, metrics);
  drawEmaLine(ctx, dataset.emas.ema48, CHART_COLORS.ema48, viewport, metrics);
  drawEmaLine(ctx, dataset.emas.ema13, CHART_COLORS.ema13, viewport, metrics);

  // 1g. Thick TradingView-style candlesticks with full-length wicks
  const bodyWidth = Math.max(3, Math.min(28, Math.floor(slotWidth * 0.74)));
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (!c) continue;
    const xCenter = Math.round(indexToX(i, viewport, metrics)) + 0.5;
    const isUp = c.close >= c.open;
    const color = isUp ? CHART_COLORS.candleUp : CHART_COLORS.candleDown;

    const yHigh = priceToY(c.high, range, plotTop, plotHeight);
    const yLow = priceToY(c.low, range, plotTop, plotHeight);
    const yOpen = priceToY(c.open, range, plotTop, plotHeight);
    const yClose = priceToY(c.close, range, plotTop, plotHeight);

    // Full-length crisp wick
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.25, Math.min(2, slotWidth * 0.11));
    ctx.beginPath();
    ctx.moveTo(xCenter, yHigh);
    ctx.lineTo(xCenter, yLow);
    ctx.stroke();

    // Thick candle body
    const bodyTop = Math.min(yOpen, yClose);
    const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(xCenter - bodyWidth / 2), bodyTop, bodyWidth, bodyHeight);
  }

  // 1h. Dotted current-price horizontal line (green)
  const lastCandle = candles[candles.length - 1];
  if (lastCandle) {
    const yCurr = Math.round(priceToY(lastCandle.close, range, plotTop, plotHeight)) + 0.5;
    if (yCurr >= plotTop && yCurr <= plotBottom) {
      ctx.save();
      ctx.strokeStyle = CHART_COLORS.currentPrice;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, yCurr);
      ctx.lineTo(plotRight, yCurr);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 1i. Interactive crosshair inside plot
  if (crosshair) {
    ctx.save();
    ctx.strokeStyle = CHART_COLORS.crosshair;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    const cx = Math.round(crosshair.x) + 0.5;
    const cy = Math.round(crosshair.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(cx, plotTop);
    ctx.lineTo(cx, plotBottom);
    ctx.moveTo(plotLeft, cy);
    ctx.lineTo(plotRight, cy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // end plot clip

  // 2. Right Price Axis Panel
  ctx.fillStyle = CHART_COLORS.axisBg;
  ctx.fillRect(plotRight, plotTop, axisWidth, height);
  ctx.strokeStyle = CHART_COLORS.axisBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotRight + 0.5, plotTop);
  ctx.lineTo(plotRight + 0.5, plotBottom);
  ctx.stroke();

  // Gridline price labels on right axis
  ctx.font = '500 11px "IBM Plex Mono", monospace';
  ctx.fillStyle = CHART_COLORS.axisText;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const tick of priceTicks) {
    const y = priceToY(tick, range, plotTop, plotHeight);
    if (y < plotTop + 10 || y > plotBottom - 10) continue;
    ctx.fillText(tick.toFixed(2), plotRight + 8, y);
  }

  // 2a. Right-axis colored tags for current price, EMAs (13/48/200), PMH/PML, PDH/PDL
  const lastIdx = candles.length - 1;
  const currClose = lastCandle?.close ?? 0;
  const ema13Val = dataset.emas.ema13[lastIdx] ?? currClose;
  const ema48Val = dataset.emas.ema48[lastIdx] ?? currClose;
  const ema200Val = dataset.emas.ema200[lastIdx] ?? currClose;

  const rawTags: AxisTagInput[] = [
    { id: "curr", label: dataset.ticker, price: currClose, color: CHART_COLORS.currentPrice, priority: 10 },
    { id: "pmh", label: "PMH", price: dataset.pmh, color: CHART_COLORS.pmLevel, priority: 8 },
    { id: "pml", label: "PML", price: dataset.pml, color: CHART_COLORS.pmLevel, priority: 8 },
    { id: "pdh", label: "PDH", price: dataset.pdh, color: CHART_COLORS.pdLevel, priority: 7 },
    { id: "pdl", label: "PDL", price: dataset.pdl, color: CHART_COLORS.pdLevel, priority: 7 },
    { id: "ema13", label: "13", price: ema13Val, color: CHART_COLORS.ema13, priority: 6 },
    { id: "ema48", label: "48", price: ema48Val, color: CHART_COLORS.ema48, priority: 5 },
    { id: "ema200", label: "200", price: ema200Val, color: CHART_COLORS.ema200, priority: 4 },
  ];

  const placedTags = layoutAxisTags(rawTags, range, plotTop, plotHeight, 18);
  const tagHeight = 18;
  ctx.font = width < 520 ? '600 9.5px "IBM Plex Mono", monospace' : '600 10.5px "IBM Plex Mono", monospace';
  for (const tag of placedTags) {
    const yTop = Math.round(tag.y - tagHeight / 2);
    ctx.fillStyle = tag.color;
    ctx.fillRect(plotRight + 1, yTop, axisWidth - 3, tagHeight);

    const arrow = tag.clipped === "top" ? "▲" : tag.clipped === "bottom" ? "▼" : "";
    const text = `${tag.label} ${tag.price.toFixed(2)}${arrow}`;
    ctx.fillStyle = CHART_COLORS.tagText;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, plotRight + 5, tag.y + 0.5);
  }

  // Crosshair price pill on right axis
  if (crosshair && crosshair.y >= plotTop && crosshair.y <= plotBottom) {
    const pillY = Math.round(crosshair.y - 9);
    ctx.fillStyle = CHART_COLORS.crosshairPill;
    ctx.fillRect(plotRight + 1, pillY, axisWidth - 3, 18);
    ctx.fillStyle = CHART_COLORS.tagText;
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(crosshair.price.toFixed(2), plotRight + 8, crosshair.y + 0.5);
  }

  // 3. Bottom Time Axis
  ctx.fillStyle = CHART_COLORS.axisBg;
  ctx.fillRect(plotLeft, plotBottom, plotWidth, timeAxisHeight);
  ctx.strokeStyle = CHART_COLORS.axisBorder;
  ctx.beginPath();
  ctx.moveTo(plotLeft, plotBottom + 0.5);
  ctx.lineTo(width, plotBottom + 0.5);
  ctx.stroke();

  ctx.font = '500 11px "IBM Plex Mono", monospace';
  ctx.fillStyle = CHART_COLORS.axisText;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let lastLabelX = -100;
  for (const tick of timeTicks) {
    if (tick.x - lastLabelX < 52 || tick.x < 24 || tick.x > plotRight - 24) continue;
    ctx.fillText(tick.label, tick.x, plotBottom + timeAxisHeight / 2 + 1);
    lastLabelX = tick.x;
  }

  // Crosshair time pill on bottom axis
  if (crosshair) {
    const c = candles[crosshair.candleIndex];
    if (c) {
      const pillW = 54;
      const pillX = Math.max(plotLeft + 2, Math.min(plotRight - pillW - 2, crosshair.x - pillW / 2));
      ctx.fillStyle = CHART_COLORS.crosshairPill;
      ctx.fillRect(pillX, plotBottom + 3, pillW, timeAxisHeight - 6);
      ctx.fillStyle = CHART_COLORS.tagText;
      ctx.fillText(c.label, pillX + pillW / 2, plotBottom + timeAxisHeight / 2 + 1);
    }
  }

  // ET label in bottom-right corner
  ctx.fillStyle = CHART_COLORS.axisText;
  ctx.font = '500 10px "IBM Plex Mono", monospace';
  ctx.textAlign = "center";
  ctx.fillText("ET", plotRight + axisWidth / 2, plotBottom + timeAxisHeight / 2 + 1);

  return metrics;
}