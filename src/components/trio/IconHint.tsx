import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/** No extra layout element: hints appear on pointer hover and keyboard focus. */
export function IconHint({ word, children }: { word: string; children: ReactElement }) {
  return <TooltipProvider delayDuration={150}><Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent>{word}</TooltipContent></Tooltip></TooltipProvider>;
}