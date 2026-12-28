// Every MattyDayTrades rule is a named number here, so the strategy can be tuned in one place.
export const MATTY_CONFIG = {
  atrPeriod: 14,
  /** Only 4H and higher setups. No Gap Fill, 15m or 1H choices; Get Money confirms on the 4H close. */
  setupTfs: ["M", "W", "D", "4H"] as readonly ("M" | "W" | "D" | "4H" | "1H" | "15m")[],
  /** Candles on each side that a high/low must beat to count as a prior high/low. */
  pivotSpan: 2,
  /** Prior highs/lows within this many ATRs of each other are one level zone. */
  zoneAtr: 0.5,
  /** Touches a zone needs to be trade-grade (major). Fewer = minor, context only. */
  majorTouches: 3,
  /** Closed candles read per timeframe when drawing levels. */
  levelLookback: { M: 60, W: 104, D: 250, "4H": 250, "1H": 300 },
  /** Thin price action: a daily candle this many ATRs tall, mostly body, that few other candles sit inside. */
  thinRangeAtr: 1.8,
  thinBodyPct: 0.7,
  thinMaxBarsInside: 2,
  thinLookback: 120,
  /** Box: candles in the range, most ATRs tall it may be, tests needed per side, how near an edge counts as a test. */
  boxMinBars: 15,
  boxMaxBars: 60,
  boxMaxAtr: 4,
  /** Sideways check: each third of the box must be centred within this share of its height from the middle. */
  boxDriftPct: 0.2,
  boxMinTests: 3,
  boxTouchPct: 0.15,
  /** A trigger stays actionable for this many closed candles. */
  freshBars: 3,
  /** Price within this many ATRs of a trigger is READY. */
  readyAtr: 0.25,
  /** Gap fill: smallest gap (percent of yesterday's close), sessions looked back for an unfilled gap. */
  gapMinPct: 1,
  gapLookbackDays: 3,
  gapReadyAtr: 0.15,
  /** Get Money: the impulse candle must be this many ATRs and this many median ranges tall, mostly body. */
  impulseAtrMult: 2.5,
  impulseMedianMult: 2.5,
  impulseMedianLookback: 20,
  impulseBodyPct: 0.5,
  /** Candles back an impulse may be, per timeframe. */
  impulseLookback: { M: 3, W: 4, D: 10 },
  /** A burst impulse: up to this many candles in a row the same way, together this many ATRs tall. */
  impulseBurstBars: 3,
  impulseBurstAtr: 4,
  trappedLookbackDays: 120,
  /** Touches a trapped level inside the impulse needs; more touches rank it higher, three is not required. */
  trappedMinTouches: 2,
  /** Blind Man: how far (5-minute ATRs) a wick must pass the zone, how many 5-minute candles it may stay beyond, stop buffer. */
  sweepAtr: 0.1,
  sweepMaxBars: 6,
  sweepStopAtr: 0.1,
  /** A retest or FVG entry must come within this many 5-minute candles of the snap-back close. */
  sweepEntryBars: 12,
  /** A Blind Man entry older than this many 5-minute candles is not shown as fired: do not chase (replay: fresher entries reached Target 1 more often). */
  blindFreshBars: 3,
  /** A major level within this many daily ATRs of price is on Blind Man watch. */
  blindWatchAtr: 0.5,
  /** The 5-minute feed (sweeps are read from it) is downloaded once a major level is within this many daily ATRs: wider than the watch radius, so the candles are there before price arrives. */
  blindFetchAtr: 1.5,
  /** Premium stops, shown as text: option prices are not available here. */
  premiumStopSwing: "-25%",
  premiumStopDay: "-18% to -20%",
  /** Options flow filter (ranking only). */
  flowPremium: 100_000,
  flowPremiumFloor: 50_000,
  flowMaxDte: 30,
  /** SPX gamma stack example threshold; unused until a gamma provider is connected. */
  gammaStack: 1_500_000_000,
  chartBars: 90,
  /** Contract length for the banner: the trading days Target 1 is away at the usual daily range, times `cushion`, never under the setup timeframe's floor nor over `maxDays` (calendar days to expiry). */
  contract: { cushion: 3, maxDays: 60, minDays: { "5m": 2, "15m": 3, "1H": 5, "4H": 7, D: 14, W: 30, M: 60 } },
};
export type MattyConfig = typeof MATTY_CONFIG;
