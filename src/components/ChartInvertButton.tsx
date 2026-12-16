import { FlipVertical2 } from "lucide-react";

const TOOL = "h-7 w-7 rounded-full border border-border bg-muted text-muted-foreground hover:text-foreground";

/** The invert icon beside the bulb, as on Combined: one click turns the page's charts upside down on black. */
export function ChartInvertButton({ on, onToggle, toolClass = TOOL }: { on: boolean; onToggle: () => void; toolClass?: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label="Invert the charts" title={on ? "Turn the charts the right way up" : "Invert the charts: upside down on black, candle colours swapped"} onClick={onToggle}
      className={`${toolClass} grid shrink-0 place-items-center ${on ? "border-brand! bg-brand! text-on-brand!" : ""}`}><FlipVertical2 className="size-[15px]" aria-hidden /></button>
  );
}
