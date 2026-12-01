// Every LE Model (EllyD) rule is a named value here, so the strategy can be tuned in one place.
export const ELLY_CONFIG = {
  emaFast: 8,
  emaSlow: 20,
  /** Drawn on the chart only, never a trigger. */
  emaMid: 21,
  /** Levels are areas: the band around a level is the larger of these two (dollars, share of price). */
  tolMin: 0.03,
  tolPct: 0.0004,
  /** Price this far (share of price) beyond the 8 EMA counts as "extended" before an EMA tap. */
  extendPct: 0.001,
  /** Price within this share of a broken level or the 8 EMA is "pulling back" (READY). */
  readyPct: 0.0015,
  /** A tap stays usable for this many 5-minute steps. */
  tapSteps: 3,
  /** Giant-wick veto: candle this many average ranges tall with a wick taking this share of it. */
  giantRangeMult: 2.5,
  giantWickShare: 0.6,
  rangeLookback: 10,
  /** Short EMA tap: the rejection wick must be this share of the 10-minute candle. */
  rejectWickShare: 0.3,
  /** Times in minutes after midnight, New York. */
  pmStart: 240,
  open: 570,
  close: 960,
  noEntryBefore: 580,
  primaryEnd: 720,
  emaBanFrom: 840,
  emaBanTo: 900,
  zeroDteEnd: 750,
  threeMinBreakEnd: 600,
  threeMinEntryEnd: 630,
  rrMin: 1,
  rrMinScalp: 2,
  dailyLossPct: 5,
  giveBackPct: 40,
  stopOutsPerSymbol: 2,
  /** A trigger is announced only while it is this fresh. */
  freshSec: 600,
  /** ZERO_DTE mode trades these only. */
  indices: ["SPY", "QQQ", "IWM", "DIA"],
  /** Premarket gappers: a gap counts as strong from this percent, and this many show per page. */
  gapMinPct: 1,
  gapsPerPage: 5,
  /** Morning trade list: this many of the strongest candidates get their exact levels checked, and this many make the list. */
  pickVerify: 24,
  pickCount: 10,
} as const;

export type LevelSet = "ALL4" | "EITHER" | "PD_ONLY";
export type ScaleOut = "HALF" | "TWO_THIRDS" | "THIRDS";
export type Mode = "STANDARD" | "SCALP" | "ZERO_DTE";
export type Gates = { threeTrade: boolean; dailyLoss: boolean; giveBack: boolean; ruleOfThrees: boolean; indexSanity: boolean; riskReward: boolean };
export type Settings = {
  levelSet: LevelSet;
  scaleOut: ScaleOut;
  mode: Mode;
  tango: boolean;
  earlyStack: boolean;
  /** Most the 8 EMA may sit from a retested level, as a percent of price (his gauge: about $0.20 on a $600 stock). */
  emaMaxDistPct: number;
  accountSize: number;
  gates: Gates;
  /** FOMC / CPI day or holiday week: no signals at all. */
  noTradeDay: boolean;
  /** The open-only 3-minute entry, an extra beyond the two core entries (L and E). */
  threeMinute: boolean;
  sound: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  levelSet: "ALL4",
  scaleOut: "HALF",
  mode: "STANDARD",
  tango: false,
  earlyStack: false,
  emaMaxDistPct: 0.035,
  accountSize: 5000,
  // Core rules only by default: the extra filters are switched on in Settings.
  gates: { threeTrade: true, dailyLoss: true, giveBack: true, ruleOfThrees: false, indexSanity: false, riskReward: false },
  noTradeDay: false,
  threeMinute: false,
  sound: true,
};
