import { describe, expect, it } from "vitest";
import { byRecord, recordKey, recordTier, recordWord, type TrackRecord } from "@/lib/potter/board";
import type { Signal } from "@/lib/potter/engine";

const sig = (ticker: string, status: Signal["status"], setup: string): Signal => ({ ticker, status, setup } as unknown as Signal);
const record: Record<string, TrackRecord> = { [recordKey("Breakout", "15m")]: { wins: 50, losses: 12 }, [recordKey("Breakdown", "4H")]: { wins: 3, losses: 18 }, [recordKey("Retest", "3 Day")]: { wins: 2, losses: 3 } };

describe("Potter fired list ranked by the user's own results", () => {
  it("reads 50 of 62 at target as working, 18 of 21 stopped as stopping, and five finished entries as too few to say", () => {
    expect(recordTier(record[recordKey("Breakout", "15m")])).toBe("WORKS");
    expect(recordTier(record[recordKey("Breakdown", "4H")])).toBe("STOPS");
    expect(recordTier(record[recordKey("Retest", "3 Day")])).toBe("UNPROVEN");
    expect(recordTier(undefined)).toBe("UNPROVEN");
    expect(recordWord(record[recordKey("Breakout", "15m")])).toBe("Yours: 50 of 62 reached target");
    expect(recordWord(record[recordKey("Breakdown", "4H")])).toBe("Yours: 18 of 21 stopped first");
    expect(recordWord(record[recordKey("Retest", "3 Day")])).toBe("");
  });
  it("puts fired setups that work first and the ones that keep stopping last, leaving waiting setups where they are", () => {
    const list = [sig("A", "TRIGGERED", "Breakdown"), sig("B", "READY", "Breakout"), sig("C", "TRIGGERED", "Retest"), sig("D", "TRIGGERED", "Breakout"), sig("E", "WATCH", "Breakdown")];
    const tier = (s: Signal) => (s.setup === "Breakout" ? "WORKS" : s.setup === "Breakdown" ? "STOPS" : "UNPROVEN");
    expect(byRecord(list, tier).map((s) => s.ticker)).toEqual(["D", "B", "C", "A", "E"]);
  });
});
