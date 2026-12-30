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
  readyPct: 0.0025,
  /** An 8 EMA pullback counts as a tap once a wick comes within this share of price of the line (Dec 17: was a touch only;
   *  QQQ's 10:40 pullback turned 0.09% above the line and the call came at 12:25. A five-session replay of 117 stocks:
   *  first entries reaching Target 1 before the stop 39% to 42%, median entry ten minutes earlier). `readyPct` stays wider, so Get ready comes first. */
  tapPct: 0.0015,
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
  /** Morning list: what makes a stock one to trade or to watch before the bell, and how it is scored (0–100). */
  pick: {
    /** Premarket must have printed in at least this many 5-minute slots, or the gap is not trusted. */
    minPmBars: 3,
    /** Share of the premarket range a watch pick must still hold on its own side (0.5 = the outer half). */
    holdMin: 0.5,
    /** Watch: still inside yesterday's range, but within this percent of the high or low it is gapping toward... */
    nearPct: 1,
    /** ...with a gap of at least this percent, or with premarket already having traded through that high or low. */
    watchGapMin: 0.25,
    /** Score: percent beyond yesterday's high or low, gap percent and premarket slots that earn full marks, and each part's weight. */
    thruCap: 3,
    gapCap: 6,
    activeBars: 48,
    wThru: 30,
    wGap: 25,
    wHold: 20,
    wActive: 25,
  },
  /** Every stock that qualifies is listed, this many per page; this many stocks join the board by themselves (see `boardOf`). */
  picksPerPage: 10,
  boardCount: 110,
  /** The board's pre-check (`board.ts`): an entry it sees on the scan's closes keeps its stock on the board for this many minutes. */
  board: { freshMin: 45 },
  /** Bullish / bearish through the day: this many per side get exact levels and are listed, this many per page. */
  moverVerify: 20,
  /** Live setups: the 8 EMA needs this many finished 10-minute closes (premarket included); rows per page. */
  live: { minCandles: 8, perPage: 10 },
  /** Ripe now: a gapper beyond both levels whose 10-minute close sits at most this percent across the 8 EMA is a pullback in progress (TAP). */
  ripe: { tapPct: 0.5 },
  /** Shortlist score floor (also the banner floor); clean near-EMA pullbacks holding both levels can qualify without gap/index bonuses. Premarket uses `minScorePre`. The list keeps the `max` strongest matches (the user's cap), with this many rows per page. */
  best: { rows: 2, calloutsPerPage: 4, nearEmaPct: 0.5, minScore: 4, minScorePre: 2, max: 6,
    /** A stock passing every gate but extended from its pullback is still listed (as "wait for the pullback") once it has moved this percent its way on the day. */
    runnerMinPct: 3 },
  /** "What to trade today" lanes: an open entry is still enterable for this many minutes and until price has covered this percent of the way from entry to Target 1; past either it is "too late to chase". Each lane shows this many rows. */
  /** Lanes: an entry is "Enter now" for `freshMin` minutes while the price is under `chasePct` percent of the way to Target 1; the first
   *  `maxEntries` entries a day each way count (a later one is "again"); Get ready needs `minRoomPct` percent of room to Target 1.
   *  Replay, 179 tickers x 4 sessions (Dec 2026): Target 1 first on 39% of first entries, 35% of second, 10% of third; an open entry
   *  30-60 minutes old and still near its entry ended as well (34%) as a newer one (35%), 60+ minutes did not (15%);
   *  early (one level) entries 38%. With core first entries only, Enter now was empty 57% of the session. */
  call: { freshMin: 60, chasePct: 35, maxEntries: 2, minRoomPct: 0.15, perLane: 4, lateShown: 8,
    /** Enter now / Get ready list a ticker's first entry of the day its way only (a later one is a re-entry of a move already made), and nothing from this minute on (15:45 ET): too little session left to work a trade. */
    lastEntryMin: 945 },
  /** Tracking of what the lanes called live against what the rules fired that day. A live call counts for a fired entry when
   *  the entry it showed is within `matchMin` minutes of it; an entry fired while the page was closed (no watching time within
   *  `watchMin` minutes after it) is set aside, not counted as missed; `beatSec` is how often the open page reports in, and a
   *  silence longer than `gapSec` starts a new watching stretch. */
  track: { matchMin: 10, watchMin: 10, beatSec: 60, gapSec: 180, days: 10 },
  /** Early setups: a trend caught on its first broken level (the premarket high or low), before yesterday's level goes too.
   *  The scan lists a first-level trend once it has moved at least `minMovePct` percent its way since the open. A heads-up (still in the middle) needs this many straight 10-minute
   *  closes across the 8 EMA after the day's high or low came within `testPct` percent of the level behind it, and is
   *  listed only within `reachPct` percent of the level it has to break. */
  early: { minMovePct: 0.3, closes: 2, testPct: 0.1, reachPct: 2 },
  /** Trend read (`trend.ts`): five checks beside every lane row, counted, never a gate. Yesterday closed in the outer `closeShare`
   *  of its range, the open gapped `gapAtr` of a 14-day average range, opening volume (first `volMin` minutes) `rvol` times the
   *  feed's earlier sessions (`volDays` needed), price on its side of the day's open, and of VWAP. `strong` / `good` are the counts
   *  for those words; an entry against the day's open or VWAP is "against". Replay numbers: see `src/lib/elly/AGENTS.md`. */
  trend: { closeShare: 0.75, gapAtr: 0.5, rvol: 1.2, volMin: 30, volDays: 2, atrDays: 14, strong: 4, good: 3 },
  moversPerPage: 5,
} as const;

export type LevelSet = "ALL4" | "EITHER" | "PD_ONLY";
export type ScaleOut = "HALF" | "TWO_THIRDS" | "THIRDS";
export type Mode = "STANDARD" | "SCALP" | "ZERO_DTE";
export type Gates = { threeTrade: boolean; dailyLoss: boolean; giveBack: boolean; ruleOfThrees: boolean; indexSanity: boolean; riskReward: boolean;
  /** Extra from the earlier sheet: no 8 EMA entries 14:00–15:00. Not in the core rules, so off. */
  afternoonEmaBan: boolean };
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
  /** The early pass: the first broken level alone opens the gate (yesterday's level may still hold, so the
   *  inside-day gate is off). A second reading beside the core rules, never the page's main signal. */
  early: boolean;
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
  gates: { threeTrade: true, dailyLoss: true, giveBack: true, ruleOfThrees: false, indexSanity: false, riskReward: false, afternoonEmaBan: false },
  noTradeDay: false,
  threeMinute: false,
  sound: true,
  early: false,
};
/** The core rules with the early pass on. */
export const EARLY_SETTINGS: Settings = { ...DEFAULT_SETTINGS, early: true };
