import { expect, it } from "vitest";
import { heartbeatRead, feedHealthFromReply, type FeedHealth } from "@/lib/data-heartbeat";
const now = Date.UTC(2026, 11, 18, 16) / 1000;
const feed: FeedHealth = { key: "SPY:elly-m", checkedAt: now, latest: now - 300, status: "matched" };
it("never calls missing or unverified price feeds checked", () => {
  expect(heartbeatRead([], now).label).toBe("Waiting for price feeds");
  expect(heartbeatRead([{ ...feed, status: "single-source" }], now).tone).toBe("ready");
  expect(feedHealthFromReply("SPY", {}, now)[0]?.status).toBe("unverified");
});
it("detects stale checks and feed failures while the market trades", () => {
  expect(heartbeatRead([feed], now + 151).tone).toBe("short");
  expect(heartbeatRead([{ ...feed, status: "failed" }], now).tone).toBe("short");
  expect(heartbeatRead([feed], now).label).toBe("Price feeds checked");
});
it("labels closed-session and scan snapshots instead of claiming they are live", () => {
  expect(heartbeatRead([feed], Date.UTC(2026, 11, 19, 1) / 1000).label).toBe("Last-session feeds checked");
  expect(heartbeatRead([{ ...feed, snapshot: true }], now + 151).label).toBe("Checked scan snapshots");
});
it("keeps each batch feed's own verification and marks failed feeds", () => {
  const result = feedHealthFromReply("batch", { feeds: { SPY: { "elly-d": { verification: { status: "matched", checkedAt: now, latest: now - 86400 } }, "potter-h": null } } }, now);
  expect(result.map(f => f.status)).toEqual(["matched", "failed"]);
});import { healDue, healUrl, needsHeal, takesHealed } from "@/lib/data-heartbeat";
it("self-heal: re-downloads failed, stale and unconfirmed replies, and only takes a confirmed repair", () => {
  expect(needsHeal(false, null)).toBe(true);
  expect(needsHeal(true, "stale")).toBe(true);
  expect(needsHeal(true, "single-source")).toBe(true);
  expect(needsHeal(true, "matched")).toBe(false);
  expect(needsHeal(true, null)).toBe(false);
  expect(healUrl("https://x.test/api/public/yahoo?symbol=SPY&range=elly-m")).toContain("fresh=1");
  // An unconfirmed repair never replaces a reply that already worked; any working reply replaces a failure.
  expect(takesHealed(true, true, "single-source")).toBe(false);
  expect(takesHealed(true, true, "matched")).toBe(true);
  expect(takesHealed(false, true, "single-source")).toBe(true);
  expect(takesHealed(false, false, null)).toBe(false);
});
it("self-heal: says what is being repaired, what was repaired, and backs off a source that stays down", () => {
  expect(heartbeatRead([{ ...feed, status: "failed" }], now).label).toBe("Repairing 1 feed");
  expect(heartbeatRead([{ ...feed, status: "failed", tries: 3 }], now).label).toBe("1 feed not repaired yet · still retrying");
  expect(heartbeatRead([{ ...feed, healed: true }], now)).toMatchObject({ tone: "long", label: "Price feeds checked · 1 repaired" });
  expect(feedHealthFromReply("SPY:5d", { verification: { status: "matched", healed: true } }, now)[0]?.healed).toBe(true);
  expect(healDue(0, 0, 15_000)).toBe(true);
  expect(healDue(3, 0, 15_000)).toBe(false);
  expect(healDue(3, 0, 120_000)).toBe(true);
});
