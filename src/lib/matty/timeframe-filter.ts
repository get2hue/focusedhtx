import { TF_NAME, type Tf } from "./engine";

export const TIMEFRAMES = Object.keys(TF_NAME) as Tf[];

export function selectedTimeframes(values: readonly string[]): Tf[] {
  const latest = values.filter((value): value is Tf => TIMEFRAMES.includes(value as Tf)).at(-1);
  return latest ? [latest] : [];
}

export function matchesTimeframe(tf: Tf, selected: readonly Tf[]): boolean {
  return selected.length === 0 || selected.includes(tf);
}