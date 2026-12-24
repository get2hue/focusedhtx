import { useEffect, useRef, useState } from "react";

// Reuse Focused's free, no-key sources; keep initials when none has this ticker.
const requests = new Map<string, Promise<string | null>>();

function TickerImage({ symbol, sources }: { symbol: string; sources: string[] }) {
  const [at, setAt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const source = sources[at];
  return <span aria-hidden="true" data-testid="ticker-icon" data-symbol={symbol} className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-[10px] font-bold text-muted-foreground">
    {!loaded && symbol.slice(0, 2)}
    {source && <img key={source} src={source} alt="" width={24} height={24} decoding="async" referrerPolicy="no-referrer" className={`absolute inset-0 size-6 object-contain ${loaded ? "" : "invisible"}`} onLoad={() => setLoaded(true)} onError={() => { setLoaded(false); setAt((value) => value + 1); }} />}
  </span>;
}

export function TickerIcon({ symbol }: { symbol: string }) {
  const holder = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [yahoo, setYahoo] = useState<string | null>(null);
  useEffect(() => {
    if (!holder.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "100px" });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    if (!requests.has(symbol)) requests.set(symbol, fetch(`/api/public/ticker-logo?symbol=${encodeURIComponent(symbol)}`)
      .then(async (response) => {
        if (!response.ok) return null;
        const data: unknown = await response.json();
        if (!data || typeof data !== "object" || !("logo" in data) || typeof data.logo !== "string") return null;
        try { const url = new URL(data.logo); return url.protocol === "https:" && url.hostname === "s.yimg.com" ? url.href : null; } catch { return null; }
      }).catch(() => null));
    void requests.get(symbol)?.then((url) => { if (active) setYahoo(url); });
    return () => { active = false; };
  }, [symbol, visible]);
  const safe = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/.test(symbol);
  const sources = [...(yahoo ? [yahoo] : []), ...(safe ? [`https://financialmodelingprep.com/image-stock/${encodeURIComponent(symbol)}.png`, `https://assets.parqet.com/logos/symbol/${encodeURIComponent(symbol)}?format=png`] : [])];
  return <span ref={holder} className="inline-flex size-6 shrink-0"><TickerImage key={`${symbol}:${yahoo ?? ""}`} symbol={symbol} sources={visible ? sources : []} /></span>;
}