import { describe, expect, it, vi } from "vitest";
import { scanTicker } from "@/lib/potter/engine";
import { POTTER_SCAN_TFS, replayPotter, sessionCloses } from "@/lib/session/replay";
import { etMoment } from "@/lib/session/log";

vi.mock("@/lib/potter/engine", async (original) => {
  const actual = await original<typeof import("@/lib/potter/engine")>();
  return { ...actual, scanTicker: vi.fn(actual.scanTicker) };
});

describe("Potter Review confirmation cadence", () => {
  it("checks each real 15-minute close and never supplies future candles", () => {
    const day = "2026-12-23", at = etMoment(day, 570);
    const fine = Array.from({ length: 9 }, (_, i) => ({ t: at + i * 300, o: 100, h: 101, l: 99, c: 100 }));
    const now = etMoment(day, 600);
    replayPotter("TEST", fine, fine, [], day, "Range", now);
    const calls = vi.mocked(scanTicker).mock.calls;
    expect(calls.map((c) => c[3])).toEqual(sessionCloses(day, 15).filter((t) => t <= now));
    expect(calls[0]?.[2]).toHaveLength(3);
    expect(calls[1]?.[2]).toHaveLength(6);
    expect(POTTER_SCAN_TFS).toEqual(expect.arrayContaining(["15m", "30m", "45m", "1H", "2H"]));
  });
});