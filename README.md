# Focusedhtx

=== CHART STYLE (match the reference screenshot exactly) ===

The charts must look like the reference TradingView screenshot (QQQ,

15-minute) with LONG candles:

- Y-axis auto-scaled TIGHTLY to the visible candles (no more than ~2–3%

  padding top and bottom) so the candles render long and fill the chart

  height. Do NOT stretch the scale to fit distant levels/targets — if a

  level sits outside the candle range, clip its line at the edge and still

  show its tag on the price axis. Candles must never look small or squashed.

- Thick candle bodies with full-length wicks. Up candles green, down

  candles red (TradingView-style colors), as in the reference.

- EMA lines in EXACTLY these colors: 13 EMA #ff9800 (orange, solid),

  48 EMA #9c27b0 (purple, solid), 200 EMA red (solid). Each EMA's current

  value shown as a tag on the right price axis in its own line color

  (orange tag for the 13, purple tag for the 48, red tag for the 200).

- PMH and PML: solid RED horizontal lines spanning the chart, each with a

  red right-axis tag labeled PMH / PML.

- PDH and PDL: PURPLE — PDH/PDL zones in purple, with the level edge drawn

  as a solid purple horizontal line and a purple right-axis tag labeled

  PDH / PDL.

- Recent resistance zone = translucent red/pink fill; recent support zone

  = translucent green fill — both spanning right from where they formed,

  as in the reference.

- Current-price tag on the right axis (green, with the ticker label), a

  dotted horizontal line at the current price, and a right-hand price

  axis with gridline labels.

- Session background shading as in the reference: premarket band (tan),

  regular-session band (blue/grey), after-hours band (grey), with a

  vertical divider at 09:30 ET.

- Both chart views (2-minute entries, 15-minute breaks) use this style.

  The reference screenshot is a 15-minute QQQ chart — match its look.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://focusedhtx.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/dc52801a-1972-4241-9c70-ece606af52c0).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
