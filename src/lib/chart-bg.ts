import type { CSSProperties } from "react";

// The bulb's chart backgrounds on Combined: the standard one (`--chart-std`: the pale blue-grey the user made
// the default in the light look), or the card's cream, true black, and #d1d4dc. Kept equal to the Focused page's `CHART_BGS` by a test.
export const CHART_BGS = [
  { id: "", name: "Standard", bg: "", dark: false },
  { id: "cream", name: "Cream", bg: "#f9efdd", dark: false },
  { id: "slate", name: "Black", bg: "#000000", dark: true },
  { id: "grey", name: "#d1d4dc", bg: "#d1d4dc", dark: false },
] as const;
export type ChartBgId = (typeof CHART_BGS)[number]["id"];
/** Every chart opens on the picker's first circle unless the visitor deliberately saved another choice. */
export const DEFAULT_CHART_BG: ChartBgId = CHART_BGS[0].id;
export const isChartBg = (v: unknown): v is ChartBgId => CHART_BGS.some((c) => c.id === v);

/** One chart's picked surface and the text/indicator palette that remains readable on it. */
export const chartBackground = (bg: ChartBgId) => {
  const tone = CHART_BGS.find((c) => c.id === bg && c.id);
  return {
    tone,
    toneCls: tone ? (tone.dark ? "chart-tone-dark" : "chart-tone-light") : "",
    surface: { "--chart-surface": tone ? tone.bg : "var(--chart-std)" } as CSSProperties,
  };
};

/** Black candle borders and wicks belong on light chart backgrounds only; dark ones keep the original green/red candles. */
export const outlinedCandles = (pageDark: boolean, bg: ChartBgId): boolean => {
  const pick = CHART_BGS.find((c) => c.id === bg && c.id);
  return pick ? !pick.dark : !pageDark;
};
