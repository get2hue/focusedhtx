import { describe, expect, it } from "vitest";
import { rangeBefore } from "@/lib/elly/dayrange";

// 14:30 UTC is 09:30 in New York in December.
const at = (day: number) => Date.UTC(2026, 11, day, 14, 30) / 1000;
const chart = (ts: number[], high: (number | null)[], low: (number | null)[]) => ({ chart: { result: [{ timestamp: ts, indicators: { quote: [{ high, low }] } }] } });

describe("EllyD yesterday's range", () => {
  it("takes yesterday's bar, never today's unfinished one", () => {
    expect(rangeBefore(chart([at(1) - 86400, at(1), at(2)], [340, 351.72, 352.3], [335, 348.45, 349.46]), "2026-12-02")).toEqual([351.72, 348.45]);
  });
  it("skips a bar with no prices and gives nothing when no earlier day exists", () => {
    expect(rangeBefore(chart([at(1), at(2)], [null, 352.3], [null, 349.46]), "2026-12-03")).toEqual([352.3, 349.46]);
    expect(rangeBefore(chart([at(2)], [352.3], [349.46]), "2026-12-02")).toBeNull();
  });
});
