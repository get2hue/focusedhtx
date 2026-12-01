# src/lib/elly

- `engine.ts` holds the LE Model (EllyD) rules exactly as the user's spec states them; every threshold is a named value in `config.ts` (tested by `src/test/elly.test.ts`, the spec's eight replay rules). Why: the spec forbids rules he did not state — no VWAP trigger by default, no sizing formula, no win-rate claims in the UI.
- `analyze` replays today's 5-minute bars as live steps over 10-minute candles; a level break registers at a 10-minute close, entries (L / E / 3M) fire on a later pullback at the tap. Why: no lookahead, and never an alert on the break candle.
- Data: the Yahoo route's `elly-m` (5d of 5-minute bars with premarket and volume), `elly-d` (daily) and `elly-1` (today's 1-minute bars, fetched only 09:30–10:30 ET). Why: Yahoo has no 10-, 30- or 3-minute interval, so those candles are built here.
- No option contract details anywhere (strike, expiry, premium, option volume, VIX): the plan says only Calls or Puts. Why: the user asked for them removed. There is no economic calendar either (the user flips "No-trade day").
- Premarket gappers (`gaps.ts`, tested by `src/test/elly-gaps.test.ts`) scan `GAP_UNIVERSE` through `/api/public/gappers` (Yahoo's multi-symbol feed, 20 per request, 5-minute closes only); the gap is yesterday's close to the last premarket price and stays fixed after the open. Why: one chart request per stock for the whole list is too slow and risks a Yahoo block.
- `LevelsChart` scales its price axis to the candles (only levels right beside the day's range widen it) and draws at the box's measured width. Why: far-off levels and EMAs squashed the candles flat.
- Account rules (`dayStatus`) read the trades the user logs on the page, kept in browser storage for the day. Why: the page places no trades and cannot see the account.
