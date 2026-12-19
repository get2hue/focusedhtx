import { useEffect, useId, useState } from "react";
import { ChevronDown, CircleGauge } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { setupRingRead, type RingSetup } from "@/lib/combined-setup-rings";
import { combinedMarketStatus } from "@/lib/combined-market-status";
import { et } from "@/lib/elly/engine";

const TONES = { neutral: "text-muted-foreground", ready: "text-ready", long: "text-long", short: "text-short" };
/** Same-plan measurements, never level-status duplicates or entry signals. */
export function LevelRings({ setup, session }: { setup: RingSetup | null; session: string | null }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const tick = () => setNow(Date.now() / 1000); tick(); const timer = window.setInterval(tick, 15_000); return () => window.clearInterval(timer); }, []);
  const status = now == null ? null : combinedMarketStatus(now);
  const historical = now != null && (status?.label === "Market Closed" || status?.label === "Market opening" || session !== et(now).day);
  const read = setupRingRead(setup);
  return <div role="group" aria-label="Setup decision rings" className="min-w-0 bg-transparent">
    <button type="button" aria-label={open ? "Fold setup rings" : "Expand setup rings"} aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(v => !v)} className="grid min-h-8 w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 rounded-lg px-1 text-left focus-visible:outline-2 focus-visible:outline-brand">
      <CircleGauge className="size-4 text-brand" aria-hidden />
      <span className="min-w-0 truncate text-[11px] font-semibold"><span className="font-bold">Setup rings</span><span className="ml-2 text-muted-foreground">{read.instruction}</span></span>
      <ChevronDown className={`size-4 text-muted-foreground transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
    </button>
    {open && <div id={contentId} className="px-1 pb-2">
    <div className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] leading-4">
      <span className="font-bold text-muted-foreground">{historical ? `Last-session setup${session ? ` · ${session}` : ""}` : "Setup read"}{setup ? ` · ${setup.source} · ${setup.direction}` : ""}</span>
      <span className="font-semibold">{read.instruction}</span>
    </div>
    <div className="grid min-w-0 grid-cols-3 gap-1">
      {read.rings.map(r => <Popover key={r.name}><PopoverTrigger asChild>
        <button type="button" aria-label={`${r.name} details`} className="flex min-h-14 min-w-0 items-center gap-1.5 rounded-lg px-0.5 text-left focus-visible:outline-2 focus-visible:outline-brand sm:gap-3">
          <svg role="meter" aria-label={r.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.fill * 100)} aria-valuetext={`${r.value} · ${r.note}`} viewBox="0 0 32 32" className={`size-10 shrink-0 sm:size-12 ${TONES[r.tone]}`}>
            <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3.5" opacity="0.25" />
            <circle key={r.fill} className="setup-ring-fill" style={{ "--ring-fill": r.fill * 100 } as import("react").CSSProperties} cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3.5" pathLength="100" strokeDasharray={`${r.fill * 100} 100`} strokeLinecap="round" transform="rotate(-90 16 16)" />
          </svg>
          <span className="min-w-0 leading-tight"><span className="block whitespace-nowrap text-[9px] font-semibold text-muted-foreground">{r.name}</span><span className="block text-[11px] font-bold tabular-nums">{r.value}</span><span className="block text-[9px] text-muted-foreground">{r.note}</span></span>
        </button>
      </PopoverTrigger><PopoverContent className="w-72 max-w-[calc(100vw-24px)] text-xs leading-relaxed"><p className="mb-1 font-bold">{r.name}</p><p>{r.detail}</p></PopoverContent></Popover>)}
    </div>
    </div>}
  </div>;
}