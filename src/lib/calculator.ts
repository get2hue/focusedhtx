// Contract calculator maths. Money is kept in cents inside each step so the table never shows
// rounding drift.
export type SizingInput = { balance: number; contractCost: number; allocationPct: number; targetPct: number };
export type Sizing = { contracts: number; deployed: number; remaining: number; target: number };

const cents = (n: number) => Math.round(n * 100) / 100;
const clean = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/** Whole contracts the allocated share of the balance buys, what that costs, what is left and the day's target gain. */
export function sizePosition({ balance, contractCost, allocationPct, targetPct }: SizingInput): Sizing {
  const bal = clean(balance), cost = clean(contractCost);
  const budget = bal * Math.min(100, clean(allocationPct)) / 100;
  const contracts = cost > 0 ? Math.floor((budget + 1e-9) / cost) : 0;
  const deployed = cents(contracts * cost);
  return { contracts, deployed, remaining: cents(bal - deployed), target: cents(deployed * clean(targetPct) / 100) };
}

export type ProjectionRow = { day: number; start: number; contracts: number; deployed: number; gain: number; end: number };
export const MAX_PROJECTION_DAYS = 60;

/** Day-by-day compounding: each day starts with the previous day's end balance and hits the target. */
export function project(input: SizingInput, days: number): ProjectionRow[] {
  const rows: ProjectionRow[] = [];
  let start = cents(clean(input.balance));
  const n = Math.min(MAX_PROJECTION_DAYS, Math.max(0, Math.floor(clean(days))));
  for (let day = 1; day <= n; day++) {
    const s = sizePosition({ ...input, balance: start });
    const end = cents(start + s.target);
    rows.push({ day, start, contracts: s.contracts, deployed: s.deployed, gain: s.target, end });
    start = end;
  }
  return rows;
}

export type LogEntry = { id: string; date: string; day: number; contracts: number; start: number; end: number; notes: string };
export const entryPnl = (e: Pick<LogEntry, "start" | "end">) => cents(e.end - e.start);
export const totalPnl = (log: LogEntry[]) => cents(log.reduce((sum, e) => sum + entryPnl(e), 0));

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
export function logToCsv(log: LogEntry[]): string {
  const head = ["Date", "Day #", "Contracts", "Start balance", "End balance", "P&L", "Notes"];
  const rows = log.map((e) => [e.date, e.day, e.contracts, e.start.toFixed(2), e.end.toFixed(2), entryPnl(e).toFixed(2), e.notes]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}

/** Reads a typed amount such as "$10,000.50" or "30%". */
export function parseAmount(text: string): number {
  const n = Number(text.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}
export const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
