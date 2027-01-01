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
- The standalone file falls back to the published app's `/api/public/yahoo` (the `APP_ORIGIN` constant in the HTML), and that route sends open CORS headers. Why: it has no other price source there; update `APP_ORIGIN` if the address changes.
- Built-in ticker lists mirror `ALLOWED_SYMBOLS`; Focus custom tickers use `custom=1` with bounded symbol validation on the fixed Yahoo hosts. Why: support custom watchlists without accepting arbitrary URLs.
- Focus uses `settings.watchlist` as a browser preference and the shared sorted chart grid; `ensureTicker` registers custom symbols lazily. Why: show the chosen group together without modifying built-in lists or persisting price feeds.
- Tickers outside the open tab are neither fetched nor shown in the banner/activity (`activeSymbols` / `viewSymbols`). Why: user's rule.
- Price updates keep a compact copy (`t.slim`) and fetch `range=1d` after the first `5d` load; `range=daily` supplies the exchange's official prior-day high/low/close, which override the minute bars in `analyzeTicker`. Why: speed; minute bars have gaps and bad prints.
- Bar sessions follow `meta.tradingPeriods`, and `despikeBars` / `verifyAgainstExchange` (tested by `src/test/data-accuracy.test.ts`). Why: half days and stray prints corrupted PDH/PDL.
- One entry per 15m break, no 48 EMA adds; the chart draws no entry or failure marks; the card words them from `analysis.entries`; `isBannerEntry` limits the banner to entries. Why: extra marks confuse.
- 2m entries: `findEntries` (`src/test/entry-engine.test.ts`) fires on the 13 EMA touch, mid-bar too; one open trade; alerts only while `isFreshEntry`. Why: closed-bar entries came late.
- Entry target: nearer of the zone known at entry (`knownTs`) and the day's high/low; `exitOutcome` words exits by result; a touch `ENTRY_STRETCH_PCT` past the 48 EMA is no entry. Why: replay data.
- `refreshAll("live")` pulls on-screen tickers (`liveSymbols`) every `settings.liveSec`; whole lists at 15m closes. Why: no Yahoo ban.
- Theme and chart type live in `settings.theme` / `settings.chartType`; CSS uses the `:root[data-theme="dark"]` variables and the canvas uses `CHART_COLORS` (swapped in `applyAppearance`). Why: no hard-coded colours in either theme.
- Data issues fix themselves: `clampToExchange` / `extendToExchange` fit today's bars to the exchange's range, a failing ticker is re-downloaded, one with no bars is set aside (`noSource`); notices: one line, 5s (`showNotice`, `BriefNotice`). Why: no piling warnings.
- Scanners: `_authenticated/{potter,matty,ellyd}.tsx` + `src/lib/{potter,matty,elly}/` (own `AGENTS.md`). Review: `src/lib/session/`. Calculator: `src/lib/calculator.ts`, log in browser storage.
- Page order: Focused, EllyD, Combined, Potter, Matty, Sketch, Account, Calculator (dashboard too); share `PageChrome.tsx`. Session review is a tab of Account (`/account?tab=review`); `/review` redirects. Keep `/foelydpot` and saved keys. Why: preserve links.
- A 2m card gets `tf-2m` (full row, tall chart, whole day); one open outside Focus, on top. Why: readability.
- Borders: `--box-border` / `--divider`; selected: `--accent`.
- EllyD's chart-side watchlist uses uncapped confirmed matches; callouts keep six. Why: browsing is separate from top picks.
- `chartSeries`: `+pm` candles only while the PM gappers filter is on.
- More dashboard-file rules: `dashboard/AGENTS.md`.
- EllyD confirms uncapped `bestOf` candidates, then ranks and caps after side, size and gap filters; fast refresh follows the visible page. Why: a small shortlist must retain the strongest matches for each filter.
- EllyD curated-list sorts live in `best-sort.ts` and only reorder matches (the `GAPPED` choice also hides non-gappers, by the user's request); momentum uses the first regular-session price and ranks movement in the setup direction. Why: gaps must not be mistaken for intraday momentum or change entry eligibility.
- EllyD's board restarts at each weekday 09:30 ET open (`lastOpen`, `src/lib/elly/session.ts`) and keeps the last session after the close; New Day (`isNewDay`, browser storage) empties the page until the next premarket start, and while the market trades it only wipes and rescans. Why: the user reviews the finished day and clears it by choice; an empty page in market hours read as broken.
- After-hours bars are never a ticker's newest price, day or state (EllyD `analyze` stops at the last premarket/regular bar; Focused `analyzeTicker` cuts trailing `afterhours` bars). Why: earnings moves after the bell showed as the day's price.
- Entry latency: Focused long lists also pull off-screen tickers with an armed 15m break (`isArmed`, `ARMED_LIVE_MAX` per pull); Focused and EllyD keep pulling in a background tab during market hours; Potter and Matty rescan every 10 min of the session. Why: entries showed up to 15 min late or not at all.
- Every page states the date its prices carry, read from price timestamps and counted per ticker (`src/lib/data-date.ts`; Focused `updateHeartbeat`). Why: the user verifies the data's day, not the clock's.
- Page styling and scanner-card direction rules: `src/routes/AGENTS.md`.
- Combined backgrounds use `combined_chart_prefs.background` with the same serialized profile-save queue as sizes/favorites; Standard is the fallback, never the old device color. Why: account choices follow refreshes and devices.


- Potter board presentation lives in `src/lib/potter/board.ts`: current-price entry reads and same-box card grouping never change engine signals. Why: keep action wording and card reduction separate from the playbook.
- Potter's playbook filters (`matchesBoard`, `insideConfig`, `insideOnly` in `board.ts`): inside-box setups are read by a second pass only while their filter is picked and never join the normal list. Why: the user wants every setup filterable while the list stays wall breaks only.

- Whole Potter consolidations supersede nested boxes only through `canReplaceNested` when they meet the existing box and untouched-space gates. Why: developing ranges erased valid Weekly/24H candidates.

- Site-wide search exclusion is layered: root and dashboard robots meta, request middleware X-Robots-Tag, and public/robots.txt disallow. Preserve Google account approval independently; indexing directives are not authorization. Why: this is a private-use website.
