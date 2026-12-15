// The bulb's chart backgrounds on Combined: the standard one (`--chart-std`: the pale blue-grey the user made
// the default in the light look), or the card's cream, a darker slate that is not black, and #d1d4dc. Kept equal to the Focused page's `CHART_BGS` by a test.
export const CHART_BGS = [
  { id: "", name: "Standard", bg: "", dark: false },
  { id: "cream", name: "Cream", bg: "#f9efdd", dark: false },
  { id: "slate", name: "Darker", bg: "#39434f", dark: true },
  { id: "grey", name: "#d1d4dc", bg: "#d1d4dc", dark: false },
] as const;
export type ChartBgId = (typeof CHART_BGS)[number]["id"];
export const isChartBg = (v: unknown): v is ChartBgId => CHART_BGS.some((c) => c.id === v);
/** Black candle borders and wicks belong on light chart backgrounds only; dark ones keep the original green/red candles. */
export const outlinedCandles = (pageDark: boolean, bg: ChartBgId): boolean => {
  const pick = CHART_BGS.find((c) => c.id === bg && c.id);
  return pick ? !pick.dark : !pageDark;
};
