import { liveMarketNow } from "./market-data-check";
export type FeedHealth = { key: string; checkedAt: number; latest: number | null; status: "matched" | "single-source" | "stale" | "failed" | "unverified"; snapshot?: boolean; /** Repaired by a fresh download after a failure or mismatch. */ healed?: boolean | undefined; /** Repair downloads that have not fixed it yet. */ tries?: number | undefined };

/** Self-heal: a reply that failed, went stale or has no second copy is downloaded again past every cache before a page reads it. */
export function needsHeal(ok: boolean, status: string | null): boolean { return !ok || status === "stale" || status === "single-source"; }
/** The repaired reply replaces the first one only when it is confirmed, or when the first one failed outright. */
export function takesHealed(firstOk: boolean, healedOk: boolean, healedStatus: string | null): boolean { return healedOk && (!firstOk || healedStatus === "matched"); }
export function healUrl(href: string): string { const u = new URL(href); u.searchParams.set("fresh", "1"); return u.href; }
/** Repair downloads back off after three misses, so a source that stays down is not hammered. */
export function healDue(tries: number, lastTry: number, nowMs: number): boolean { return nowMs - lastTry >= (tries >= 3 ? 120_000 : 14_000); }

export const HEAL_EVENT = "price-heal";
export type HealDetail = { symbol: string; range: string };
/** Pages and price stores listen here: a repaired feed is dropped from memory and read again. */
export function onPriceHeal(cb: (d: HealDetail) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const h = (e: Event) => { const d = (e as CustomEvent<HealDetail>).detail; if (d?.symbol) cb(d); };
  window.addEventListener(HEAL_EVENT, h);
  return () => window.removeEventListener(HEAL_EVENT, h);
}
export function heartbeatRead(feeds: FeedHealth[], now: number) {
  if (!feeds.length) return { tone: "neutral", label: "Waiting for price feeds", count: 0 } as const;
  const live = liveMarketNow(now);
  const bad = feeds.filter(f => f.status === "failed" || f.status === "stale" || (live && now - f.checkedAt > 150 && !f.snapshot));
  const unchecked = feeds.filter(f => f.status === "single-source" || f.status === "unverified");
  const s = (n: number) => `${n} feed${n === 1 ? "" : "s"}`, fixed = feeds.filter(f => f.healed).length, tail = fixed ? ` · ${fixed} repaired` : "";
  if (bad.length) return { tone: "short", label: bad.some(f => (f.tries ?? 0) >= 3) ? `${s(bad.length)} not repaired yet · still retrying` : `Repairing ${s(bad.length)}`, count: feeds.length } as const;
  if (unchecked.length) return { tone: "ready", label: `${s(unchecked.length)} not double-checked${tail}`, count: feeds.length } as const;
  if (feeds.some(f => f.snapshot)) return { tone: "ready", label: "Checked scan snapshots", count: feeds.length } as const;
  return { tone: "long", label: `${live ? "Price feeds checked" : "Last-session feeds checked"}${tail}`, count: feeds.length } as const;
}

/** Only explicit reports count; a successful request alone never means accurate. */
export function feedHealthFromReply(key: string, json: unknown, now: number): FeedHealth[] {
  const j = json as { verification?: { status?: string; checkedAt?: number; latest?: number | null; healed?: boolean }; feeds?: Record<string, Record<string, unknown>> | unknown[] };
  if (j?.feeds && !Array.isArray(j.feeds)) return Object.entries(j.feeds).flatMap(([symbol, ranges]) => Object.entries(ranges).flatMap(([range, value]) => value ? feedHealthFromReply(`${symbol}:${range}`, value, now) : [{ key: `${symbol}:${range}`, checkedAt: now, latest: null, status: "failed" as const }]));
  const v = j?.verification, status = v?.status;
  return [{ key, checkedAt: typeof v?.checkedAt === "number" ? v.checkedAt : now, latest: typeof v?.latest === "number" ? v.latest : null,
    status: status === "matched" || status === "single-source" || status === "stale" ? status : "unverified", ...(v?.healed ? { healed: true } : {}) }];
}