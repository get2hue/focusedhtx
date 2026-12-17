# src/lib/sketch

- Sketch (`/sketch`, `_authenticated/sketch.tsx`) is the Chart Pattern Matcher brought into this site: `patterns.ts` (12 presets traced from the user's reference sheet with trendlines and breakout arrow, `resample`, `matchScore` = closing line + candle highs/lows, `historyStats`) is the one implementation behind scans, overlays and past results, tested by `src/test/sketch-patterns.test.ts`. Why: scores and overlays must agree.
- `universe.ts` is a fixed 311-ticker list in scan order; it is not `ALLOWED_SYMBOLS` and does not follow it. Why: the user asked for the 311-stock scans.
- Scans run in server functions (`scanner.functions.ts`, signed-in and role-checked) in groups of `SCAN_BATCH`; `fetchSeriesMany` reads and writes `sketch_price_cache` once per group (30 minutes). Why: per-ticker cache calls exceed the server's request budget, and Yahoo must not be hit 311 times per repeat scan.
- Saved patterns are per signed-in person (`sketch_patterns`, row rules), read from the browser in `store.ts`. Why: the original kept them by browser cookie; this site has accounts.
- The page uses the site's shared look (PageChrome top bar, `border-edge bg-card shadow-box` cards, `--chart-std` chart surfaces with the `--chart-frame` border), light and dark through `usePageTheme`. Why: the user asked for Focused's styling instead of the original's own theme.
