import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Activity, ChevronDown } from "lucide-react";
import { heartbeatRead, feedHealthFromReply, type FeedHealth } from "@/lib/data-heartbeat";
import { liveMarketNow } from "@/lib/market-data-check";

const COLOR = { neutral: "text-muted-foreground", long: "text-long", short: "text-short", ready: "text-ready" };
/** Watches only the open page's price requests. Never scans inactive watchlists. */
export function DataHeartbeat() {
  const path = useRouterState({ select: s => s.location.pathname });
  const [feeds, setFeeds] = useState<FeedHealth[]>([]), [now, setNow] = useState(0), [open, setOpen] = useState(false);
  const probes = useRef(new Map<string, string>());
  useEffect(() => {
    setFeeds([]); probes.current.clear(); setOpen(false);
    let off = false;
    const original = window.fetch;
    const record = (key: string, json: unknown) => {
      if (off) return;
      const next = feedHealthFromReply(key, json, Date.now() / 1000);
      setFeeds(old => [...old.filter(f => !next.some(n => n.key === f.key)), ...next].slice(-64));
    };
    const failed = (key: string) => { if (!off) setFeeds(old => [...old.filter(f => f.key !== key), { key, latest: null, checkedAt: Date.now() / 1000, status: "failed" }].slice(-64) as FeedHealth[]); };
    const watchUrl = (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
      return url.origin === window.location.origin && ["/api/public/yahoo", "/api/public/gappers", "/api/public/dayranges"].includes(url.pathname) ? url : null;
    };
    const consume = async (url: URL, response: Response) => {
      const key = url.searchParams.get("symbol") ? `${url.searchParams.get("symbol")}:${url.searchParams.get("range") ?? "5d"}` : `${url.pathname.split("/").at(-1)}:${url.searchParams.get("symbols") ?? ""}`;
      if (url.pathname === "/api/public/yahoo" && url.searchParams.has("symbol")) {
        probes.current.set(key, url.href);
        if (probes.current.size > 32) probes.current.delete(probes.current.keys().next().value ?? "");
      }
      if (!response.ok) { failed(key); return; }
      try { record(key, await response.clone().json()); } catch { failed(key); }
    };
    const wrapper: typeof fetch = async (input, init) => {
      const url = watchUrl(input);
      try { const response = await original.call(window, input, init); if (url) void consume(url, response); return response; }
      catch (e) { if (url) failed(url.searchParams.get("symbol") ?? url.pathname); throw e; }
    };
    window.fetch = wrapper;
    const message = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== "focused:price-health" || typeof e.data.url !== "string") return;
      const url = watchUrl(e.data.url); if (url) record(`${url.searchParams.get("symbol")}:${url.searchParams.get("range")}`, e.data.report);
    };
    window.addEventListener("message", message);
    const snapshot = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string; latest: number; checkedAt: number; status: FeedHealth["status"] }>).detail;
      if (!detail) return;
      setFeeds(old => [...old.filter(f => f.key !== detail.key), { ...detail, snapshot: true }].slice(-64));
    };
    window.addEventListener("price-health-snapshot", snapshot);
    let inFlight = false;
    const tick = () => setNow(Date.now() / 1000); tick();
    const clock = window.setInterval(tick, 1000);
    const check = window.setInterval(() => {
      if (!liveMarketNow() || inFlight || off) return;
      inFlight = true;
      // Six watched feeds per minute, rotated; page refreshes also report every normal request.
      const picked = [...probes.current.entries()].slice(0, 6);
      for (const [key, url] of picked) { probes.current.delete(key); probes.current.set(key, url); }
      void Promise.all(picked.map(async ([key, href]) => {
        try { await consume(new URL(href), await original.call(window, href, { cache: "no-store" })); } catch { failed(key); }
      })).finally(() => { inFlight = false; });
    }, 60_000);
    return () => { off = true; if (window.fetch === wrapper) window.fetch = original; window.clearInterval(clock); window.clearInterval(check); window.removeEventListener("message", message); window.removeEventListener("price-health-snapshot", snapshot); };
  }, [path]);
  if (path === "/auth" || !now) return null;
  const read = heartbeatRead(feeds, now), latestCheck = Math.max(0, ...feeds.map(f => f.checkedAt));
  return <aside aria-label="Data heartbeat" className="fixed bottom-2 left-2 z-40 max-w-[calc(100vw-24px)] rounded-xl border border-border bg-card px-2.5 py-1.5 shadow-box">
    <button type="button" aria-label="Data heartbeat details" aria-expanded={open} onClick={() => setOpen(v => !v)} className="flex min-h-8 items-center gap-2 text-[11px] font-bold">
      <Activity className={`size-4 ${COLOR[read.tone]}`} aria-hidden /><span className={COLOR[read.tone]}>{read.label}</span><span className="tabular-nums text-muted-foreground">{latestCheck ? `${Math.max(0, Math.floor(now - latestCheck))}s ago` : ""}</span><ChevronDown className="size-3" aria-hidden />
    </button>
    {open && <div className="max-h-52 max-w-80 overflow-auto border-t border-border pt-1 text-[11px]">
      <p>Checks the price feeds loaded on this page every minute while prices trade.</p>
      <p className="mt-1 text-muted-foreground">Second check compares separate Yahoo replies, not an independent exchange feed. Scan results are snapshots, not streaming candles.</p>
      {!feeds.length && <p className="mt-1">No price feed received on this page yet.</p>}
      {feeds.map(f => <p key={f.key} className="mt-1 tabular-nums">{f.key} · {f.status === "matched" ? "two copies match" : f.status}{f.latest ? ` · ${new Date(f.latest * 1000).toLocaleString()}` : ""}</p>)}
    </div>}
  </aside>;
}