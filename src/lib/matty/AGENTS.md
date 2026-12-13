# src/lib/matty

- `timeframe-filter.ts` derives choices from `TF_NAME` and treats an empty selection as All (tested). Why: filter the setup timeframe without changing signals.

- `engine.ts` holds the MattyDayTrades rules; every threshold is a named value in `config.ts` (tested by `src/test/matty.test.ts`). Why: the strategy must stay tunable in one place.
- Levels come first (`findLevels` → `mergeLevels`); every setup takes its trigger, stop and targets from levels, and `applyFlow` can only mark or list, never create a signal. Why: "levels are the strategy" in the user's sheet.
- `edgeTests` confirms a box contact only after a later candle leaves the edge band and closes toward the middle; box targets and the two-way plan use major levels only, without invented measured targets. Why: hovering candles and minor waypoints must not create trades.
- Matty ticket and card price read `plan.price` from `latestPrice`, never the last displayed chart candle; independent ticket/board disclosures start closed and leave results visible. Why: higher-timeframe charts can end at an older close, and folding must not hide matches.
- Signals read closed candles only (`closedAt`), regular session only (`regular`). Why: no lookahead.
- Get Money is a fade (impulse up → Puts); Blind Man entries come only from 5-minute candles after a wick sweep. Why: the sheet calls the reverse a failed build.
- Scanner only: never add order placement, position sizing or a loss limit. Why: the sheet forbids them.
- Options flow, gamma and the SPX module have no data provider: show them as unavailable, never invent values. Why: the sheet's rule.
- Watchlist: `POTTER_ALL` plus the user's manual tickers (`matty.extra`). Why: the user asked for the All list.
- Data: the Yahoo route's `matty-d` (2y daily) plus Potter's `potter-h`; the 5-minute `potter-m` feed is downloaded only when `needsFiveMinute` (open gap or price near a major level). Why: keep a scan of the whole list light on Yahoo.
- Every signal keeps `chartBars` candles and every card draws its chart, whatever the status (Potter too). Why: the user wants a chart under every filter, not only Fired.
- `noChase` demotes a fired signal to Watch once price has reached its Target 1; Get Money is fired only while price is still through the trapped level; a Blind Man entry is fired for `blindFreshBars` (3) five-minute candles. Why: a replay of 747 signals found fired entries with nothing left to take and stale ones doing worse.
- The page banner shows the ranking's first fired signal with `contractTerm` (`contract.ts`, tested by `src/test/matty-contract.test.ts`): Target 1's distance at the daily ATR (`plan.dayAtr`) times `contract.cushion`, floored per timeframe; an estimate from price only, never an option quote. Why: the user asked for the best setup and its days to expiry and chose "work it out per setup".
- The scan reads a batch without intraday candles first, then fetches the 5-minute feed for the stocks that need it in one request (`preloadFiveMinute`). Why: one request per stock made ~280 round trips per scan.
- `brief.ts` (tested by `src/test/matty-brief.test.ts`) is display only: `tradeBrief` reads urgency from where price stands between stop, entry and Target 1 (`BRIEF.early` / `late`), `SETUP_BET` words each setup's bet and exit; the page's ticket (`Ticket`) and every card use it. The board mirrors Potter's: Calls / Puts / All, three state tiles, setup chips with counts. Why: the user could not act on the old red banner and stacked filters.
- Standard levels come from candle bodies (`pivots(..., true)` in `findLevels`); wicks are read only for Blind Man sweeps and Get Money trapped levels. Why: the playbook says a wick alone does not set a level.
- A Get Money impulse is one giant candle or a same-direction burst (`impulseBurstBars` / `impulseBurstAtr`); trapped levels need `trappedMinTouches`, not the major count. Why: his ARM example ran two weeks, and more touches only rank a trapped level higher.
