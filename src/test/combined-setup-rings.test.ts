import { expect, it } from "vitest";
import { ringSetup, setupRingRead, waitingRead, type RingSetup } from "@/lib/combined-setup-rings";
import type { Analysis } from "@/lib/elly/engine";
import type { Signal } from "@/lib/potter/engine";
const setup: RingSetup = { source: "EllyD", direction: "Calls", entry: 100, stop: 98, target: 106, price: 102, targetReached: false };
it("measures remaining room and current reward/risk from one plan", () => {
  const r = setupRingRead(setup);
  expect(r.rings.map(x => x.value)).toEqual(["Extended", "3.92%", "1.0R"]);
  expect(r.rings[1]?.fill).toBeCloseTo(4 / 6);
});
it("mirrors the measurements for puts", () => {
  const r = setupRingRead({ ...setup, direction: "Puts", stop: 102, target: 94, price: 98 });
  expect(r.rings.map(x => x.value)).toEqual(["Extended", "4.08%", "1.0R"]);
});
it("shows proximity without declaring a new entry", () => {
  expect(setupRingRead({ ...setup, price: 100.1 }).rings[0]?.value).toBe("At entry");
  expect(setupRingRead({ ...setup, price: 100.1 }).instruction).not.toContain("Enter now");
  expect(setupRingRead({ ...setup, price: 100.3 }).rings[0]?.value).toBe("Waiting");
});
it("keeps empty rings when no complete qualifying plan exists", () => {
  expect(setupRingRead(null).instruction).toBe("No qualifying setup");
  expect(setupRingRead({ ...setup, stop: 101 }).rings.every(r => r.fill === 0)).toBe(true);
});
it("does not recommend a fresh entry after target or stop", () => {
  expect(setupRingRead({ ...setup, price: 106 }).rings[1]?.value).toBe("Reached");
  expect(setupRingRead({ ...setup, price: 101, targetReached: true }).rings[1]?.fill).toBe(0);
  expect(setupRingRead({ ...setup, price: 97 }).rings[2]?.value).toBe("—");
});
it("uses an existing EllyD plan first and a Potter plan only as fallback", () => {
  const p = { tf: "30m", setup: "Breakout", dir: "Long", trigger: 80, stop: 79, targets: [{ price: 85 }], live: 81 } as Signal;
  const a = { state: "TRIGGERED", price: 102, plan: { dir: "LONG", entry: 100, stop: 98, t1: 106 }, alerts: [] } as unknown as Analysis;
  expect(ringSetup(a, p)?.entry).toBe(100);
  expect(ringSetup(null, p)?.entry).toBe(80);
  expect(ringSetup({ ...a, state: "CHOP", plan: null }, null)).toBeNull();
});
it("does not refill room after the active plan already hit target one", () => {
  const a = { state: "TRIGGERED", price: 102, plan: { dir: "LONG", entry: 100, stop: 98, t1: 106 }, alerts: [{ kind: "TRIGGER" }, { kind: "TARGET1" }] } as unknown as Analysis;
  expect(ringSetup(a, null)?.targetReached).toBe(true);
  expect(ringSetup({ ...a, alerts: [...a.alerts, { kind: "TRIGGER" } as Analysis["alerts"][number]] }, null)?.targetReached).toBe(false);
});
it("never says no setup beside an EllyD chart that is waiting on a side: the heading repeats EllyD's own words", () => {
  const elly = { state: "READY", dir: "SHORT", reason: "Pulling back — watch for the tap" } as unknown as Analysis;
  expect(waitingRead(elly)).toBe("EllyD Puts · Pulling back — watch for the tap");
  expect(setupRingRead(null, waitingRead(elly)).instruction).toBe("No entry yet · EllyD Puts · Pulling back — watch for the tap");
  expect(waitingRead({ state: "CHOP", dir: null, reason: "Middle of the range" } as unknown as Analysis)).toBe("");
  expect(setupRingRead(null, "").instruction).toBe("No qualifying setup");
});

