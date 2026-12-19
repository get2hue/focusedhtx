import { liveMarketNow } from "./market-data-check";
export type FeedHealth = { key: string; checkedAt: number; latest: number | null; status: "matched" | "single-source" | "stale" | "failed" | "unverified"; snapshot?: boolean };
export function heartbeatRead(feeds: FeedHealth[], now: number) {
  if (!feeds.length) return { tone: "neutral", label: "Waiting for price feeds", count: 0 } as const;
  const live = liveMarketNow(now);
  const bad = feeds.filter(f => f.status === "failed" || f.status === "stale" || (live && now - f.checkedAt > 150 && !f.snapshot));
  const unchecked = feeds.filter(f => f.status === "single-source" || f.status === "unverified");
  if (bad.length) return { tone: "short", label: `${bad.length} feed${bad.length === 1 ? "" : "s"} need checking`, count: feeds.length } as const;
  if (unchecked.length) return { tone: "ready", label: `${unchecked.length} feed${unchecked.length === 1 ? "" : "s"} not double-checked`, count: feeds.length } as const;
  if (feeds.some(f => f.snapshot)) return { tone: "ready", label: "Checked scan snapshots", count: feeds.length } as const;
  return { tone: "long", label: live ? "Price feeds checked" : "Last-session feeds checked", count: feeds.length } as const;
}

/** Only explicit reports count; a successful request alone never means accurate. */
export function feedHealthFromReply(key: string, json: unknown, now: number): FeedHealth[] {
  const j = json as { verification?: { status?: string; checkedAt?: number; latest?: number | null }; feeds?: Record<string, Record<string, unknown>> | unknown[] };
  if (j?.feeds && !Array.isArray(j.feeds)) return Object.entries(j.feeds).flatMap(([symbol, ranges]) => Object.entries(ranges).flatMap(([range, value]) => value ? feedHealthFromReply(`${symbol}:${range}`, value, now) : [{ key: `${symbol}:${range}`, checkedAt: now, latest: null, status: "failed" as const }]));
  const v = j?.verification, status = v?.status;
  return [{ key, checkedAt: typeof v?.checkedAt === "number" ? v.checkedAt : now, latest: typeof v?.latest === "number" ? v.latest : null,
    status: status === "matched" || status === "single-source" || status === "stale" ? status : "unverified" }];
}