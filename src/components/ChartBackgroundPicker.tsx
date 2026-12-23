import { IconHint } from "@/components/trio/IconHint";
import { useState } from "react";
import { Lightbulb } from "lucide-react";
import { CHART_BGS, chartBackground, type ChartBgId } from "@/lib/chart-bg";

const TOOL = "h-7 min-w-7 rounded-full border border-border bg-muted px-2.5 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground";

/** The shared bulb: four chart-only backgrounds, with the page's standard surface first. */
export function ChartBackgroundPicker({ value, onChange, toolClass = TOOL }: { value: ChartBgId; onChange: (id: ChartBgId) => void; toolClass?: string }) {
  const [open, setOpen] = useState(false);
  const { tone } = chartBackground(value);
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1">
      <IconHint word="Background"><button type="button" aria-pressed={!!tone} aria-expanded={open} aria-label="Chart background colour" onClick={() => setOpen((on) => !on)} className={`${toolClass} grid shrink-0 place-items-center ${tone ? "border-brand! bg-brand! text-on-brand!" : ""}`}><Lightbulb className="size-[15px]" aria-hidden /></button></IconHint>
      {open && <span role="group" aria-label="Chart background colours" className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-1">
        {CHART_BGS.map((c) => <button key={c.id || "standard"} type="button" aria-pressed={value === c.id} aria-label={`${c.name} chart background`} title={c.name} onClick={() => { onChange(c.id); setOpen(false); }} style={c.bg ? { background: c.bg } : undefined} className={`size-5 shrink-0 rounded-full border border-chart-frame ${c.bg ? "" : "bg-(--chart-std)"} ${value === c.id ? "outline-2 outline-offset-1 outline-brand" : ""}`} />)}
      </span>}
    </span>
  );
}
