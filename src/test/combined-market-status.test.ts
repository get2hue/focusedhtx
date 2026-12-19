import { describe, expect, it } from "vitest";
import { combinedMarketStatus } from "@/lib/combined-market-status";
const at = (time: string, date = "2026-12-18") => Date.parse(`${date}T${time}:00-05:00`) / 1000;
describe("Combined market labels", () => {
  it("shows opening in green only in the 15 minutes before open", () => {
    expect(combinedMarketStatus(at("09:14"))).toEqual({ label: "Market Closed", tone: "short" });
    expect(combinedMarketStatus(at("09:15"))).toEqual({ label: "Market opening", tone: "long" });
    expect(combinedMarketStatus(at("09:29"))).toEqual({ label: "Market opening", tone: "long" });
    expect(combinedMarketStatus(at("09:30"))).toEqual({ label: "Market Open", tone: "long" });
  });
  it("shows closing in amber only in the final 15 minutes", () => {
    expect(combinedMarketStatus(at("15:44"))).toEqual({ label: "Market Open", tone: "long" });
    expect(combinedMarketStatus(at("15:45"))).toEqual({ label: "Market closing", tone: "ready" });
    expect(combinedMarketStatus(at("15:59"))).toEqual({ label: "Market closing", tone: "ready" });
  });
  it("shows red Market Closed after close and on weekends", () => {
    expect(combinedMarketStatus(at("16:00"))).toEqual({ label: "Market Closed", tone: "short" });
    expect(combinedMarketStatus(at("09:20", "2026-12-19"))).toEqual({ label: "Market Closed", tone: "short" });
  });
});
