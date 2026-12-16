# src/lib/session

- Session review (`/review`, `_authenticated/review.tsx`): reads only, it never changes an entry, alert or signal on any page.
- Live: `useSessionLog(page, entries)` keeps when a page is open in market hours (`session_watch_spans`) and the first time it shows each fired entry (`session_entries`). Focused reports its entries from the dashboard file through `window.parent.__sessionLog` (it has no sign-in); EllyD keeps its own lane record (`elly_setup_tracks`), which `loadReview` maps in.
- After the close: `replayPotter` / `replayMatty` (`replay.ts`) run the page's own `scanTicker` at each candle close on the candles known then; `scoreSession` matches that with what was shown (`judge`: CALLED / LATE / MISSED / AWAY, UNCONFIRMED for a live alert the replay does not give). The Review page runs it once per closed session (`review.scored` in browser storage). Why: Potter and Matty signals expire, so the day's entries cannot be read from the last scan.
- `findPatterns` (`patterns.ts`): counted groups only (page, setup, timeframe, side, time of day, ticker), thresholds in `SESSION_CONFIG`; REWRITE needs the pattern on two sessions. No AI: the user chose the four pages' own rules.
- Outcomes (`outcomeOf`): target on a wick, stop on a close through it; earlier open Potter / Matty entries are brought up to date at each scoring.
