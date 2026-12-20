import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const block = html.split("/*WATCH_LOGO_START*/")[1]?.split("/*WATCH_LOGO_END*/")[0];
if (!block) throw new Error("WATCH_LOGO block missing");
const sources = new Function(`${block}; return watchLogoSources;`)() as (sym: string, yahoo: string) => string[];

it("tries Yahoo first, then the free backup sources", () => {
  expect(sources("FSLY", "https://s.yimg.com/lg/fsly.png")).toEqual([
    "https://s.yimg.com/lg/fsly.png",
    "https://financialmodelingprep.com/image-stock/FSLY.png",
    "https://assets.parqet.com/logos/symbol/FSLY?format=png",
  ]);
});
it("uses only the free backups when Yahoo has no logo or an unsafe one", () => {
  for (const yahoo of ["", "https://evil.example/logo.png", "javascript:alert(1)"]) {
    expect(sources("ZZZZ", yahoo)).toEqual([
      "https://financialmodelingprep.com/image-stock/ZZZZ.png",
      "https://assets.parqet.com/logos/symbol/ZZZZ?format=png",
    ]);
  }
});
it("adds no backup source for an invalid ticker, leaving initials", () => {
  expect(sources("bad/url", "")).toEqual([]);
});