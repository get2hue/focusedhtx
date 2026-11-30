<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- The dashboard is one self-contained file, `public/team2trading-dashboard.html` (inline CSS + vanilla JS), shown by `src/routes/index.tsx` in an iframe. Why: the user also downloads it as a standalone file.
- After editing that file, bump the `?v=` number on the iframe URL in `src/routes/index.tsx`. Why: the browser caches the static file.
- UI wording is derived from the strategy engine's output in `deriveDecision` / `describeAlert`; `analyzeTicker` holds the trading rules. Why: presentation changes must not alter signals.
- `deriveDecision` presents only an existing entry and its outcome; multi-card panels span five shared subgrid rows. Why: keep entry directions unambiguous and align headers, decisions, charts and controls without fixed-height clipping.
- The standalone file falls back to the published app's `/api/public/yahoo` (the `APP_ORIGIN` constant in the HTML), and that route sends open CORS headers. Why: outside the app's own address the file has no other working price source; update `APP_ORIGIN` if the published address changes.
- Built-in ticker lists mirror `ALLOWED_SYMBOLS`; Focus custom tickers use `custom=1` with bounded symbol validation on the fixed Yahoo hosts. Why: support custom watchlists without accepting arbitrary URLs.
- Focus uses `settings.watchlist` as a browser preference and the shared sorted chart grid; `ensureTicker` registers custom symbols lazily. Why: show the chosen group together without modifying built-in lists or persisting price feeds.
- Mag 7 tickers are fetched only while their tab is open and are never cached in localStorage. Why: ten 5-day minute feeds exceed browser storage and waste data.
- `secondsTo15mClose` sits between `/*15M_TIMER_START*/` and `/*15M_TIMER_END*/` markers in the HTML. Why: `src/test/candle-timer.test.ts` extracts and tests it from there.
- `freshnessOf` / `formatAge` sit between `/*FRESHNESS_START*/` and `/*FRESHNESS_END*/` markers in the HTML. Why: `src/test/freshness.test.ts` extracts and tests the per-card stale rule from there.
- Symbol lists: `CORE_SYMBOLS`, `MAG7_SYMBOLS` and `LIST_SYMBOLS` (split at AAPL into `ETF_LIST` for the ETFs tab and `ALL_SYMBOLS`, stocks only, for the All tab) in the HTML (replaces the earlier two-list rule); all must be in `ALLOWED_SYMBOLS`. Only `PINNED_SYMBOLS` (core + Mag 7) get Finnhub prices and are built up front; other cards are built lazily by `buildPanel` and paged by `layoutAll`. Why: hundreds of charts at once exhaust memory.
- Tickers outside the open tab are neither fetched nor shown in the banner/activity (`activeSymbols` / `viewSymbols`). Why: the user wants each tab to show only its own group.
- Price updates keep a compact copy (`t.slim`) and fetch `range=1d` after the first `5d` load; `range=daily` supplies the exchange's official prior-day high/low/close, which override the minute bars in `analyzeTicker`. Why: speed, and minute bars have gaps and bad prints (early-close days).
- Bar sessions follow `meta.tradingPeriods`, and `despikeBars` / `verifyAgainstExchange` sit between `/*DESPIKE_START*/` and `/*DESPIKE_END*/` (tested by `src/test/data-accuracy.test.ts`). Why: half days and stray prints corrupted PDH/PDL.
- Card ordering/filter rules (`compareByFirstBreak`, `compareCards`, `passesFilters`) sit between `/*ALL_SORT_START*/` and `/*ALL_SORT_END*/` (tested by `src/test/all-sort.test.ts`).
- The engine emits one entry per 15m break and no 48 EMA adds (`MAX_ENTRIES_PER_BREAK`, `ALLOW_48_ADDS`); the chart draws no entry, marker or failure marks at all; the card spells entries and failures out from `analysis.entries`, while `isBannerEntry` gates the banner to entry events only. Why: chart marks and non-entry banner notices confuse the user's entry decisions.
- 2m entry rules: `findEntries` between `/*ENTRY_ENGINE_START*/`/`_END*/` (tested by `src/test/entry-engine.test.ts`): closed 2m bars, one open trade per ticker, same-direction levels share an entry. Why: the user's rule sheet, minus adds.
- `MIN_REFRESH_SEC` floors `settings.refreshSec` and backoff; tab switches call `refreshAll(true)` (only missing/old tickers). Why: avoid a Yahoo ban.
- `quiet` in `renderChart` strips the 2m chart (no flags, only broken levels). Why: the user found it busy.
- Theme and chart type live in `settings.theme` / `settings.chartType`; CSS uses the `:root[data-theme="dark"]` variables and the canvas uses `CHART_COLORS` (swapped in `applyAppearance`). Why: no hard-coded colours in either theme.
- Data issues are fixed without the user: `clampToExchange` pulls today's bars inside the exchange's official day range, and a ticker that still fails `verifyAgainstExchange` is re-downloaded in full immediately. Why: the user does not want to act on data warnings.
- The self-healing check (`settingsProblems`, `diagnoseSite`, `healSummary`) sits between `/*SELFHEAL_START*/` and `/*SELFHEAL_END*/` in the HTML (tested by `src/test/self-heal.test.ts`); `runSelfHeal` runs it from the 1s timer in the open page, repairs via `applyHealFixes`, and reports in `#healText` / `#healBar`. Why: the dashboard is a static file with no server job, so it must check and repair itself in the browser.
- The line chart's colour comes from `lineTone` (between `/*LINE_TONE_START*/` and `/*LINE_TONE_END*/`, tested by `src/test/line-tone.test.ts`): it follows the first 15m break, falling back to the day's direction. Why: the line must agree with the card's break tag.
