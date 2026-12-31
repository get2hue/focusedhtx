// Every PotterBox rule is a named number here, so the strategy can be tuned in one place.
export const POTTER_CONFIG = {
  atrPeriod: 14,
  /** A wave ends when price reverses by this many ATRs (consecutive candles pressing a line = one contact). */
  swingAtr: 0.6,
  /** The market-direction read keeps its own, coarser waves. */
  regimeSwingAtr: 0.85,
  /** Contacts within this many ATRs of each other share one boundary. */
  contactAtr: 0.8,
  /** ...or within this share of the box height, whichever is larger. */
  contactHeightPct: 0.25,
  /** A line starts on one of this many first waves on its side (the pair with the most bounces wins). */
  anchorSwings: 2,
  /** The same candles are also read with these wave sizes, so smaller and larger boxes are found too. */
  /** Dec 20: catch tighter post-impulse consolidations with an extra 0.25 wave scale and `contactAtr` 0.8; `minRoomAtr` 0.5 allows nearer real targets. Five-session replay, 43 stocks: 21.5 to 28.5 tickers with setups per scan; 338 to 550 entries. Replay outcomes are not a win-rate claim. */
  swingScales: [0.6, 0.4, 0.9, 0.25] as readonly number[],
  /** Live boxes near price read per timeframe; the one with a setup (Fired, then Ready, then Watch) is shown. */
  boxCandidates: 4,
  /** The empty space a box targets is the most recent clear one-way move in front of it, not the biggest. */
  recentSpace: true,
  /** ...and untouched: once price has traded back into more than this share of it, it is no longer the target. */
  spaceFilledPct: 0.5,
  /** A box with no untouched empty space beyond a wall is not a setup (Dec 14 spec: "the space must be untouched to qualify"). */
  requireUntouchedSpace: true,
  /** Share of the position taken off at Target 1. The playbook says 50-70%; 60 is this page's choice inside it. */
  trimPct: 60,
  /** Every wave is tried as the start of a box, not only the wave after the last structure. */
  everyStart: true,
  /** Bounces needed at BOTH boundaries before a structure is a box rather than a range (playbook: two-to-three per side passes; three is "standard issue", see `standardContacts`). */
  minContactsPerSide: 2,
  /** Dec 22 user choice: fresh post-impulse consolidations may list before two bounces on these sizes only. Duration, space and entry confirmation still apply. */
  earlyBoxTfs: ["15m", "30m", "45m"] as readonly string[],
  /** A wick that reaches the line counts as a bounce even when the candle body stops short of it. */
  wickContacts: true,
  /** Waves in a row that turn in mid-box, short of a line, that a box may sit through before the next bounce; more ends it. */
  maxMisses: 2,
  /** Bounces each line needs before a mid-box turn may be sat through. */
  missAfterContacts: 2,
  /** ...and the most such waves in one box. */
  maxMissesPerBox: 3,
  /** A box that price is still at is read before a newer, looser range or void; "any" = the newest live box within reach, wherever the range sits. */
  preferBox: "any" as boolean | "any",
  /** The sequence is impulse, empty space, consolidation, then the move: bounces with no impulse in front of them are a range, not a box (the user's rule). */
  requireImpulse: true,
  /** An impulse leading into a box is a move of at least this many ATRs... */
  impulseAtr: 2,
  /** ...made in at most this many candles... */
  impulseBars: 8,
  /** Candles against the impulse may give back at most this share of it; more and it is not a clear one-way move. */
  impulseOpposePct: 0.2,
  /** The part of the impulse outside the box, the empty space, is at least this many box heights. */
  minSpaceHeights: 0.5,
  /** A consolidation spans at least this many candles from its first bounce to its last. */
  minBoxBars: 6,
  /** ...except on the swing charts, where the playbook names the length: "on the 24H he likes 3-4 days of consolidation", "a weekly box can take 3-4 weeks to form". */
  minBoxBarsByTf: { W: 3, "24H": 3 } as Readonly<Record<string, number>>,
  /** The playbook's home charts for a swing ("swings charted on 24H / Weekly"; Potter: "weekly, then 24H, then down"). They lead the page and carry the end-of-day read. */
  swingTfs: ["W", "24H"] as readonly string[],
  /**
   * The playbook's swing entry: "a 24-hour candle body closure, which will be at the end of the day" (Put Brothers), "the 24-hour candle
   * serves as the signal" (Potter). A swing box whose 24H candle is outside the wall facing the untouched space is listed apart from
   * Fired / Ready / Watch (`ScanResult.swing`), so Fired stays the user's one-hour rule.
   */
  dailyCloseEntries: true,
  /** Off: that span runs from the first bounce to the last. On: from the end of the impulse to the last candle inside the box before it broke, so a tight consolidation with few waves still counts (the Potter page and Combined's Potter chart share it). */
  spanFromImpulse: true as boolean,
  /** ...and ending within this many candles before the first bounce. */
  impulseLookback: 20,
  /** Dec 21 (the user's SPY 30m box): each timeframe's box is the whole consolidation after the clear move (`latestConsolidation`), wall on the edge of the untouched space, far wall on the outermost body since; boxes found inside it are dropped. Off: only the bounce walk picks the box. */
  wholeConsolidation: true as boolean,
  /** ...and a later move smaller than this share of the empty space behind a consolidation is part of that consolidation, not the start of a new box (SPY 30m: a 4.5-point drift inside the box in front of an 8.6-point space). */
  subMovePct: 0.67,
  /** `latestConsolidation`: the newest clear move is looked for within this many candles of the newest one... */
  latestLookback: 60,
  /** ...and at most this many moves back when the newest has no consolidation after it yet. */
  latestTries: 6,
  standardContacts: 3,
  exhaustedContacts: 4,
  /** A close must clear a line by this many ATRs to count as through it. */
  breakAtr: 0.1,
  /** The Box map's own reach around a line (display only): kept at half an ATR so widening `readyAtr` does not empty the cost-basis groups. */
  mapNearAtr: 0.5,
  /** Price within this many ATRs of a trigger line is READY. */
  readyAtr: 1,
  /** Extra room behind the stop in ATRs. 0 = the stop is the wall itself (a close back inside the box), as the Dec 14 spec states. Structure only, never a percentage. */
  stopRoomAtr: 0,
  /** Retest entry: after a break, price comes back to the wall and a 1H candle tags it and closes back outside. */
  retestEntries: true,
  /** Early entries: a 1H candle wicks through the floor (or top) and its body closes back inside the box. Off since Dec 16 (see `wallEntriesOnly`). */
  earlyEntries: false,
  /**
   * Dec 16 playbook ("big move, empty space, consolidation in a box, mark call levels and put levels, enter when it confirms by firing"):
   * the box top is the call level and the floor the put level, and a setup is a 1H close out through one of them (or the retest of that
   * break). Cost basis crosses and wick entries inside the box are not setups. Why: a replay of 36 stocks over ten sessions fired 1,246
   * entries, four in five of them inside the box, and the user called the charts low quality.
   */
  wallEntriesOnly: true,
  /** ...and only toward the untouched empty space the big move left ("clear move down, take it up"): the wall on the other side is marked, never listed. */
  intoSpaceOnly: true,
  /** ...and the big move in front of a setup's box is at least this many ATRs. Dec 17: 3 to 2, with `readyAtr` 0.5 to 1 and `spaceFilledPct` 0.33 to 0.5, because the list was too short; a five-session replay of 301 stocks went from 63 to 146 tickers per scan and 95 to 218 entries a day, Target 1 first 49% to 54%. */
  setupImpulseAtr: 2,
  /** Entries need the configured closed confirming candle, never the box timeframe's own provisional signal. */
  hourlyConfirm: true,
  /** Boxes on these short timeframes require a real `fineConfirmTf` close; missing fine data never substitutes 30m or 1H. 2H and up keep 1H. Fired remains listed for the same hour. */
  fineConfirmTfs: ["15m", "30m", "45m", "1H"] as readonly string[],
  fineConfirmTf: "15m" as const,
  /** ...and it stays Fired while that close is one of this many newest closed 1H candles (the user chose 1: gone at the next hourly close). */
  hourlyFreshBars: 1,
  /** A trigger stays actionable for this many closed candles. */
  freshBars: 2,
  /** Average wick beyond the body (in ATRs) above which a box is DIRTY. */
  cleanWickAtr: 0.35,
  /** Room (in ATRs) needed past the box before the next structure, or it is the blender. */
  minRoomAtr: 0.5,
  /** Smallest risk (in ATRs) used for reward:risk, so a trigger on the line is not divided by zero. */
  minRiskAtr: 0.25,
  minRewardRisk: 2,
  /** Two boxes are the same box when both boundaries differ by less than this share of the height. */
  sameBoxPct: 0.2,
  expiryBufferWeeks: 1,
  bearExtraWeeks: 1,
  minSwingDays: 25,
  lookbackBars: 220,
  /**
   * Ordering only (`setupScore`), weighted from a replay of 461 fired entries: a close that cleared the
   * line by more than `strongCloseAtr` reached Target 1 far more often than one that barely closed through
   * it; reward:risk counts a little (a far target is hit less often); same box elsewhere barely mattered.
   */
  score: { strongCloseAtr: 0.25, strongClose: 2, standard: 1.5, clean: 1, rr: 0.5, rrCap: 3, sameBox: 0.5, sameBoxCap: 2, exhausted: 1, speculative: 2, space: 1, away: 1,
    /** Ordering only: Weekly and 24H lead ("higher-timeframe boxes govern; lower timeframes only refine"), and a lower-timeframe setup counts more with the swing setup's direction, less against it. */
    swingTf: 2, withSwing: 1, againstSwing: 1 },
  /** Display only (`entryRead`): share of the way from a fired entry to Target 1 below which it is still an entry, and above which most of the move is done. */
  entryRead: { early: 1 / 3, late: 2 / 3 },
  /** Minutes after midnight ET when the 24H candle may be read as closing (15:30). */
  eodStartMin: 15 * 60 + 30,
};
export type PotterConfig = typeof POTTER_CONFIG;
