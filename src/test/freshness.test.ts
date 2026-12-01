import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*FRESHNESS_START*/")[1]?.split("/*FRESHNESS_END*/")[0] ?? "";
const { freshnessOf, formatAge } = new Function(`${source}; return { freshnessOf, formatAge };`)() as {
  freshnessOf: (
    fetchedAtMs: number | null,
    nowMs: number,
    refreshSec: number,
    failed: boolean,
  ) => { state: "fresh" | "stale" | "none"; ageSec: number | null };
  formatAge: (sec: number) => string;
};

const T0 = 1_800_000_000_000;

describe("card price freshness", () => {
  it("is fresh while updates keep arriving", () => {
    expect(freshnessOf(T0, T0 + 12_000, 60, false)).toEqual({ state: "fresh", ageSec: 12 });
    expect(freshnessOf(T0, T0 + 140_000, 60, false).state).toBe("fresh"); // two updates + 20s grace
  });

  it("turns stale after two missed updates", () => {
    expect(freshnessOf(T0, T0 + 141_000, 60, false).state).toBe("stale");
    expect(freshnessOf(T0, T0 + 51_000, 15, false).state).toBe("stale");
  });

  it("turns stale at once when an update fails", () => {
    expect(freshnessOf(T0, T0 + 5_000, 60, true).state).toBe("stale");
    expect(freshnessOf(null, T0, 60, true)).toEqual({ state: "stale", ageSec: null });
  });

  it("is neither before the first prices arrive", () => {
    expect(freshnessOf(null, T0, 60, false).state).toBe("none");
  });

  it("words the age plainly", () => {
    expect(formatAge(2)).toBe("just now");
    expect(formatAge(45)).toBe("45s ago");
    expect(formatAge(240)).toBe("4 min ago");
    expect(formatAge(7200)).toBe("2 hr ago");
  });
});
