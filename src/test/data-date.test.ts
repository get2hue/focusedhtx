import { describe, expect, it } from "vitest";
import { dataDate } from "@/lib/data-date";
const at = (v: string) => Date.parse(v) / 1000;
describe("date the tickers' prices are from", () => {
  it("reads the date from the prices, not from the clock", () => {
    // Prices from Tuesday's close, fetched after midnight on Wednesday.
    const d = dataDate([at("2026-12-08T20:55:00Z"), at("2026-12-08T20:50:00Z")], Date.parse("2026-12-09T05:04:00Z"));
    expect(d).toMatchObject({ day: "2026-12-08", onDay: 2, total: 2 });
    expect(d?.text).toBe("Prices from Tue, Dec 8 · all 2 tickers verified on that date · fetched Dec 9, 00:04 ET");
  });
  it("counts tickers whose newest price is from an older day", () => {
    const d = dataDate([at("2026-12-08T20:55:00Z"), at("2026-12-07T20:55:00Z"), at("2026-12-08T15:00:00Z")], 0);
    expect(d).toMatchObject({ day: "2026-12-08", onDay: 2, total: 3 });
    expect(d?.text).toBe("Prices from Tue, Dec 8 · 2 of 3 tickers on that date, 1 older");
    expect(dataDate([], 0)).toBeNull();
  });
});
