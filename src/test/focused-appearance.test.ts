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

it("starts with the zones off on every chart, whatever the old all-charts switch said", () => {
  const { settings, zonesShown } = loadSettings({ showZones: true });
  expect(settings.zonesOn).toEqual({});
  expect(settings.showZones).toBeUndefined();
  expect(zonesShown("SPY")).toBe(false);
});

it("shows zones only on the charts switched on", () => {
  const { zonesShown } = loadSettings({ zonesOn: { QQQ: true } });
  expect(zonesShown("QQQ")).toBe(true);
  expect(zonesShown("SPY")).toBe(false);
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
