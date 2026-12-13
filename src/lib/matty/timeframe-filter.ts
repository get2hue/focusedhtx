import { TF_NAME, type Tf } from "./engine";

export const TIMEFRAMES = Object.keys(TF_NAME) as Tf[];

export function selectedTimeframes(values: readonly string[]): Tf[] {
  return TIMEFRAMES.filter((tf) => values.includes(tf));
}

export function matchesTimeframe(tf: Tf, selected: readonly Tf[]): boolean {
  return selected.length === 0 || selected.includes(tf);
}