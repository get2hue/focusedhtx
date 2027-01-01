import { IconHint } from "@/components/trio/IconHint";
import { createFileRoute } from "@tanstack/react-router";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BackToTop, PageSelect, ThemeBulb, usePageTheme, PageMenu } from "@/components/PageChrome";
import { entryPct, entryPnl, logToCsv, MAX_PROJECTION_DAYS, money, parseAmount, pct, project, sizePosition, totalPct, totalPnl, type LogEntry } from "@/lib/calculator";

const TITLE = "Calculator — contract sizing and session log";
const DESCRIPTION = "Work out how many option contracts your balance buys, see the compounding projection day by day, and keep a session log of each trading day.";

export const Route = createFileRoute("/_authenticated/calculator")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalculatorPage,
});

const INPUTS_KEY = "calculator.inputs";
const LOG_KEY = "calculator.log";
type Inputs = { balance: string; cost: string; allocation: string; target: string; days: string };
const DEFAULTS: Inputs = { balance: "10000", cost: "65", allocation: "100", target: "30", days: "10" };
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
const pnlTone = (n: number) => (n > 0 ? "text-long" : n < 0 ? "text-short" : "text-foreground");
const inputClass = "h-full w-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[16px] font-semibold tabular-nums outline-hidden";

// Every field is one box of the same height; the $ or % sits inside it, so all boxes line up.
function Field({ label, prefix, suffix, children }: { label: string; prefix?: string; suffix?: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1 text-[13px] font-semibold text-muted-foreground">
      {label}
      <span className="flex h-11 min-w-0 items-center gap-1.5 rounded-md border border-edge bg-card shadow-box px-3 text-foreground focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30">
        {prefix && <span aria-hidden className="text-[16px] font-semibold text-muted-foreground">{prefix}</span>}
        {children}
        {suffix && <span aria-hidden className="text-[16px] font-semibold text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  );
}

function Stat({ label, value, tone = "text-foreground" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-edge bg-card shadow-box outline-1 outline-black/40 outline-offset-2 p-3 sm:p-4">
      <dt className="text-[13px] font-semibold text-muted-foreground">{label}</dt>
      <dd className={`mt-1 truncate text-xl font-bold tabular-nums sm:text-2xl ${tone}`}>{value}</dd>
    </div>
  );
}

function Stepper({ label, value, onStep }: { label: string; value: string; onStep: (by: number) => void }) {
  const btn = "grid size-9 shrink-0 place-items-center rounded-full bg-muted";
  return (
    <div className="flex items-center justify-between gap-2 rounded-full border border-pill bg-card shadow-box p-1 text-[15px] font-semibold">
      <IconHint word={`Lower ${label.toLowerCase()}`}><button type="button" className={btn} aria-label={`Lower ${label.toLowerCase()}`} onClick={() => onStep(-1)}><Minus className="size-4" aria-hidden /></button></IconHint>
      <span className="min-w-[7.5rem] text-center tabular-nums">{label}: {value}</span>
      <IconHint word={`Raise ${label.toLowerCase()}`}><button type="button" className={btn} aria-label={`Raise ${label.toLowerCase()}`} onClick={() => onStep(1)}><Plus className="size-4" aria-hidden /></button></IconHint>
    </div>
  );
}

function CalculatorPage() {
  const [dark, toggleTheme] = usePageTheme();
  const [inputs, setInputs] = useState<Inputs>(DEFAULTS);
  // The projection follows today's inputs until its own steppers are used.
  const [projDays, setProjDays] = useState<number | null>(null);
  const [projTarget, setProjTarget] = useState<number | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState({ date: "", day: "1", contracts: "", start: "", end: "" });

  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(INPUTS_KEY) ?? "null");
      if (saved && typeof saved === "object") {
        const next = { ...DEFAULTS };
        for (const key of Object.keys(DEFAULTS) as (keyof Inputs)[]) {
          const v = (saved as Record<string, unknown>)[key];
          if (typeof v === "string") next[key] = v;
        }
        setInputs(next);
      }
      const savedLog: unknown = JSON.parse(window.localStorage.getItem(LOG_KEY) ?? "null");
      if (Array.isArray(savedLog)) {
        setLog(savedLog.filter((e): e is LogEntry => Boolean(e) && typeof e === "object" && typeof (e as LogEntry).id === "string" && typeof (e as LogEntry).date === "string"
          && [(e as LogEntry).day, (e as LogEntry).contracts, (e as LogEntry).start, (e as LogEntry).end].every((n) => typeof n === "number" && Number.isFinite(n))));
      }
    } catch { /* start fresh */ }
    setDraft((d) => ({ ...d, date: today() }));
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(INPUTS_KEY, JSON.stringify(inputs));
      window.localStorage.setItem(LOG_KEY, JSON.stringify(log));
    } catch { /* storage is optional */ }
  }, [loaded, inputs, log]);

  const base = { balance: parseAmount(inputs.balance), contractCost: parseAmount(inputs.cost), allocationPct: parseAmount(inputs.allocation), targetPct: parseAmount(inputs.target) };
  const sizing = sizePosition(base);
  const days = Math.min(MAX_PROJECTION_DAYS, Math.max(1, Math.round(projDays ?? (parseAmount(inputs.days) || 1))));
  const target = projTarget ?? base.targetPct;
  const rows = useMemo(() => project({ balance: base.balance, contractCost: base.contractCost, allocationPct: base.allocationPct, targetPct: target }, days),
    [base.balance, base.contractCost, base.allocationPct, target, days]);
  const total = totalPnl(log);
  const set = (key: keyof Inputs) => (e: { target: { value: string } }) => setInputs({ ...inputs, [key]: e.target.value });

  // Blank log fields fall back to the obvious value, so one tap on "Add entry" is enough.
  const last = log[log.length - 1];
  const fallbackStart = last ? last.end : base.balance;
  const startText = draft.start || fallbackStart.toFixed(2);
  const contractsText = draft.contracts || String(sizePosition({ ...base, balance: parseAmount(startText) }).contracts);
  const endText = draft.end;
  const canAdd = endText.trim() !== "" && draft.date !== "";
  const addEntry = () => {
    if (!canAdd) return;
    const day = Math.max(1, Math.round(parseAmount(draft.day) || 1));
    const entry: LogEntry = { id: `${Date.now()}-${log.length}`, date: draft.date, day, contracts: Math.max(0, Math.round(parseAmount(contractsText))), start: parseAmount(startText), end: parseAmount(endText) };
    setLog([...log, entry]);
    setDraft({ date: draft.date, day: String(day + 1), contracts: "", start: "", end: "" });
  };
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([logToCsv(log)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "session-log.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const card = "grid gap-4 rounded-xl border border-edge bg-card shadow-box outline-1 outline-black/40 outline-offset-2 p-4 sm:p-6";
  const th = "px-2 py-2 text-right font-semibold first:text-left sm:px-3";
  const td = "px-2 py-2.5 text-right tabular-nums first:text-left sm:px-3";
  // Columns left out on a phone so each table fits the screen without sideways scrolling.
  const hideSm = "hidden sm:table-cell";
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3 relative z-10">
        <PageSelect page="calculator" />
        <PageMenu><ThemeBulb dark={dark} onToggle={toggleTheme} /></PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1000px] gap-5 px-3 py-5 sm:px-6 sm:py-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Contract Calculator</h1>
          <p className="mt-1 text-[14.5px] text-muted-foreground">How many contracts to buy today, where compounding takes you, and a log of each session.</p>
        </div>

        <section aria-labelledby="inputs-h" className={card}>
          <h2 id="inputs-h" className="text-lg font-bold">Today's inputs</h2>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
            <Field label="Starting balance" prefix="$"><input className={inputClass} inputMode="decimal" value={inputs.balance} onChange={set("balance")} /></Field>
            <Field label="Contract cost" prefix="$"><input className={inputClass} inputMode="decimal" value={inputs.cost} onChange={set("cost")} /></Field>
            <Field label="Allocation" suffix="%"><input className={inputClass} inputMode="decimal" value={inputs.allocation} onChange={set("allocation")} /></Field>
            <Field label="Daily target" suffix="%"><input className={inputClass} inputMode="decimal" value={inputs.target} onChange={(e) => { set("target")(e); setProjTarget(null); }} /></Field>
            <Field label="Projection days" suffix="days"><input className={inputClass} inputMode="numeric" value={inputs.days} onChange={(e) => { set("days")(e); setProjDays(null); }} /></Field>
          </div>
        </section>

        <section aria-labelledby="sizing-h" className={card}>
          <h2 id="sizing-h" className="text-lg font-bold">Position sizing</h2>
          <dl className="grid grid-cols-2 gap-3 sm:gap-4">
            <Stat label="Contracts" value={sizing.contracts.toLocaleString("en-US")} />
            <Stat label="Deployed capital" value={money(sizing.deployed)} />
            <Stat label="Remaining cash" value={money(sizing.remaining)} />
            <Stat label="Daily target" value={money(sizing.target)} tone="text-long" />
          </dl>
          {sizing.contracts === 0 && <p className="text-[13.5px] font-semibold text-ready">This balance and allocation do not cover one contract at that cost.</p>}
        </section>

        <section aria-labelledby="projection-h" className={card}>
          <h2 id="projection-h" className="text-lg font-bold">Compounding projection</h2>
          <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[auto_auto_1fr]">
            <Stepper label="Days" value={String(days)} onStep={(by) => setProjDays(Math.min(MAX_PROJECTION_DAYS, Math.max(1, days + by)))} />
            <Stepper label="Target" value={`${target.toFixed(1)}%`} onStep={(by) => setProjTarget(Math.max(0, Math.round((target + by) * 10) / 10))} />
            {(projDays !== null || projTarget !== null) && (
              <button type="button" onClick={() => { setProjDays(null); setProjTarget(null); }} className="justify-self-start rounded-full border border-pill bg-card shadow-box px-4 py-2 text-[13px] font-semibold sm:justify-self-end">Use today's inputs</button>
            )}
          </div>
          <div role="region" aria-label="Compounding projection, scroll horizontally for all columns" tabIndex={0} className="overflow-x-auto rounded-lg border border-edge bg-card shadow-box">
            <table className="w-full text-[13px] sm:text-[14px]">
              <thead className="text-muted-foreground">
                <tr>{["Day", "Start", "Contracts", "Deployed", "Gain", "End"].map((h) => <th key={h} className={`${th} ${h === "Start" || h === "Deployed" ? hideSm : ""}`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.day} className="border-t border-divider">
                    <td className={td}>{r.day}</td>
                    <td className={`${td} ${hideSm}`}>{money(r.start)}</td>
                    <td className={td}>{r.contracts.toLocaleString("en-US")}</td>
                    <td className={`${td} ${hideSm}`}>{money(r.deployed)}</td>
                    <td className={`${td} font-semibold text-long`}>{money(r.gain)}</td>
                    <td className={`${td} font-bold`}>{money(r.end)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[13px] text-muted-foreground">A projection, not a promise: it assumes every day hits the target with no losing days.</p>
        </section>

        <section aria-labelledby="log-h" className={card}>
          <h2 id="log-h" className="text-lg font-bold">Session log</h2>
          <form onSubmit={(e) => { e.preventDefault(); addEntry(); }} className="grid gap-4">
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 sm:gap-x-4">
              <Field label="Date"><input type="date" className={inputClass} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></Field>
              <Field label="Day #"><input className={inputClass} inputMode="numeric" value={draft.day} onChange={(e) => setDraft({ ...draft, day: e.target.value })} /></Field>
              <Field label="Contracts"><input className={inputClass} inputMode="numeric" value={draft.contracts} placeholder={contractsText} onChange={(e) => setDraft({ ...draft, contracts: e.target.value })} /></Field>
              <Field label="Start balance" prefix="$"><input className={inputClass} inputMode="decimal" value={draft.start} placeholder={startText} onChange={(e) => setDraft({ ...draft, start: e.target.value })} /></Field>
              <Field label="End balance" prefix="$"><input className={inputClass} inputMode="decimal" value={draft.end} placeholder="Type it in" onChange={(e) => setDraft({ ...draft, end: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-2 items-center gap-3 sm:flex sm:gap-4">
              <button type="submit" disabled={!canAdd} className="col-span-2 h-11 rounded-md bg-long shadow-box px-5 text-[15px] font-bold text-background disabled:opacity-50">Add entry</button>
              <p className={`text-[16px] sm:ml-auto font-bold tabular-nums ${pnlTone(total)}`}>Total P&L: {money(total)}{log.length > 0 && <span data-testid="total-pct"> ({pct(totalPct(log))})</span>}</p>
              <button type="button" onClick={exportCsv} disabled={!log.length} className="justify-self-end rounded-full border border-pill bg-card shadow-box px-4 py-2 text-[13px] font-semibold disabled:opacity-50">Export CSV</button>
            </div>
          </form>
          {log.length === 0 ? (
            <p className="text-[14.5px] text-muted-foreground">No entries yet. Type today's end balance and press Add entry.</p>
          ) : (
            <div role="region" aria-label="Session log, scroll horizontally for all columns" tabIndex={0} className="overflow-x-auto rounded-lg border border-edge bg-card shadow-box">
              <table className="w-full text-[13px] sm:text-[14px]">
                <thead className="text-muted-foreground">
                  <tr>{["Date", "Day", "Contracts", "Start", "End", "P&L", "Percentage", ""].map((h) => <th key={h} className={`${th} ${h === "Contracts" || h === "Start" ? hideSm : ""}`}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {log.map((e) => (
                    <tr key={e.id} className="border-t border-divider">
                      <td className={td}>{e.date}</td>
                      <td className={td}>{e.day}</td>
                      <td className={`${td} ${hideSm}`}>{e.contracts.toLocaleString("en-US")}</td>
                      <td className={`${td} ${hideSm}`}>{money(e.start)}</td>
                      <td className={td}>{money(e.end)}</td>
                      <td className={`${td} font-bold ${pnlTone(entryPnl(e))}`}>{money(entryPnl(e))}</td>
                      <td className={`${td} font-bold ${pnlTone(entryPnl(e))}`}>{pct(entryPct(e))}</td>
                      <td className="px-2 py-1 text-right">
                        <IconHint word="Delete entry"><button type="button" aria-label={`Delete day ${e.day} entry`} onClick={() => setLog(log.filter((x) => x.id !== e.id))} className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"><Trash2 className="size-4" aria-hidden /></button></IconHint>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[13px] text-muted-foreground">The log is saved in this browser on this device only.</p>
        </section>
      </main>
      <BackToTop />
    </div>
  );
}
