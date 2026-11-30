// Every PotterBox rule is a named number here, so the strategy can be tuned in one place.
export const POTTER_CONFIG = {
  atrPeriod: 14,
  /** A wave ends when price reverses by this many ATRs (consecutive candles pressing a line = one contact). */
  swingAtr: 1.25,
  /** Contacts within this many ATRs of each other share one boundary. */
  contactAtr: 0.75,
  /** ...or within this share of the box height, whichever is larger. */
  contactHeightPct: 0.25,
  /** Waves needed at BOTH boundaries before a structure is a box rather than a range. */
  minContactsPerSide: 2,
  standardContacts: 3,
  exhaustedContacts: 4,
  /** A close must clear a line by this many ATRs to count as through it. */
  breakAtr: 0.1,
  /** Price within this many ATRs of a trigger line is READY. */
  readyAtr: 0.35,
  /** A trigger stays actionable for this many closed candles. */
  freshBars: 2,
  /** Average wick beyond the body (in ATRs) above which a box is DIRTY. */
  cleanWickAtr: 0.35,
  /** Room (in ATRs) needed past the box before the next structure, or it is the blender. */
  minRoomAtr: 1,
  /** Smallest risk (in ATRs) used for reward:risk, so a trigger on the line is not divided by zero. */
  minRiskAtr: 0.25,
  minRewardRisk: 2,
  /** Two boxes are the same box when both boundaries differ by less than this share of the height. */
  sameBoxPct: 0.2,
  expiryBufferWeeks: 1,
  bearExtraWeeks: 1,
  minSwingDays: 25,
  lookbackBars: 220,
  /** Minutes after midnight ET when the 24H candle may be read as closing (15:30). */
  eodStartMin: 15 * 60 + 30,
  defaultWatchlist: ["SPY", "QQQ", "IWM", "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA"],
};
export type PotterConfig = typeof POTTER_CONFIG;
