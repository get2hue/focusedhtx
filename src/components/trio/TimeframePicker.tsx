import { ChevronDown, Star } from "lucide-react";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { sizeWord, TRIO, type Panel } from "@/lib/trio";
import { timeframeShortcuts } from "@/lib/combined-chart-prefs";

export type TimeframeFavoriteProps = { favorites: number[]; onFavorite: (panel: Panel, minutes: number) => void; favoritesReady: boolean };
export function TimeframePicker({ name, panel, size, onSize, favorites, onFavorite, favoritesReady }: TimeframeFavoriteProps & { name: string; panel: Panel; size: number; onSize: (panel: Panel, minutes: number) => void }) {
  const [open, setOpen] = useState(false);
  return <div className="flex min-w-0 items-center gap-1">
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${name} candle size`} className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground">
          <ChevronDown className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 max-w-[calc(100vw-24px)] p-1.5">
        <p className="px-2 py-1 text-xs text-muted-foreground">Star a size to keep it on the chart</p>
        <div role="group" aria-label={`${name} timeframe choices`}>
          {TRIO[panel].choices.map((m) => <div key={m} className="flex items-center gap-1">
            <button type="button" aria-pressed={size === m} onClick={() => { onSize(panel, m); setOpen(false); }} className={`min-h-11 flex-1 rounded-md px-3 text-left text-sm font-semibold ${size === m ? "bg-brand text-on-brand" : "hover:bg-accent hover:text-accent-foreground"}`}>{sizeWord(m)}</button>
            <button type="button" aria-label={`Favorite ${name} ${sizeWord(m)}`} aria-pressed={favorites.includes(m)} disabled={!favoritesReady} onClick={() => onFavorite(panel, m)} className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-40">
              <Star className={`size-5 ${favorites.includes(m) ? "fill-brand text-brand" : ""}`} aria-hidden />
            </button>
          </div>)}
        </div>
      </PopoverContent>
    </Popover>
    <div role="group" aria-label={`${name} timeframe shortcuts`} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
      {timeframeShortcuts(panel, favorites).map((m) => <button key={m} type="button" aria-label={`${name} ${sizeWord(m)}`} aria-pressed={size === m} onClick={() => onSize(panel, m)} className={`min-h-9 shrink-0 rounded-full px-2.5 text-[12.5px] font-bold ${size === m ? "bg-brand text-on-brand" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{sizeWord(m)}</button>)}
    </div>
  </div>;
}
