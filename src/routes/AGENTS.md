# Access

- Every page lives under `_authenticated/` (gate in `route.tsx`, `ssr: false`); only `/auth` is public. Why: the whole site sits behind sign-in.
- A row in `user_roles` grants access (`admin` = owner, `member` = approved; none = waiting), enforced by RLS and checked again inside server functions; shared rules in `src/lib/access.ts`. Why: a route guard protects only the page.
- `/api/public/yahoo` stays open. Why: it returns only public prices and the standalone dashboard file needs it.

- `_authenticated/index.tsx` re-fetches the dashboard HTML every 2 min and on window focus; only a changed copy reloads the iframe. Why: an open tab otherwise keeps an old dashboard.
