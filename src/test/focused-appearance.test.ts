import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const between = (from: string, to: string) => html.slice(html.indexOf(from), html.indexOf(to));
const chartBg = between("/*CHART_BG_START*/", "/*CHART_BG_END*/");
const initialization = between("  const DEFAULT_SETTINGS =", "  // Only whole multiples");
type Saved = { warmCards: boolean; frostyCards: boolean; chartBg: string; zonesOn: Record<string, boolean>; showZones?: boolean };
const loadSettings = new Function("saved", `
  const MIN_REFRESH_SEC = 900, CORE_SYMBOLS = ["SPY", "QQQ", "IWM"];
  const STORAGE_KEYS = { settings: "test" };
  const loadJsonStorage = () => saved;
  const saveJsonStorage = () => {};
  ${chartBg}
  ${initialization}
  return { settings, zonesShown };
`) as (saved: Record<string, unknown>) => { settings: Saved; zonesShown: (sym: string) => boolean };
type Look = { colors: Record<string, string | null>; bg: string; tone: string };
const palette = new Function("theme", "pick", `${chartBg}; return chartPalette(theme, pick, { bg: "L", candleUp: "lightUp", candleEdge: "#000000", axisText: "lightText" }, { bg: "D", candleUp: "darkUp", candleEdge: null, axisText: "darkText" });`) as (theme: string, pick: string) => Look;

it("returns every Focused card to the look's own finish once the bulb only colours the chart", () => {
  expect(loadSettings({}).settings.warmCards).toBe(true);
  expect(loadSettings({ warmCards: false, frostyCards: true, warmCardsVersion: 1 }).settings).toMatchObject({ warmCards: true, frostyCards: false });
});

it("starts with zones on, ignoring the obsolete all-charts switch", () => {
  const { settings, zonesShown } = loadSettings({ showZones: true });
  expect(settings.zonesOn).toEqual({});
  expect(settings.showZones).toBeUndefined();
  expect(zonesShown("SPY")).toBe(true);
});

it("keeps explicit chart exceptions while new charts default on", () => {
  const { zonesShown } = loadSettings({ zonesVersion: 2, zonesDefault: true, zonesOn: { QQQ: true, IWM: false } });
  expect(zonesShown("QQQ")).toBe(true);
  expect(zonesShown("SPY")).toBe(true);
  expect(zonesShown("IWM")).toBe(false);
});

it("uses the user's pale blue-grey as the chart's default colour in the light look", () => {
  expect(loadSettings({}).settings.chartBg).toBe("");
  expect(html).toContain("chartBg: CHART_BGS[0].id");
  expect(palette("light", "").colors).toMatchObject({ bg: "#eef2f6", axisBg: "#eef2f6", sessionRegular: "#eef2f6" });
  expect(html).toContain("--chart-bg: #eef2f6; --chart-std: #eef2f6;");
  // An earlier "light" pick was this same colour: it falls back to the default.
  expect(loadSettings({ chartBg: "light" }).settings.chartBg).toBe("");
});

it("offers cream, true black, and #d1d4dc beside the default", () => {
  expect(palette("light", "grey").bg).toBe("#d1d4dc");
  const light = palette("light", "cream"), slate = palette("light", "slate");
  expect(light.bg).toBe("#f9efdd");
  expect(light.tone).toBe("light");
  expect(slate.tone).toBe("dark");
  expect(slate.bg).toBe("#000000");
  expect(new Set([light.bg, slate.bg, "#d1d4dc"]).size).toBe(3);
});

it("draws on the picked background with readable chart colours in either theme", () => {
  // A dark background takes the dark chart colours even in the light look, and the other way round.
  expect(palette("light", "slate").colors).toMatchObject({ bg: "#000000", axisBg: "#000000", candleUp: "darkUp", axisText: "darkText" });
  expect(palette("dark", "grey").colors).toMatchObject({ bg: "#d1d4dc", candleUp: "lightUp" });
  // No pick: the look's own background.
  expect(palette("dark", "").colors).toMatchObject({ bg: "#000000", axisBg: "#000000", candleUp: "darkUp" });
  expect(palette("light", "").colors["bg"]).toBe("#eef2f6");
  expect(palette("light", "nonsense").bg).toBe("");
});

it("uses black candle borders and wicks only on light chart backgrounds", () => {
  expect(palette("light", "").colors["candleEdge"]).toBe("#000000");
  expect(palette("dark", "grey").colors["candleEdge"]).toBe("#000000");
  expect(palette("dark", "").colors["candleEdge"]).toBeNull();
  expect(palette("light", "slate").colors["candleEdge"]).toBeNull();
});

it("keeps an unknown saved background from sticking", () => {
  expect(loadSettings({ chartBg: "purple" }).settings.chartBg).toBe("");
  expect(loadSettings({ chartBg: "grey" }).settings.chartBg).toBe("grey");
});

it("puts the candle-close countdown in the card header, not inside the chart", () => {
  const header = between('<header class="p-head">', "        </header>");
  const chart = between('<div class="chart-box" data-el="chartBox">', '<div class="chart-foot">');
  expect(html).toContain('data-el="dFoldBoard"');
  expect(html).toContain('dFoldBoard: q("dFoldBoard")');
  expect(header).toContain('class="candle-timer"');
  expect(header).toContain("<span>15m</span>");
  expect(chart).not.toContain('class="candle-timer"');
  expect(html).toContain(".candle-timer { position: static; grid-column: 3; grid-row: 2;");
  expect(html).toContain("grid-template-rows: minmax(0, 1fr) auto auto; align-items: baseline; align-content: stretch; height: 100%; gap: 0 8px; container-type: inline-size;");
  expect(html).toContain("@container (max-width: 420px) { .p-head .p-change .change-dollar { display: none; } }");
});

it("makes the 30-second countdown warning solid red", () => {
  expect(html).toContain(".candle-timer.soon { background: var(--down); color: var(--on-text); border-color: var(--down); }");
  expect(html).toContain(".candle-timer.soon strong { color: inherit; }");
});

it("draws the ticker symbol as a centred watermark at exactly 7% opacity", () => {
  const source = between("  function drawTickerWatermark", "\n  function renderChart");
  const makeDrawer = new Function("CHART_COLORS", `${source}; return drawTickerWatermark;`) as (colors: { axisText: string }) => (
    ctx: Record<string, unknown>, symbol: string, m: { plotLeft: number; plotTop: number; plotWidth: number; plotHeight: number },
  ) => void;
  const draw = makeDrawer({ axisText: "#123456" });
  const ctx: Record<string, unknown> = { globalAlpha: 1, save() {}, restore() {} };
  let drawn: { text: string; x: number; y: number; alpha: number } | null = null;
  ctx["fillText"] = (text: string, x: number, y: number) => { drawn = { text, x, y, alpha: ctx["globalAlpha"] as number }; };
  draw(ctx, "SPY", { plotLeft: 0, plotTop: 0, plotWidth: 300, plotHeight: 240 });
  expect(drawn).toEqual({ text: "SPY", x: 150, y: 120, alpha: 0.07 });
  expect(ctx["fillStyle"]).toBe("#123456");
});
