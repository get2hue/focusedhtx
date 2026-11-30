# src/lib/potter

- `engine.ts` holds the PotterBox rules; every threshold is a named value in `config.ts` (tested by `src/test/potter.test.ts`). Why: the strategy must stay tunable in one place.
- Signals read closed candles only; the single exception is the 24H candle from 15:30 ET (`eodStartMin`). Why: no lookahead.
- Data: the Yahoo route's `potter-h` (1y hourly) and `potter-m` (1mo 5-minute) ranges, always with extended hours, cleaned by `cleanBars`, kept in memory ten minutes (`data.ts`). Why: the strategy needs premarket/after-hours bars, the raw feed has stray prints, and repeat scans must not hammer Yahoo.
- Scanner only: never add order placement, position sizing or a loss limit. Why: the user's strategy sheet forbids them.
