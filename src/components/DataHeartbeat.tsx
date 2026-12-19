import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import { heartbeatRead, feedHealthFromReply, healDue, healUrl, HEAL_EVENT, needsHeal, takesHealed, type FeedHealth, type HealDetail } from "@/lib/data-heartbeat";
import { liveMarketNow } from "@/lib/market-data-check";

const COLOR = { neutral: "text-muted-foreground", long: "text-long", short: "text-short", ready: "text-ready" };
/** Watches only the open page's price requests. Never scans inactive watchlists. */
export function DataHeartbeat() {
  const path = useRouterState({ select: s => s.location.pathname });
  const [feeds, setFeeds] = useState<FeedHealth[]>([]), [now, setNow] = useState(0), [open, setOpen] = useState(false);
  const probes = useRef(new Map<string, string>());
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const find = () => setSlot(document.getElementById("data-heartbeat-slot"));
    find(); const observer = new MutationObserver(find); observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [path]);
  // Focused draws its own navbar inside a frame: the ring sits over the empty seat that navbar keeps for it.
  const [seat, setSeat] = useState<{ left: number; top: number; size: number } | null>(null);
  // The framed navbar has scrolled away (or is folded shut): the ring leaves with it instead of floating over the cards.
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (slot) { setSeat(null); setAway(false); return; }
    let watched: Window | null = null;
    const place = () => {
      let next: { left: number; top: number; size: number } | null = null, seats = 0;
      for (const frame of Array.from(document.querySelectorAll("iframe"))) {
        try {
          const win = frame.contentWindow, doc = frame.contentDocument;
          if (!win || !doc) continue;
          if (watched !== win) { watched?.removeEventListener("scroll", place); watched = win; win.addEventListener("scroll", place, { passive: true }); }
          const box = frame.getBoundingClientRect();
          for (const el of Array.from(doc.querySelectorAll("[data-heartbeat-slot]"))) {
            const r = el.getBoundingClientRect(); seats++;
            if (r.width > 0 && r.bottom > 0 && r.top < box.height) next = { left: Math.round(box.left + r.left), top: Math.round(box.top + r.top), size: Math.round(Math.min(r.width, r.height)) };
          }
        } catch { /* frame not readable */ }
      }
      setAway(seats > 0 && !next);
      setSeat(old => old && next && old.left === next.left && old.top === next.top && old.size === next.size ? old : old === next ? old : next);
    };
    place(); const timer = window.setInterval(place, 400); window.addEventListener("resize", place);
    return () => { window.clearInterval(timer); window.removeEventListener("resize", place); try { watched?.removeEventListener("scroll", place); } catch { /* frame gone */ } };
  }, [slot, path]);
  useEffect(() => {
    setFeeds([]); probes.current.clear(); setOpen(false);
    let off = false;
    const original = window.fetch;
    // The page's feeds by key; a repair stays marked and its misses are counted.
    const health = new Map<string, FeedHealth>(), tried = new Map<string, number>();
    const push = (items: FeedHealth[], healed = false) => {
      if (off) return;
      for (const f of items) {
        const old = health.get(f.key);
        health.delete(f.key);
        health.set(f.key, { ...f, healed: healed || f.healed || old?.healed, tries: f.status === "matched" ? 0 : old?.tries });
      }
      while (health.size > 64) health.delete(health.keys().next().value ?? "");
      setFeeds([...health.values()]);
    };
    const record = (key: string, json: unknown, healed = false) => push(feedHealthFromReply(key, json, Date.now() / 1000), healed);
    const failed = (key: string) => push([{ key, latest: null, checkedAt: Date.now() / 1000, status: "failed" }]);
    const watchUrl = (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
      return url.origin === window.location.origin && ["/api/public/yahoo", "/api/public/gappers", "/api/public/dayranges"].includes(url.pathname) ? url : null;
    };
    const keyOf = (url: URL) => url.searchParams.get("symbol") ? `${url.searchParams.get("symbol")}:${url.searchParams.get("range") ?? "5d"}` : `${url.pathname.split("/").at(-1)}:${url.searchParams.get("symbols") ?? ""}`;
    const flag = (r: Response) => r.headers.get("X-Candle-Verification");
    const consume = async (url: URL, response: Response, healed = false) => {
      const key = keyOf(url);
      if (url.pathname === "/api/public/yahoo" && url.searchParams.has("symbol")) {
        probes.current.set(key, url.href);
        if (probes.current.size > 32) probes.current.delete(probes.current.keys().next().value ?? "");
      }
      if (!response.ok) { failed(key); return; }
      try { record(key, await response.clone().json(), healed); } catch { failed(key); }
    };
    // Self-heal on the fly: a reply that failed, is stale or has no second copy is asked for again past every
    // cache, and the page is handed the repaired reply instead. One attempt per feed every 20 seconds.
    const cool = new Map<string, number>();
    const heal = async (url: URL, init?: RequestInit): Promise<Response | null> => {
      const key = keyOf(url);
      if (Date.now() - (cool.get(key) ?? 0) < 20_000) return null;
      cool.set(key, Date.now());
      if (cool.size > 200) cool.delete(cool.keys().next().value ?? "");
      try { return await original.call(window, url.pathname === "/api/public/yahoo" ? healUrl(url.href) : url.href, { cache: "no-store", ...(init?.signal ? { signal: init.signal } : {}) }); } catch { return null; }
    };
    const wrapper: typeof fetch = async (input, init) => {
      const url = watchUrl(input);
      if (!url) return original.call(window, input, init);
      let response: Response;
      try { response = await original.call(window, input, init); }
      catch (e) {
        const again = init?.signal?.aborted ? null : await heal(url, init);
        if (again?.ok) { void consume(url, again, true); return again; }
        failed(keyOf(url)); throw e;
      }
      if (needsHeal(response.ok, flag(response))) {
        const again = await heal(url, init);
        if (again && takesHealed(response.ok, again.ok, flag(again))) { void consume(url, again, true); return again; }
      }
      void consume(url, response);
      return response;
    };
    window.fetch = wrapper;
    const message = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== "focused:price-health" || typeof e.data.url !== "string") return;
      const url = watchUrl(e.data.url);
      if (url) {
        const key = `${url.searchParams.get("symbol")}:${url.searchParams.get("range")}`;
        if (url.pathname === "/api/public/yahoo") { url.searchParams.delete("fresh"); probes.current.set(key, url.href); }
        record(key, e.data.report);
      }
    };
    window.addEventListener("message", message);
    const snapshot = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string; latest: number; checkedAt: number; status: FeedHealth["status"] }>).detail;
      if (!detail) return;
      push([{ ...detail, snapshot: true }]);
    };
    window.addEventListener("price-health-snapshot", snapshot);
    let inFlight = false, repairing = false;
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
    // Repair: every 15 seconds each bad feed is downloaded again past every cache. Once it is confirmed, the
    // page (and the Focused frame) is told to drop its copy and read the repaired prices.
    const repair = window.setInterval(() => {
      if (off || repairing) return;
      const nowMs = Date.now();
      const bad = [...health.values()].filter(f => !f.snapshot && (f.status === "failed" || f.status === "stale" || f.status === "single-source") && healDue(f.tries ?? 0, tried.get(f.key) ?? 0, nowMs))
        .flatMap(f => { const href = probes.current.get(f.key) ?? (/^[A-Z0-9.^=-]{1,12}:[a-z0-9-]+$/.test(f.key) ? `${window.location.origin}/api/public/yahoo?symbol=${encodeURIComponent(f.key.split(":")[0] ?? "")}&range=${f.key.split(":")[1] ?? ""}&custom=1` : null); return href ? [{ f, href }] : []; }).slice(0, 4);
      if (!bad.length) return;
      repairing = true;
      void Promise.all(bad.map(async ({ f, href }) => {
        tried.set(f.key, nowMs);
        const miss = () => { const cur = health.get(f.key); if (cur && !off) { health.set(f.key, { ...cur, tries: (cur.tries ?? 0) + 1 }); setFeeds([...health.values()]); } };
        try {
          const reply = await original.call(window, healUrl(href), { cache: "no-store" });
          if (!reply.ok || flag(reply) !== "matched") { miss(); return; }
          await consume(new URL(href), reply, true);
          if (off) return;
          const [symbol = "", range = ""] = f.key.split(":");
          window.dispatchEvent(new CustomEvent<HealDetail>(HEAL_EVENT, { detail: { symbol, range } }));
          document.querySelectorAll("iframe").forEach(frame => { try { frame.contentWindow?.postMessage({ type: "focused:heal", symbol }, window.location.origin); } catch { /* frame gone */ } });
        } catch { miss(); }
      })).finally(() => { repairing = false; });
    }, 15_000);
    return () => { off = true; if (window.fetch === wrapper) window.fetch = original; window.clearInterval(clock); window.clearInterval(check); window.clearInterval(repair); window.removeEventListener("message", message); window.removeEventListener("price-health-snapshot", snapshot); };
  }, [path]);
  // Focused's ring lives only in its framed navbar: it never floats while that page loads or after the navbar scrolls away.
  if (path === "/auth" || !now || (!slot && (away || (path === "/" && !seat)))) return null;
  const read = heartbeatRead(feeds, now), latestCheck = Math.max(0, ...feeds.map(f => f.checkedAt));
  const icon = <aside aria-label="Data heartbeat" className={slot ? "relative inline-flex" : seat ? "fixed z-40" : "fixed right-14 top-2 z-40"} style={!slot && seat ? { left: seat.left, top: seat.top } : undefined}>
    <button type="button" aria-label="Data heartbeat details" title={`${read.label} · seconds since latest check`} aria-expanded={open} onClick={() => setOpen(v => !v)} style={!slot && seat ? { width: seat.size, height: seat.size } : undefined} className={`relative grid size-9 shrink-0 place-items-center rounded-full opacity-65 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand ${COLOR[read.tone]}`}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 size-full" aria-hidden><circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.18" /><circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="72 24" className="motion-safe:animate-[spin_6s_linear_infinite] origin-center" /></svg>
      <span className={`${!slot && seat ? "text-[9px]" : "text-[10px]"} font-medium tabular-nums`}>{latestCheck ? `${Math.min(999, Math.max(0, Math.floor(now - latestCheck)))}s` : "—"}</span>
    </button>
    {open && <div className="fixed left-3 top-16 z-50 max-h-64 w-72 max-w-[calc(100vw-24px)] overflow-auto rounded-xl border border-border bg-card p-3 text-[11px] text-foreground shadow-box">
      <p className={`mb-1 font-bold ${COLOR[read.tone]}`}>{read.label}</p>
      <p>Checks the price feeds loaded on this page every minute while prices trade.</p>
      <p className="mt-1">Repairs itself: a failed, stale or unconfirmed feed is downloaded again past every saved copy, and the page takes the repaired prices. Prices are never estimated.</p>
      <p className="mt-1 text-muted-foreground">Second check compares separate Yahoo replies, not an independent exchange feed. Scan results are snapshots, not streaming candles.</p>
      {!feeds.length && <p className="mt-1">No price feed received on this page yet.</p>}
      {feeds.map(f => <p key={f.key} className="mt-1 tabular-nums">{f.key} · {f.status === "matched" ? "two copies match" : f.status}{f.healed ? " · repaired" : ""}{f.latest ? ` · ${new Date(f.latest * 1000).toLocaleString()}` : ""}</p>)}
    </div>}
  </aside>;
  return slot ? createPortal(icon, slot) : icon;
}