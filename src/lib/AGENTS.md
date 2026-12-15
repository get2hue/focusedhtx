# src/lib

- `LevelsChart` zoom/pan uses `src/lib/chart-view.ts` (mirror of the dashboard's CHART_VIEW block, both run by `src/test/chart-view.test.ts`); it starts locked and only narrows today's slots. Why: zoom on request without leaving today's candles.
- Unlocked, `LevelsChart`'s price scale (the right strip, `data-testid="price-scale"`) stretches the candles' height by drag or wheel (`stretchRange` / `clampStretch` in `chart-view.ts`); lock, Reset, double-click or a new ticker returns it to 1. Why: the user adjusts chart height from the scale, as on a trading desk.
- FoELYDPot (`_authenticated/foelydpot.tsx`, `src/lib/trio.ts`, `TrioChart`, tested by `src/test/trio.test.ts`) shows one ticker on Focused, EllyD and Potter charts built from 5-minute bars; candle-size choices and defaults live in `TRIO`; display only, levels, entries and boxes come from the engines (EllyD rules always read 10-minute candles). Why: the user compares the three reads side by side.
