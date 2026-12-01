# src/lib/potter

- `engine.ts` holds the PotterBox rules; every threshold is a named value in `config.ts` (tested by `src/test/potter.test.ts`). Why: the strategy must stay tunable in one place.
- Signals read closed candles only; the single exception is the 24H candle from 15:30 ET (`eodStartMin`). Why: no lookahead.
- Data: the Yahoo route's `potter-h` (1y hourly) and `potter-m` (1mo 5-minute) ranges, always with extended hours, cleaned by `cleanBars`, kept in memory ten minutes (`data.ts`). Why: the strategy needs premarket/after-hours bars, the raw feed has stray prints, and repeat scans must not hammer Yahoo.
- Scanner only: never add order placement, position sizing or a loss limit. Why: the user's strategy sheet forbids them.
- The watchlist is `POTTER_ALL` (`watchlist.ts`, a copy of the dashboard's stocks-only `ALL_SYMBOLS`, kept equal by a test) plus the user's manual tickers. Why: the user wants Potter to scan the All list.
- The page offers only the timeframes in `TF_CHOICES`, scans `HOURLY_TFS` from the hourly feed (plus Monthly from its own feed) (the route slims `potter-*` feeds to time + OHLC) and switches timeframe without a new download. Why: one request per ticker keeps a scan of the whole list fast and light on Yahoo.
- Filters: "Fired · all timeframes" lists `firedByTicker` groups across all `TF_CHOICES`, ignoring the timeframe switch; the others (`signalsOn`: fired / ready / watch / all) cover the picked timeframe and never overlap; the UI says "Fired" for `TRIGGERED` and has no combined filter; cards and table rows are paged (`CARDS_STEP`, `ROWS_STEP`). Why: the user wants every fired chart at once, and long lists must stay quick on phones.
- A box needs `minContactsPerSide` bounces on each line; `Structure.contacts` carries them and `BoxChart` numbers each one. Why: the user must see the bounces that made the box.
- Monthly (`M`) is scanned from the route's `potter-mo` feed (20 years of exchange monthly bars) passed to `scanTicker` as `monthly`; the hourly feed only reaches a year. Why: the user asked for a Monthly timeframe.
- Fired cards and pills take a fixed colour per timeframe (`TF_TONE` / `--tf-*`: Monthly gold, Weekly purple, 24H black, 12H blue, 4H green, 2H red); direction is spelled out with ▲/▼. Why: the user picked these colours.

