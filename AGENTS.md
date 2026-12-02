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

- The dashboard is one self-contained file, `dashboard/team2trading-dashboard.html` (inline CSS + vanilla JS), served only by `getDashboardHtml` into a blob-URL iframe (`_authenticated/index.tsx`). Build its same-site URLs from `location.origin`. Why: `public/` skips sign-in; blob pages lack them.
- Access rules: `src/routes/AGENTS.md`.
- UI wording is derived from the strategy engine's output in `deriveDecision` / `describeAlert`; `analyzeTicker` holds the trading rules. Why: presentation changes must not alter signals.
- `deriveDecision` presents only an existing entry and its outcome; multi-card panels span five shared subgrid rows. Why: keep entry directions unambiguous and align headers, decisions, charts and controls without fixed-height clipping.
- The standalone file falls back to the published app's `/api/public/yahoo` (the `APP_ORIGIN` constant in the HTML), and that route sends open CORS headers. Why: outside the app's own address the file has no other working price source; update `APP_ORIGIN` if the published address changes.
- Built-in ticker lists mirror `ALLOWED_SYMBOLS`; Focus custom tickers use `custom=1` with bounded symbol validation on the fixed Yahoo hosts. Why: support custom watchlists without accepting arbitrary URLs.
- Focus uses `settings.watchlist` as a browser preference and the shared sorted chart grid; `ensureTicker` registers custom symbols lazily. Why: show the chosen group together without modifying built-in lists or persisting price feeds.
- Mag 7 tickers are fetched only while their tab is open and are never cached in localStorage. Why: ten 5-day minute feeds exceed browser storage and waste data.
- Tested HTML functions sit (15M_TIMER, FRESHNESS, DESPIKE, ALL_SORT, ENTRY_ENGINE, ENTRY_CARD, SELFHEAL, LINE_TONE). Why: `src/test/*.test.ts` extract them from there.
- Symbol lists `CORE_SYMBOLS`, `MAG7_SYMBOLS`, `LIST_SYMBOLS` (split at AAPL into `ETF_LIST` and stocks-only `ALL_SYMBOLS`) must all be in `ALLOWED_SYMBOLS`. Only `PINNED_SYMBOLS` and Focus `settings.watchlist` are built up front; other cards are built lazily by `buildPanel` and paged by `layoutAll`; All shows `ALL_PER_PAGE` per page, ETFs `ETF_PER_PAGE`. Why: memory.
- Tickers outside the open tab are neither fetched nor shown in the banner/activity (`activeSymbols` / `viewSymbols`). Why: user's rule.
- Price updates keep a compact copy (`t.slim`) and fetch `range=1d` after the first `5d` load; `range=daily` supplies the exchange's official prior-day high/low/close, which override the minute bars in `analyzeTicker`. Why: speed, and minute bars have gaps and bad prints (early-close days).
- Bar sessions follow `meta.tradingPeriods`, and `despikeBars` / `verifyAgainstExchange` (tested by `src/test/data-accuracy.test.ts`). Why: half days and stray prints corrupted PDH/PDL.
- The engine emits one entry per 15m break and no 48 EMA adds; the chart draws no entry, marker or failure marks at all; the card spells entries and failures out from `analysis.entries`, while `isBannerEntry` gates the banner to entry events only. Why: chart marks and non-entry banner notices confuse the user's entry decisions.
- 2m entry rules: `findEntries` (tested by `src/test/entry-engine.test.ts`): fires on the 13 EMA touch, even mid-bar; one open trade; alerts only while `isFreshEntry`. Why: closed-bar entries came late.
- An entry's target is the nearer of the next zone known at entry time (`knownTs`) and the day's high/low so far; `exitOutcome` words a 13 EMA exit as gain / break-even / failed by its result, and `stretched` (`ENTRY_STRETCH_PCT` beyond the 48 EMA) only warns in the card. Why: a replay of real entries showed later swings were being picked as targets (false "hit target"), far targets were rarely reached, and most "failed" exits were flat or gains.
- `refreshAll("live")` pulls on-screen tickers (`liveSymbols`) every `settings.liveSec`; whole lists at 15m closes. Why: no Yahoo ban.
- `quiet` in `renderChart` strips the 2m chart (no flags, only broken levels). Why: the user found it busy.
- Theme and chart type live in `settings.theme` / `settings.chartType`; CSS uses the `:root[data-theme="dark"]` variables and the canvas uses `CHART_COLORS` (swapped in `applyAppearance`). Why: no hard-coded colours in either theme.
- Data issues fix themselves: `clampToExchange` / `extendToExchange` fit today's bars to the exchange's range, a failing ticker is re-downloaded, one with no bars is set aside (`noSource`); notices are one line for 5s (`showNotice`, `BriefNotice`). Why: no piling warnings.
- The self-healing check (`settingsProblems`, `diagnoseSite`, `healSummary`) sits (tested by `src/test/self-heal.test.ts`); `runSelfHeal` runs it from the 1s timer in the open page, repairs via `applyHealFixes`, and reports in `#healText` / `#healBar`. Why: the dashboard is a static file with no server job, so it must check and repair itself in the browser.
- The line chart's colour comes from `lineTone`: the first 15m break, else the day's direction. Why: the line must agree with the card's break tag.
- Scanners: `_authenticated/{potter,matty,ellyd}.tsx` + `src/lib/{potter,matty,elly}/` (own `AGENTS.md`). Calculator: `src/lib/calculator.ts`, log in browser storage.
- Page `<select>` order Focused, Calculator, EllyD, Potter, Matty, Account; React pages share `PageChrome.tsx`. Why: iframe; one look.
- A 2m card gets `tf-2m` (full row, tall chart, whole day); one open outside Focus, on top. Why: readability.
- Borders use `--box-border` / `--divider`; selected switches `--accent`. Why: both themes.
- `chartSeries`: `+pm` candles only while the PM gappers filter is on.
