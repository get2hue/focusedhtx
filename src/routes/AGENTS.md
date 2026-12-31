# Access

- Every page lives under `_authenticated/` (gate in `route.tsx`, `ssr: false`); only `/auth` is public. Why: the whole site sits behind sign-in.
- A row in `user_roles` grants access (`admin` = owner, `member` = approved; none = waiting), enforced by RLS and checked again inside server functions; shared rules in `src/lib/access.ts`. Why: a route guard protects only the page.
- `/api/public/yahoo`, `/api/public/gappers` and `/api/public/dayranges` stay open. Why: they return only public prices and the standalone dashboard file needs the first. Typed-in tickers stay accepted there (bounded format, fixed Yahoo hosts); `dayranges` answers recent days only.

- `_authenticated/index.tsx` re-fetches the dashboard HTML every 2 min and on window focus; only a changed copy reloads the iframe. Why: an open tab otherwise keeps an old dashboard.
- The gate reads the saved session locally (`getSession`) and remembers an approved person's roles for `ACCESS_FRESH_MS`; it also starts `dashboardHtmlQuery` for `/` alongside the access check. Why: a network check on every page switch made every page slow; the database and server functions still verify each call.
- The dashboard's page picker posts `focused:navigate` to `_authenticated/index.tsx`, which navigates with the router (direct load only as a fallback). Why: a full reload on every switch was slow.
- Potter and Matty keep their last finished scan in a module variable (`lastScan`) and show it at once on return while a new scan runs. Why: an empty page during every rescan felt slow.
- `/api/public/yahoo` keeps slow history feeds (`SLOW_RANGES`) in the edge cache for ten minutes; live feeds are never kept. Why: repeat scans were slow and hit Yahoo for unchanged data.
- The web font stylesheet is added by a small head script, not a blocking `<link>`. Why: first paint must not wait on Google Fonts.
- React pages use `src/styles.css`: light cards/charts cream with tan outlines, `.page-topbar` slate, selected pills `bg-brand text-on-brand`; dark unchanged. Why: match the reference.
- Scanner cards show direction with a 5px `border-l-long/short` edge and `SideTag`, and price vs trigger with `NowTag` (both in `PageChrome.tsx`, display only). Why: direction readable at first glance on every page.
