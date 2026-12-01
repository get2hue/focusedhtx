import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*ENTRY_BANNER_START*/")[1]?.split("/*ENTRY_BANNER_END*/")[0] ?? "";
const { isBannerEntry, isFreshEntry } = new Function(`${source}; return { isBannerEntry, isFreshEntry };`)() as {
  isBannerEntry: (event: { eventType: string; side: string }) => boolean;
  isFreshEntry: (event: { ts: number }, nowSec: number) => boolean;
};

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

  it("announces an entry only within five minutes of its candle closing", () => {
    const closedAt = 1_800_000_000;
    expect(isFreshEntry({ ts: closedAt }, closedAt + 10)).toBe(true);
    expect(isFreshEntry({ ts: closedAt }, closedAt + 300)).toBe(true);
    expect(isFreshEntry({ ts: closedAt }, closedAt + 301)).toBe(false);
    expect(isFreshEntry({ ts: closedAt }, closedAt + 3600)).toBe(false);
  });
});
