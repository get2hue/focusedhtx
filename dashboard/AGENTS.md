# dashboard

- Mag 7 tickers load only while their tab is open, never cached in localStorage. Why: storage size.
- Tested HTML functions sit (15M_TIMER, FRESHNESS, DESPIKE, ALL_SORT, ENTRY_ENGINE, ENTRY_CARD, SELFHEAL, LINE_TONE, CHART_VIEW). Why: `src/test/*.test.ts` extract them from there.
- Symbol lists `CORE_SYMBOLS`, `MAG7_SYMBOLS`, `LIST_SYMBOLS` (split at AAPL into `ETF_LIST` and stocks-only `ALL_SYMBOLS`) must all be in `ALLOWED_SYMBOLS`. Only `PINNED_SYMBOLS` and Focus `settings.watchlist` are built up front; other cards are built lazily by `buildPanel` and paged by `layoutAll`; All shows `ALL_PER_PAGE` per page, ETFs `ETF_PER_PAGE`. Why: memory.
- `quiet` in `renderChart` strips the 2m chart (no flags, only broken levels). Why: the user found it busy.
- The self-healing check (`settingsProblems`, `diagnoseSite`, `healSummary`) sits (tested by `src/test/self-heal.test.ts`); `runSelfHeal` runs it from the 1s timer in the open page, repairs via `applyHealFixes`, and reports in `#healText` / `#healBar`. Why: a static file has no server job.
- The line chart's colour comes from `lineTone`: the first 15m break, else the day's direction. Why: the line must agree with the card's break tag.
- Focused desktop: the last `@media (min-width: 900px)` block centres `body` at a capped `max-width`. Why: full width too wide.
- All-list ties: tickers that broke on the same 15m candle are ordered by `lead` (the day's move the way they broke), never by list position. Why: list order put the Mag 7 on top every day.
- The look lives in the last block of the `<style>`: page, card, chart-inset and top-bar colours are variables (`--card`, `--chart-bg`, `--topbar-bg`, ...), the light top bar re-points the shared variables inside `.topbar`, and the canvas backgrounds in `CHART_COLORS` / `DARK_CHART_COLORS` must equal `--chart-bg`. Why: the user picked "Sage and slate" (light) and "Dusk" (dark); cards replaced the divider lines.

- The top-bar status is two `.status-line` rows of short phrases (ellipsis on wide screens, bottom-aligned with the pills). Why: user's rule — two lines, no verbiage.
- `redrawChartCanvas` measures the canvas's fractional CSS rect, observes its device-pixel content box, and scales each axis to its bitmap size at uncapped screen density. Why: integer box measurements stretch charts at fractional densities.
- Focus tab: `--side-top` (set by `alignSideColumn` from the sort bar's height) starts the side column level with the ticker cards; watchlist rows share the add form's columns. Why: user asked for aligned edges.
- Chart zoom/pan: per-ticker `zoomOn` (starts off = locked on the default view); `clampView` / `zoomView` / `panView` / `followView` (CHART_VIEW block, `src/test/chart-view.test.ts`) only narrow the default range; every default-view reset goes through `resetView`. Why: user wants zoom on request while charts never leave today's candles.
- A card's decision box carries `data-pending` (a reserved height) until its first decision is written. Why: cards jumped while prices loaded.
- Decision boxes show state, short context, and one price row without repeating prices in prose; use compact spacing within the five shared subgrid rows. Why: shorten every card while keeping chart alignment and entry/exit details.
- Keep the timeframe switch visible and fold zoom tools and the EMA legend into the levels/setup drawer; 2m charts remain taller and full-row. Why: reduce card height without removing chart controls.
- The light-only bulb beside each zoom lock toggles one versioned saved warm-card preference; migrate older preferences once, then preserve bulb choices and synchronize all bulbs and canvas backgrounds in applyAppearance. Why: all current and lazily created Focused cards must share the same appearance without resetting user choices on reload.
