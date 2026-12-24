import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*CARD_PAGE_START*/")[1]?.split("/*CARD_PAGE_END*/")[0];
if (!source) throw new Error("Card page helper missing");
const cardPageSize = new Function(`${source}; return cardPageSize;`)() as (minimum: number, columns: number) => number;

describe("Focused fills paginated card rows", () => {
  it("fills the two spare All slots in a three-column grid", () => {
    expect(cardPageSize(10, 3)).toBe(12);
    expect(Math.ceil(301 / cardPageSize(10, 3))).toBe(26);
  });
  it("fills ETF rows too without changing the five-ticker Combined cap", () => {
    expect(cardPageSize(5, 3)).toBe(6);
  });
  it("fits actual phone, tablet and small-chart columns", () => {
    expect(cardPageSize(10, 1)).toBe(10);
    expect(cardPageSize(10, 2)).toBe(10);
    for (const columns of [2, 4, 6]) expect(cardPageSize(24, columns)).toBe(24);
  });
  it("keeps every ticker exactly once across pages, with only the last page partial", () => {
    const symbols = Array.from({ length: 301 }, (_, i) => i);
    const size = cardPageSize(10, 3);
    const pages = Array.from({ length: Math.ceil(symbols.length / size) }, (_, i) => symbols.slice(i * size, (i + 1) * size));
    expect(pages.slice(0, -1).every(page => page.length === 12)).toBe(true);
    expect(pages.at(-1)).toHaveLength(1);
    expect(pages.flat()).toEqual(symbols);
  });
});