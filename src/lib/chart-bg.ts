// The bulb's chart backgrounds on Combined: the look's own colour, or one of the user's three (a light
// one, a darker one that is not black, and #d1d4dc). Kept equal to the Focused page's `CHART_BGS` by a test.
export const CHART_BGS = [
  { id: "", name: "Standard", bg: "", dark: false },
  { id: "light", name: "Light", bg: "#eef2f6", dark: false },
  { id: "slate", name: "Darker", bg: "#39434f", dark: true },
  { id: "grey", name: "#d1d4dc", bg: "#d1d4dc", dark: false },
] as const;
export type ChartBgId = (typeof CHART_BGS)[number]["id"];
export const isChartBg = (v: unknown): v is ChartBgId => CHART_BGS.some((c) => c.id === v);
