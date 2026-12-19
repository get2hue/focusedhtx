import { combinedLevelRings } from "@/lib/combined-level-rings";
import type { Levels } from "@/lib/trio";

/** Price progress, not entry signals or probabilities. */
export function LevelRings({ price, levels }: { price: number; levels: Levels }) {
  return <div role="group" aria-label="Price progress toward daily and premarket levels" className="grid min-w-0 grid-cols-4 gap-1.5">
    {combinedLevelRings(price, levels).map((r) => <div key={r.name} title={r.level == null ? `${r.name}: no price available` : `${r.name} ${r.level.toFixed(2)} · ${r.past ? "Price past level" : "Distance to level"} · not an entry signal`} className="flex min-w-0 items-center gap-1.5 rounded-full bg-card px-1.5 py-1">
      <svg role="progressbar" aria-label={`${r.name} price progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.fill * 100)} aria-valuetext={r.pct == null ? "Unavailable" : `${r.pct.toFixed(2)}% ${r.past ? "past" : "away"}`} viewBox="0 0 32 32" className={`size-7 shrink-0 ${r.high ? "text-long" : "text-short"}`}>
        <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.15" />
        <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3" pathLength="100" strokeDasharray={`${r.fill * 100} 100`} strokeLinecap="round" transform="rotate(-90 16 16)" />
        {r.past && <path d="m11 16 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <span className="min-w-0 text-[10px] font-bold leading-tight tabular-nums"><span className="block">{r.name}</span><span className={`block whitespace-nowrap ${r.past ? r.high ? "text-long" : "text-short" : "text-muted-foreground"}`}>{r.pct == null ? "—" : `${r.pct.toFixed(2)}%`}</span><span className="block text-[9px] font-medium text-muted-foreground">{r.pct == null ? "No data" : r.past ? "past" : "away"}</span></span>
    </div>)}
  </div>;
}
