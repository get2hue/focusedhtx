import { useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { setupRingRead, type RingSetup } from "@/lib/combined-setup-rings";
import { combinedMarketStatus } from "@/lib/combined-market-status";
import { et } from "@/lib/elly/engine";

const TONES = { neutral: "text-muted-foreground", ready: "text-ready", long: "text-long", short: "text-short" };
/** Same-plan measurements, never level-status duplicates or entry signals. */
export function LevelRings({ setup, session }: { setup: RingSetup | null; session: string | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const tick = () => setNow(Date.now() / 1000); tick(); const timer = window.setInterval(tick, 15_000); return () => window.clearInterval(timer); }, []);
  const status = now == null ? null : combinedMarketStatus(now);
  const historical = now != null && (status?.label === "Market Closed" || status?.label === "Market opening" || session !== et(now).day);
  const read = setupRingRead(setup);
  return <div role="group" aria-label="Setup decision rings" className="min-w-0 rounded-xl border border-border bg-card px-2 py-1.5">
    <div className="mb-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] leading-4">
      <span className="font-bold text-muted-foreground">{historical ? `Last-session setup${session ? ` · ${session}` : ""}` : "Setup read"}{setup ? ` · ${setup.source} · ${setup.direction}` : ""}</span>
      <span className="font-semibold">{read.instruction}</span>
    </div>
    <div className="grid min-w-0 grid-cols-3 gap-1">
      {read.rings.map(r => <Popover key={r.name}><PopoverTrigger asChild>
        <button type="button" aria-label={`${r.name} details`} className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg px-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-brand">
          <svg role="meter" aria-label={r.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.fill * 100)} aria-valuetext={`${r.value} · ${r.note}`} viewBox="0 0 32 32" className={`size-8 shrink-0 ${TONES[r.tone]}`}>
            <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.15" />
            <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3" pathLength="100" strokeDasharray={`${r.fill * 100} 100`} strokeLinecap="round" transform="rotate(-90 16 16)" />
          </svg>
          <span className="min-w-0 leading-tight"><span className="block whitespace-nowrap text-[9px] font-semibold text-muted-foreground">{r.name}</span><span className="block text-[11px] font-bold tabular-nums">{r.value}</span><span className="block text-[9px] text-muted-foreground">{r.note}</span></span>
        </button>
      </PopoverTrigger><PopoverContent className="w-72 max-w-[calc(100vw-24px)] text-xs leading-relaxed"><p className="mb-1 font-bold">{r.name}</p><p>{r.detail}</p></PopoverContent></Popover>)}
    </div>
  </div>;
}