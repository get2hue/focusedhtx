import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "public/team2trading-dashboard.html"), "utf8");
const source = html.split("/*ENTRY_BANNER_START*/")[1]?.split("/*ENTRY_BANNER_END*/")[0] ?? "";
const isBannerEntry = new Function(`${source}; return isBannerEntry;`)() as (event: { eventType: string; side: string }) => boolean;

describe("entry-only banner", () => {
  it("shows long and short entries only", () => {
    for (const side of ["LONG", "CALL", "SHORT", "PUT"]) {
      expect(isBannerEntry({ eventType: "PULLBACK_ENTRY", side })).toBe(true);
    }
    for (const eventType of ["RISK_BREAK", "15M_BREAK", "EMA48_ADD"]) {
      for (const side of ["LONG", "SHORT"]) {
        expect(isBannerEntry({ eventType, side })).toBe(false);
      }
    }
    expect(isBannerEntry({ eventType: "PULLBACK_ENTRY", side: "UNKNOWN" })).toBe(false);
  });
});