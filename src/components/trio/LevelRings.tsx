import { IconHint } from "@/components/trio/IconHint";
import { useEffect, useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { setupRingRead, type RingSetup } from "@/lib/combined-setup-rings";
import { combinedMarketStatus } from "@/lib/combined-market-status";
import { et } from "@/lib/elly/engine";

const TONES = { neutral: "text-muted-foreground", ready: "text-ready", long: "text-long", short: "text-short" };
/** Same-plan measurements, never level-status duplicates or entry signals. */
export function LevelRings({ setup, session, waiting = "" }: { setup: RingSetup | null; session: string | null; waiting?: string }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const tick = () => setNow(Date.now() / 1000); tick(); const timer = window.setInterval(tick, 15_000); return () => window.clearInterval(timer); }, []);
  const status = now == null ? null : combinedMarketStatus(now);
  const historical = now != null && (status?.label === "Market Closed" || status?.label === "Market opening" || session !== et(now).day);
  const read = setupRingRead(setup, waiting);
  const context = `${historical ? `Last-session setup${session ? ` · ${session}` : ""}` : "Setup read"}${setup ? ` · ${setup.source} · ${setup.direction}` : ""} · ${read.instruction}`;
  return <div role="group" aria-label="Setup decision rings" className="@container grid h-8 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 bg-transparent">
    <span data-testid="setup-instruction" title={context} className={`col-start-1 row-start-1 min-w-0 truncate text-[11px] leading-6 ${open ? "hidden" : ""}`}><span className="font-bold">{read.instruction}</span>{setup && !read.instruction.startsWith("No ") && <span className="ml-1.5 text-muted-foreground">· {setup.direction}{historical ? " · Last session" : ""}</span>}</span>
    <IconHint word="Rings"><button type="button" aria-label={open ? "Fold setup rings" : "Expand setup rings"} aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(v => !v)} className="col-start-2 row-start-1 grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand">
      {open ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
    </button></IconHint>
    {open && <div id={contentId} title={context} className="col-start-1 row-start-1 min-w-0">
    <span className="sr-only">{context}</span>
    <div className="grid min-w-0 grid-cols-3 gap-1">
      {read.rings.map(r => <Popover key={r.name}><PopoverTrigger asChild>
        <button type="button" aria-label={`${r.name} details`} className="flex h-8 min-w-0 items-center justify-center gap-0.5 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-brand @[300px]:gap-1.5">
          <svg role="meter" aria-label={r.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.fill * 100)} aria-valuetext={`${r.value} · ${r.note}`} viewBox="0 0 32 32" className={`size-5 shrink-0 @[300px]:size-7 ${TONES[r.tone]}`}>
            <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3.5" opacity="0.25" />
            <circle key={r.fill} className="setup-ring-fill" style={{ "--ring-fill": r.fill * 100 } as import("react").CSSProperties} cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3.5" pathLength="100" strokeDasharray={`${r.fill * 100} 100`} strokeLinecap="round" transform="rotate(-90 16 16)" />
          </svg>
          <span className="min-w-0 leading-tight"><span className="block text-[9px] font-semibold text-muted-foreground">{r.name}</span><span className="block text-[10px] font-bold tabular-nums @[300px]:text-[11px]">{r.value}</span></span>
        </button>
      </PopoverTrigger><PopoverContent className="w-72 max-w-[calc(100vw-24px)] text-xs leading-relaxed"><p className="mb-1 font-bold">{r.name}</p><p>{r.detail}</p></PopoverContent></Popover>)}
    </div>
    </div>}
  </div>;
}