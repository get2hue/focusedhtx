# src/components/matty

- Matty page (`matty.tsx`): one compact board (three state tiles, direction, timeframe then setup chips), then a grid of `SetupCard` (`src/components/matty/`), each with its own `SetupChart`; the first card of the list is the wide "Best" card (`lead`), which replaced the separate ticket. The view defaults to Coming up, else Just fired, until a tile is tapped. Why: the user asked for a ground-up redesign for quick decisions and chose a chart on every card.
- `SetupCard` order: verdict sentence, five numbers (Enter, Get out, T1, T2, Contract), chart, playbook checks, folded "Why · rules"; wording from `SETUP_BET` / `tradeBrief` / `entryRule` / `contractTerm` only. Why: display must not restate rules.
- `SetupChart` gets the page's `dark` flag through `SetupCard`: `--chart-std` background and `--chart-frame` frame; black candle borders/wicks only in light, original coloured candles in dark. Why: the user asked for Focused's chart styling.
