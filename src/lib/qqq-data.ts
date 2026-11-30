import { calculateEma, classifySession, type Candle, type EmaSeries } from "./chart-math";

export type ChartTimeframe = "15m" | "2m";

export interface HorizontalZone {
  id: string;
  label: string;
  startIndex: number;
  top: number;
  bottom: number;
  kind: "resistance" | "support" | "pdh" | "pdl";
}

export interface ChartDataset {
  ticker: string;
  timeframe: ChartTimeframe;
  title: string;
  subtitle: string;
  candles: Candle[];
  emas: EmaSeries;
  pmh: number;
  pml: number;
  pdh: number;
  pdl: number;
  pdhZone: HorizontalZone;
  pdlZone: HorizontalZone;
  resistanceZone: HorizontalZone;
  supportZone: HorizontalZone;
  defaultStartIndex: number;
  defaultEndIndex: number;
}

function formatET(minuteOfDay: number): string {
  const clamped = ((minuteOfDay % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Waypoint {
  minute: number;
  price: number;
  volatility: number;
}

function interpolateWaypoints(minute: number, waypoints: Waypoint[]): { target: number; vol: number } {
  const first = waypoints[0]!;
  if (minute <= first.minute) return { target: first.price, vol: first.volatility };
  for (let i = 1; i < waypoints.length; i++) {
    const prev = waypoints[i - 1]!;
    const next = waypoints[i]!;
    if (minute <= next.minute) {
      const t = (minute - prev.minute) / Math.max(1, next.minute - prev.minute);
      return {
        target: prev.price + (next.price - prev.price) * t,
        vol: prev.volatility + (next.volatility - prev.volatility) * t,
      };
    }
  }
  const last = waypoints[waypoints.length - 1]!;
  return { target: last.price, vol: last.volatility };
}

function buildSeries(timeframe: ChartTimeframe): ChartDataset {
  const step = timeframe === "15m" ? 15 : 2;
  const rand = createRng(timeframe === "15m" ? 20261130 : 20261132);
  const candles: Candle[] = [];

  // Warmup bars (220 bars prior to today's premarket) so 200 EMA is genuine and smooth
  const warmupCount = 220;
  let price = 513.2;
  const priorDayStartMinute = 4 * 60;
  const priorDayEndMinute = 20 * 60;

  // Prior day waypoints to establish realistic PDH (~515.40) and PDL (~510.15)
  const priorWaypoints: Waypoint[] = [
    { minute: 240, price: 510.8, volatility: 0.35 },
    { minute: 570, price: 511.6, volatility: 0.45 },
    { minute: 660, price: 510.4, volatility: 0.65 },
    { minute: 780, price: 513.9, volatility: 0.6 },
    { minute: 885, price: 515.15, volatility: 0.55 },
    { minute: 960, price: 513.85, volatility: 0.45 },
    { minute: 1200, price: 513.6, volatility: 0.25 },
  ];

  // Earlier warmup before prior day
  for (let i = warmupCount; i > 0; i--) {
    const drift = (513.8 - price) * 0.04 + (rand() - 0.48) * 0.55;
    const open = price;
    const close = Number((open + drift).toFixed(2));
    const wickUp = Number((0.12 + rand() * 0.38).toFixed(2));
    const wickDown = Number((0.12 + rand() * 0.38).toFixed(2));
    candles.push({
      time: -1440 * 2 - i * step,
      label: formatET(960 - i * step),
      dayOffset: -2,
      session: "regular",
      open,
      high: Number((Math.max(open, close) + wickUp).toFixed(2)),
      low: Number((Math.min(open, close) - wickDown).toFixed(2)),
      close,
      volume: Math.round(280000 + rand() * 420000),
    });
    price = close;
  }

  // Prior day full session
  let pdh = -Infinity;
  let pdl = Infinity;
  for (let m = priorDayStartMinute; m < priorDayEndMinute; m += step) {
    const { target, vol } = interpolateWaypoints(m, priorWaypoints);
    const open = price;
    const pull = (target - open) * (timeframe === "15m" ? 0.55 : 0.22);
    const noise = (rand() - 0.5) * vol * (timeframe === "15m" ? 1.15 : 0.55);
    const close = Number((open + pull + noise).toFixed(2));
    const body = Math.abs(close - open);
    const wickUp = Number((Math.max(0.08, body * 0.35 + rand() * vol * 0.45)).toFixed(2));
    const wickDown = Number((Math.max(0.08, body * 0.35 + rand() * vol * 0.45)).toFixed(2));
    const high = Number((Math.max(open, close) + wickUp).toFixed(2));
    const low = Number((Math.min(open, close) - wickDown).toFixed(2));
    const session = classifySession(m);
    if (session === "regular") {
      if (high > pdh) pdh = high;
      if (low < pdl) pdl = low;
    }
    candles.push({
      time: m - 1440,
      label: formatET(m),
      dayOffset: -1,
      session,
      open,
      high,
      low,
      close,
      volume: Math.round((session === "regular" ? 650000 : 120000) * (0.6 + rand())),
    });
    price = close;
  }

  const todayStartIdx = candles.length;

  // Today's QQQ intraday waypoints:
  // Premarket (04:00-09:30): ranges between ~513.30 (PML) and ~515.10 (PMH)
  // Regular (09:30-16:00): opening dip to support (~513.95), rally past PMH & PDH to resistance (~517.85),
  // pullback to 13/48 EMA & support (~515.65), strong continuation break toward ~517.55
  // After-hours (16:00-17:30): tight consolidation around ~517.45
  const todayWaypoints: Waypoint[] = [
    { minute: 240, price: 513.75, volatility: 0.28 },
    { minute: 390, price: 514.85, volatility: 0.32 },
    { minute: 480, price: 513.55, volatility: 0.34 },
    { minute: 555, price: 514.45, volatility: 0.35 },
    { minute: 570, price: 514.65, volatility: 0.72 }, // 09:30 ET open
    { minute: 600, price: 513.95, volatility: 0.78 }, // opening shakeout
    { minute: 645, price: 515.85, volatility: 0.74 }, // PMH + PDH breakout
    { minute: 705, price: 517.55, volatility: 0.68 }, // morning high (forms resistance zone)
    { minute: 780, price: 515.75, volatility: 0.64 }, // midday pullback (forms support zone)
    { minute: 840, price: 516.65, volatility: 0.62 },
    { minute: 900, price: 517.15, volatility: 0.65 },
    { minute: 945, price: 517.62, volatility: 0.58 },
    { minute: 960, price: 517.48, volatility: 0.36 }, // 16:00 ET close
    { minute: 1050, price: 517.58, volatility: 0.22 }, // after-hours
  ];

  const todayEndMinute = timeframe === "15m" ? 1050 : 980;
  let pmh = -Infinity;
  let pml = Infinity;

  for (let m = 240; m <= todayEndMinute; m += step) {
    const { target, vol } = interpolateWaypoints(m, todayWaypoints);
    const open = price;
    const pull = (target - open) * (timeframe === "15m" ? 0.68 : 0.34);
    const impulse = (rand() - 0.49) * vol * (timeframe === "15m" ? 1.15 : 0.52);
    const close = Number((open + pull + impulse).toFixed(2));
    const body = Math.abs(close - open);
    const wickScale = timeframe === "15m" ? 0.42 : 0.28;
    const wickUp = Number((Math.max(0.06, body * 0.3 + rand() * vol * wickScale)).toFixed(2));
    const wickDown = Number((Math.max(0.06, body * 0.3 + rand() * vol * wickScale)).toFixed(2));
    const high = Number((Math.max(open, close) + wickUp).toFixed(2));
    const low = Number((Math.min(open, close) - wickDown).toFixed(2));
    const session = classifySession(m);
    if (session === "premarket") {
      if (high > pmh) pmh = high;
      if (low < pml) pml = low;
    }
    candles.push({
      time: m,
      label: formatET(m),
      dayOffset: 0,
      session,
      open,
      high,
      low,
      close,
      volume: Math.round((session === "regular" ? 920000 : 160000) * (0.65 + rand())),
    });
    price = close;
  }

  const closes = candles.map((c) => c.close);
  const emas: EmaSeries = {
    ema13: calculateEma(closes, 13),
    ema48: calculateEma(closes, 48),
    ema200: calculateEma(closes, 200),
  };

  // Identify resistance formation bar (highest regular-session high before 13:00 ET)
  let resIdx = todayStartIdx;
  let resHigh = -Infinity;
  let supIdx = todayStartIdx;
  let supLow = Infinity;
  for (let i = todayStartIdx; i < candles.length; i++) {
    const c = candles[i]!;
    if (c.session === "regular" && c.time >= 660 && c.time <= 750 && c.high > resHigh) {
      resHigh = c.high;
      resIdx = i;
    }
    if (c.session === "regular" && c.time >= 750 && c.time <= 830 && c.low < supLow) {
      supLow = c.low;
      supIdx = i;
    }
  }

  const resBand = timeframe === "15m" ? 0.38 : 0.24;
  const supBand = timeframe === "15m" ? 0.38 : 0.24;
  const pdBand = timeframe === "15m" ? 0.28 : 0.2;

  // Default visible window:
  // 15m: shows today's full premarket (tan), regular session (blue-grey) with 09:30 divider, and after-hours (grey)
  // 2m: shows focused active regular-session + late premarket window (~72 bars) with thick long candles
  const defaultEndIndex = candles.length - 1;
  const defaultStartIndex =
    timeframe === "15m"
      ? Math.max(0, todayStartIdx)
      : Math.max(todayStartIdx, candles.length - 78);

  return {
    ticker: "QQQ",
    timeframe,
    title: timeframe === "15m" ? "QQQ · 15m Breaks" : "QQQ · 2m Entries",
    subtitle:
      timeframe === "15m"
        ? "Invesco QQQ Trust · 15m · NASDAQ"
        : "Invesco QQQ Trust · 2m · NASDAQ",
    candles,
    emas,
    pmh: Number(pmh.toFixed(2)),
    pml: Number(pml.toFixed(2)),
    pdh: Number(pdh.toFixed(2)),
    pdl: Number(pdl.toFixed(2)),
    pdhZone: {
      id: "pdh-zone",
      label: "PDH",
      startIndex: Math.max(0, todayStartIdx - 4),
      top: Number(pdh.toFixed(2)),
      bottom: Number((pdh - pdBand).toFixed(2)),
      kind: "pdh",
    },
    pdlZone: {
      id: "pdl-zone",
      label: "PDL",
      startIndex: Math.max(0, todayStartIdx - 4),
      top: Number((pdl + pdBand).toFixed(2)),
      bottom: Number(pdl.toFixed(2)),
      kind: "pdl",
    },
    resistanceZone: {
      id: "resistance-zone",
      label: "Resistance",
      startIndex: resIdx,
      top: Number(resHigh.toFixed(2)),
      bottom: Number((resHigh - resBand).toFixed(2)),
      kind: "resistance",
    },
    supportZone: {
      id: "support-zone",
      label: "Support",
      startIndex: supIdx,
      top: Number((supLow + supBand).toFixed(2)),
      bottom: Number(supLow.toFixed(2)),
      kind: "support",
    },
    defaultStartIndex,
    defaultEndIndex,
  };
}

const datasetCache: Partial<Record<ChartTimeframe, ChartDataset>> = {};

export function getQqqDataset(timeframe: ChartTimeframe): ChartDataset {
  const existing = datasetCache[timeframe];
  if (existing) return existing;
  const created = buildSeries(timeframe);
  datasetCache[timeframe] = created;
  return created;
}