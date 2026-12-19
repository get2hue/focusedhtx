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
});