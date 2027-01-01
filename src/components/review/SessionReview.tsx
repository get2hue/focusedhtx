// Session review, shown as a tab of the Account page: what the four pages' rules fired each session, what reached
// the user in time, and what keeps repeating. Reads only: it never changes an entry, an alert or a signal.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { POTTER_ALL } from "@/lib/potter/watchlist";
import { etMoment, PAGE_NAME, recentSessions, REVIEW_PAGES, SESSION_CONFIG, sessionAt, type ReviewPage, type Verdict } from "@/lib/session/log";
import { findPatterns, stats, type Finding, type Row } from "@/lib/session/patterns";
import { loadReplays, loadReview, saveReplay } from "@/lib/session/store";

/** A replay that could not read more tickers than this is tried again on the next visit. */
const MAX_FAILED = 10;
const VERDICT_WORD: Record<Verdict, string> = { CALLED: "Called", LATE: "Late", MISSED: "Missed", SEEN: "Listed, not called", AWAY: "Not watching", UNCONFIRMED: "Not confirmed" };
const VERDICT_NOTE: Record<Verdict, string> = {
  CALLED: "Shown in time.", LATE: "Shown, but after the time allowed.", MISSED: "Fired while you were watching it and never shown in time.",
  SEEN: "Listed in a waiting lane, but its entry was never called.", AWAY: "Fired while the page was closed, or on a ticker that was not on the open tab.", UNCONFIRMED: "Alerted live, but the finished candles do not give this entry.",
};
/** The filters over the day's entries: what was not called first. */
const FILTERS: { id: string; label: string; has: (v: Verdict) => boolean }[] = [
  { id: "missed", label: "Missed", has: (v) => v === "MISSED" },
  { id: "late", label: "Late", has: (v) => v === "LATE" || v === "SEEN" },
  { id: "called", label: "Called", has: (v) => v === "CALLED" },
  { id: "away", label: "Not watching", has: (v) => v === "AWAY" },
  { id: "unconfirmed", label: "Not confirmed", has: (v) => v === "UNCONFIRMED" },
  { id: "all", label: "All", has: () => true },
];
/** What each word on this page means, in the order the bars are drawn. */
const MEANING: [string, string, string][] = [
  ["Called", "The page showed you the entry in time to take it.", "bg-long"],
  ["Late", "It showed, but after the time allowed.", "bg-ready"],
  ["Missed", "You were watching and it never showed in time.", "bg-short"],
  ["Not watching", "The page was closed or hidden, or the ticker was not on your open tab.", "bg-(--dd-fg3)"],
];
/** How soon after an entry fires the page must show it to count as called. */
const IN_TIME: Record<ReviewPage, string> = {
  focused: `In time = shown within ${SESSION_CONFIG.calledMin.focused} minutes of firing`, potter: `In time = shown within ${SESSION_CONFIG.calledMin.potter} minutes of firing`,
  matty: `In time = shown within ${SESSION_CONFIG.calledMin.matty} minutes of firing`, ellyd: "In time = in the Enter now lane while the entry could still be taken",
};
/** What to do with a finding, in the order the page lists them. */
const ACTIONS: { id: Finding["action"]; title: string; note: string }[] = [
  { id: "REWRITE", title: "Rewrite", note: "Kept failing on two sessions or more." },
  { id: "REVIEW", title: "Review", note: "Worth a look before it repeats." },
  { id: "KEEP", title: "Keep", note: "Reaches target more often than the rest." },
];
/** Entries listed per page. */
const ROWS_STEP = 10, FINDINGS_STEP = 3;
const etTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayWord = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");
const rise = (i: number) => ({ "--i": i }) as CSSProperties;
const readList = (key: string): string[] => {
  try { const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};

const ghost = "inline-flex h-10 items-center gap-2 rounded-full border border-(--dd-line) px-4 text-[13px] font-medium text-(--dd-fg) transition-colors hover:bg-(--dd-surface) disabled:opacity-50";
const pager = "grid size-10 place-items-center rounded-full bg-brand text-on-brand transition-opacity hover:opacity-90 disabled:opacity-35";
const tabBtn = (on: boolean) => `h-10 shrink-0 whitespace-nowrap border-b-2 px-1 text-[13.5px] transition-colors ${on ? "border-(--dd-fg) font-bold text-(--dd-fg)" : "border-transparent font-medium text-(--dd-fg2) hover:text-(--dd-fg)"}`;

export default function SessionReview() {
  const queryClient = useQueryClient();
  // The sessions are known from the calendar, so the page lists them at once and loads the picked one first.
  const [session, setSession] = useState<ReturnType<typeof sessionAt> | null>(null);
  const [days, setDays] = useState<string[]>([]);
  useEffect(() => { const now = Date.now() / 1000; setSession(sessionAt(now)); setDays(recentSessions(now, SESSION_CONFIG.days)); }, []);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : days[0] ?? "";
  const one = useQuery({ queryKey: ["session-review", "day", day], queryFn: () => loadReview([day]), enabled: Boolean(day), staleTime: 60_000 });
  const all = useQuery({ queryKey: ["session-review", "all", days], queryFn: () => loadReview(days), enabled: days.length > 0, staleTime: 5 * 60_000 });
  const replays = useQuery({ queryKey: ["session-review", "replays", days], queryFn: () => loadReplays(days), enabled: days.length > 0, staleTime: 60_000 });
  const rows = all.data, isLoading = one.isLoading, isError = one.isError;
  const [filter, setFilter] = useState<string | null>(null);
  const [onlyPage, setOnlyPage] = useState<ReviewPage | null>(null);
  const entriesRef = useRef<HTMLElement>(null);
  const [at, setAt] = useState(0);
  const [job, setJob] = useState<{ page: "potter" | "matty"; done: number; total: number } | null>(null);
  const [note, setNote] = useState("");
  const running = useRef(false);

  // The picked session shows as soon as its own rows arrive; the ten-session record follows for the patterns.
  const dayRows = useMemo(() => one.data ?? rows?.filter((r) => r.day === day) ?? [], [one.data, rows, day]);
  const patterns = useMemo(() => findPatterns(rows ?? []), [rows]);
  const sessions = useMemo(() => new Set((rows ?? []).map((r) => r.day)).size, [rows]);
  const total = useMemo(() => stats(dayRows), [dayRows]);
  const done = (d: string, page: "potter" | "matty") => Boolean(replays.data?.has(`${d}:${page}`));

  /** Potter and Matty are replayed here: their rules are run again at every candle close of the session.
   *  A finished replay of a closed session is recorded with the account, so no device repeats it. */
  const replay = useCallback(async (target: string, pages: readonly ("potter" | "matty")[]) => {
    if (running.current || !pages.length) return;
    running.current = true;
    setNote("");
    try {
      // The two engines are only needed for a replay, so they load with it.
      const { scoreMatty, scorePotter } = await import("@/lib/session/score");
      const closed = Date.now() / 1000 >= etMoment(target, 960), said: string[] = [];
      let failed = 0;
      for (const page of pages) {
        const r = await (page === "potter" ? scorePotter : scoreMatty)(target, [...POTTER_ALL, ...readList(`${page}.extra`)], (n, of) => setJob({ page, done: n, total: of }));
        failed += r.failed;
        said.push(`${r.entries} ${PAGE_NAME[page]}`);
        // Only a closed session is final, and only a replay that read nearly every ticker counts as done.
        if (closed && r.failed <= MAX_FAILED) await saveReplay(page, target, r.entries, r.failed);
      }
      setNote(`Replayed ${dayWord(target)}: ${said.join(" and ")} entries${failed ? `; prices for ${failed} tickers did not load, so it will be tried again` : ""}.`);
      await queryClient.invalidateQueries({ queryKey: ["session-review"] });
    } catch (e) {
      console.error("Session review: the replay failed", e);
      setNote("The replay could not finish. Try again.");
    } finally { running.current = false; setJob(null); }
  }, [queryClient]);

  // The newest closed session is replayed by itself, one time; a page cut short or never reached is picked up on the next visit.
  useEffect(() => {
    if (!session?.closed || !replays.data) return;
    const todo = (["potter", "matty"] as const).filter((p) => !replays.data.has(`${session.day}:${p}`));
    if (todo.length) void replay(session.day, todo);
  }, [session, replays.data, replay]);
  const refetch = () => { void one.refetch(); void all.refetch(); void replays.refetch(); };

  const scoped = useMemo(() => (onlyPage ? dayRows.filter((r) => r.page === onlyPage) : dayRows), [dayRows, onlyPage]);
  // Until a filter is picked the list opens on what most needs a look: missed, then late, then everything.
  const active = FILTERS.find((f) => f.id === filter) ?? FILTERS.find((f) => (f.id === "missed" || f.id === "late") && scoped.some((r) => f.has(r.verdict))) ?? FILTERS.at(-1)!;
  /** A count on a page's line opens that page's entries of that kind. */
  const show = (page: ReviewPage, id: string) => { setOnlyPage(page); setFilter(id); setAt(0); entriesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const listed = useMemo(() => scoped.filter((r) => active.has(r.verdict)).sort((a, b) => Number(b.result === "WIN") - Number(a.result === "WIN") || (b.bestPct ?? 0) - (a.bestPct ?? 0)), [scoped, active]);
  const pages = Math.max(1, Math.ceil(listed.length / ROWS_STEP)), pageNo = Math.min(at, pages - 1), first = pageNo * ROWS_STEP;
  const live = Boolean(session?.open && day === session.day);
  const decided = total.wins + total.losses;
  const th = "dd-label px-3 py-3 text-left first:pl-0 last:pr-0";
  const td = "px-3 py-3 align-top text-[13.5px] first:pl-0 last:pr-0";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 sm:gap-6">
      <h1 className="sr-only">Session review</h1>
      <div className="dd-rise grid grid-cols-[minmax(0,1fr)] gap-2">
        <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <nav aria-label="Session" className="-mx-4 flex gap-5 dd-scroll overflow-x-auto px-4 sm:mx-0 sm:px-0">
            {days.map((d) => <button key={d} type="button" aria-pressed={d === day} onClick={() => { setPicked(d); setOnlyPage(null); setAt(0); }} className={tabBtn(d === day)}>{dayWord(d)}</button>)}
          </nav>
          <button type="button" disabled={job != null || !day} onClick={() => void replay(day, ["potter", "matty"])} className={`${ghost} justify-self-start`}>
            <RefreshCw className={`size-3.5 ${job ? "animate-spin" : ""}`} aria-hidden />{job ? `Replaying ${PAGE_NAME[job.page]} ${job.done} / ${job.total}` : "Replay Potter and Matty"}
          </button>
        </div>
        {(isError || isLoading || note || live) && (
          <p role="status" className="text-[13px] text-(--dd-fg2)">
            {isError ? <>The review did not load. <button type="button" className="font-bold text-(--dd-fg) underline" onClick={refetch}>Try again</button></>
              : isLoading ? "Loading the review…"
              : note || "The session is still trading: this is the day so far. Potter and Matty are replayed after the close."}
          </p>
        )}
      </div>

      <section aria-label="The session in numbers" className="dd-card dd-rise grid grid-cols-2 divide-(--dd-line) max-lg:[&>*:nth-child(-n+2)]:border-b max-lg:[&>*:nth-child(-n+2)]:border-(--dd-line) max-lg:[&>*:nth-child(odd)]:border-r max-lg:[&>*:nth-child(odd)]:border-(--dd-line) lg:grid-cols-4 lg:divide-x" style={rise(1)}>
        <Figure label="Fired while watching" value={String(total.watched)} note={`${total.entries} fired in all`} />
        <Figure label="Called in time" value={share(total.called, total.watched)} note={`${total.called} of ${total.watched}`} />
        <Figure label="Late or missed" value={String(total.notCalled)} note={total.winsNotCalled ? `${total.winsNotCalled} of them reached target` : "none reached target"} warn={total.notCalled > 0} />
        <Figure label="Reached target" value={share(total.wins, decided)} note={decided ? `${total.wins} of ${decided} finished` : "none finished yet"} />
      </section>

      <section aria-labelledby="pages-h" className="dd-rise grid gap-3" style={rise(2)}>
        <h2 id="pages-h" className="text-[18px] font-bold">By page</h2>
        <div className="dd-card divide-y divide-(--dd-line)">
          <dl className="grid gap-x-6 gap-y-1 px-4 py-3 text-[12.5px] leading-[1.45] sm:grid-cols-2 sm:px-6 xl:grid-cols-4">
            {MEANING.map(([word, means, tone]) => <div key={word} className="min-w-0"><dt className="flex items-center gap-1.5 font-bold"><i className={`size-2 shrink-0 rounded-full ${tone}`} aria-hidden />{word}</dt><dd className="text-(--dd-fg2)">{means}</dd></div>)}
          </dl>
          {REVIEW_PAGES.map((p) => <PageLine key={p} page={p} rows={dayRows.filter((r) => r.page === p)} live={live} replayed={p === "potter" || p === "matty" ? done(day, p) : true} onShow={(id) => show(p, id)} />)}
        </div>
        <p className="text-[12.5px] text-(--dd-fg2)">Tap a number to list those entries below.</p>
      </section>

      <section aria-labelledby="patterns-h" className="dd-rise grid gap-3" style={rise(3)}>
        <div>
          <h2 id="patterns-h" className="text-[18px] font-bold">What keeps repeating</h2>
          <p className="mt-0.5 text-[13px] text-(--dd-fg2)">{all.isLoading ? "Reading the last ten sessions…" : sessions === 0 ? "No judged session yet." : `Counted over ${sessions} ${sessions === 1 ? "session" : "sessions"} on all four pages, from your own entries.`}</p>
        </div>
        {all.isLoading ? null : patterns.length === 0 ? (
          <p className="dd-card px-4 py-3 text-[14px] text-(--dd-fg2) sm:px-6">{sessions === 0 ? "Patterns appear once a session has been recorded and judged." : "Nothing stands out yet: no group of entries is missed, stopped out or reaching target often enough to count as a pattern."}</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            {ACTIONS.map((a) => <FindingList key={a.id} title={a.title} note={a.note} items={patterns.filter((f) => f.action === a.id)} accent={a.id === "REWRITE"} />)}
          </div>
        )}
      </section>

      <section ref={entriesRef} aria-labelledby="entries-h" className="dd-rise grid scroll-mt-4 grid-cols-[minmax(0,1fr)] gap-4" style={rise(4)}>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id="entries-h" className="text-[18px] font-bold">{onlyPage ? `${PAGE_NAME[onlyPage]} entries` : "Entries"} on {day ? dayWord(day) : "this session"}</h2>
          {onlyPage && <button type="button" onClick={() => { setOnlyPage(null); setAt(0); }} className="text-[13px] font-bold underline underline-offset-4">Show all pages</button>}
        </div>
        <div className="dd-card px-4 sm:px-6">
          <div role="group" aria-label="Filter entries" className="-mx-4 flex gap-5 dd-scroll overflow-x-auto border-b border-(--dd-line) px-4 sm:-mx-6 sm:px-6">
            {FILTERS.map((f) => {
              const n = scoped.filter((r) => f.has(r.verdict)).length;
              return <button key={f.id} type="button" aria-pressed={f.id === active.id} onClick={() => { setFilter(f.id); setAt(0); }} className={tabBtn(f.id === active.id)}>{f.label} <span className="dd-mono font-normal text-(--dd-fg2)">{n}</span></button>;
            })}
          </div>
          {listed.length === 0 ? (
            <p className="py-6 text-[14px] text-(--dd-fg2)">{scoped.length === 0 ? "Nothing is recorded for this session yet. Entries are kept while a page is open during market hours, and judged after the close." : "No entries under this filter."}</p>
          ) : (
            <div className="dd-scroll overflow-x-auto">
              <table className="w-full border-collapse">
                <thead><tr className="border-b border-(--dd-line)">
                  <th className={th}>Ticker</th><th className={th}>Page</th><th className={`${th} hidden sm:table-cell`}>Setup</th><th className={th}>Fired</th><th className={th}>Live</th><th className={`${th} text-right`}>Result</th>
                </tr></thead>
                <tbody>
                  {listed.slice(first, first + ROWS_STEP).map((r) => (
                    <tr key={`${r.page}:${r.symbol}:${r.dir}:${r.setup}:${r.tf}:${r.firedAt}`} className="border-b border-(--dd-line) last:border-0">
                      <td className={td}><span className="font-bold">{r.symbol}</span><span className={`ml-2 text-[12px] font-medium ${r.dir === "LONG" ? "text-long" : "text-short"}`}>{r.dir === "LONG" ? "Long" : "Short"}</span></td>
                      <td className={td}>{PAGE_NAME[r.page]}<div className="text-[12.5px] text-(--dd-fg2) sm:hidden">{[r.tf, r.setup].filter(Boolean).join(" · ")}</div></td>
                      <td className={`${td} hidden text-(--dd-fg2) sm:table-cell`}>{[r.tf, r.setup].filter(Boolean).join(" · ")}</td>
                      <td className={`${td} dd-mono`}>{r.firedAt == null ? "—" : etTime.format(r.firedAt * 1000)}</td>
                      <td className={td}><span title={VERDICT_NOTE[r.verdict]} className={`whitespace-nowrap ${r.verdict === "MISSED" ? "font-bold text-short" : r.verdict === "CALLED" ? "font-bold text-long" : r.verdict === "LATE" || r.verdict === "SEEN" ? "font-bold" : "text-(--dd-fg2)"}`}>{VERDICT_WORD[r.verdict]}</span>
                        {r.delayMin != null && <div className="dd-mono mt-0.5 text-[12.5px] text-(--dd-fg2)">{r.delayMin} min after</div>}</td>
                      <td className={`${td} text-right`}><span className={r.result === "WIN" ? "font-bold text-long" : r.result === "LOSS" ? "font-bold text-short" : "text-(--dd-fg2)"}>{r.result === "WIN" ? "Target" : r.result === "LOSS" ? "Stopped" : "Open"}</span>
                        {r.bestPct != null && <div className="dd-mono text-[12.5px] text-(--dd-fg2)">best {r.bestPct >= 0 ? "+" : ""}{r.bestPct}%</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {listed.length > ROWS_STEP && (
            <div className="flex items-center justify-between gap-3 border-t border-(--dd-line) py-3">
              <p className="dd-mono text-[12.5px] text-(--dd-fg2)">{first + 1}–{Math.min(first + ROWS_STEP, listed.length)} of {listed.length}</p>
              <div className="flex gap-2">
                <button type="button" aria-label="Previous ten entries" disabled={pageNo === 0} onClick={() => setAt(pageNo - 1)} className={pager}><ChevronLeft className="size-4" aria-hidden /></button>
                <button type="button" aria-label="Next ten entries" disabled={pageNo >= pages - 1} onClick={() => setAt(pageNo + 1)} className={pager}><ChevronRight className="size-4" aria-hidden /></button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function Figure({ label, value, note, warn = false }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div className="min-w-0 px-4 py-3 sm:px-6 sm:py-4">
      <p className="dd-label truncate">{label}</p>
      <p className={`dd-mono mt-1.5 text-[28px] font-light leading-none sm:text-[36px] ${warn ? "text-short" : ""}`}>{value}</p>
      <p className="mt-1.5 truncate text-[12.5px] text-(--dd-fg2)">{note}</p>
    </div>
  );
}

/** One page's session on a line: how its entries were handled, as a bar and as counts. */
function PageLine({ page, rows, live, replayed, onShow }: { page: ReviewPage; rows: Row[]; live: boolean; replayed: boolean; onShow: (filter: string) => void }) {
  const s = stats(rows), late = s.late + s.seen;
  const parts: [string, number, string, string][] = [["Called", s.called, "bg-long", "called"], ["Late", late, "bg-ready", "late"], ["Missed", s.missed, "bg-short", "missed"], ["Not watching", s.away, "bg-(--dd-fg3)", "away"]];
  return (
    <article className="grid gap-2 px-4 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center sm:gap-6 sm:px-6 sm:py-4">
      <div className="flex items-baseline justify-between gap-2 sm:block">
        <h3 className="text-[16px] font-bold">{PAGE_NAME[page]}</h3>
        <p className="dd-mono text-[12.5px] text-(--dd-fg2)">{s.entries} {s.entries === 1 ? "entry" : "entries"}</p>
      </div>
      {s.entries === 0 ? (
        <p className="text-[13.5px] text-(--dd-fg2)">{page === "potter" || page === "matty"
          ? (live ? "Nothing fired live yet. The full replay runs after the close." : replayed ? "No entry fired in this session." : "Not replayed yet. Press Replay Potter and Matty to read this session.")
          : page === "ellyd" ? "Not judged. EllyD is judged from its own page: open it once after the close."
          : "Nothing recorded. Keep Focused open during the session."}</p>
      ) : (
        <div className="grid min-w-0 gap-1.5">
          <div className="flex h-2 gap-px overflow-hidden rounded-full bg-(--dd-line)" role="img" aria-label={parts.map(([w, n]) => `${n} ${w.toLowerCase()}`).join(", ")}>
            {parts.map(([w, n, tone]) => n > 0 && <i key={w} className={tone} style={{ width: `${(n / s.entries) * 100}%` }} />)}
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px] sm:flex sm:flex-wrap">
            {parts.map(([w, n, tone, id]) => (
              <button key={w} type="button" disabled={!n} onClick={() => onShow(id)} aria-label={`${n} ${w.toLowerCase()} on ${PAGE_NAME[page]}: list them`} className="flex min-h-8 items-center gap-1.5 text-left enabled:hover:underline disabled:opacity-60">
                <i className={`size-2 shrink-0 rounded-full ${tone}`} aria-hidden /><span className="dd-mono font-bold">{n}</span><span className="text-(--dd-fg2)">{w}</span>
              </button>
            ))}
          </div>
          <p className="text-[12.5px] leading-[1.5] text-(--dd-fg2)">
            {IN_TIME[page]}{s.avgDelayMin != null && ` · shown ${s.avgDelayMin} min after firing on average`}
            {s.winsWatched > 0 ? ` · ${s.winsWatched - s.winsNotCalled} of the ${s.winsWatched} that reached target were called` : s.wins > 0 ? ` · ${s.wins} reached target while you were not watching` : ""}{s.unconfirmed > 0 && ` · ${s.unconfirmed} not confirmed`}
          </p>
        </div>
      )}
    </article>
  );
}

function FindingList({ title, note, items, accent }: { title: string; note: string; items: Finding[]; accent: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FINDINGS_STEP);
  return (
    <section aria-label={title} className="dd-card flex min-w-0 flex-col">
      <div className="border-b border-(--dd-line) px-4 py-3 sm:px-6">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[16px] font-bold">{accent && <i className="size-1.5 rounded-full bg-(--dd-accent)" aria-hidden />}{title}</h3>
          <span className="dd-mono text-[12.5px] text-(--dd-fg2)">{items.length}</span>
        </div>
        <p className="mt-1 text-[12.5px] text-(--dd-fg2)">{note}</p>
      </div>
      {items.length === 0 ? <p className="p-4 text-[13.5px] text-(--dd-fg2) sm:p-6">Nothing here.</p> : (
        <ul className="divide-y divide-(--dd-line)">
          {shown.map((f) => (
            <li key={`${f.page}:${f.kind}:${f.dim}:${f.label}`} className="grid gap-1.5 px-4 py-3 sm:px-6 sm:py-4">
              <p className="dd-label">{PAGE_NAME[f.page]}{f.dim === "page" ? "" : ` · ${f.label}`} · {f.recurring ? `${f.days} sessions` : "1 session"}</p>
              <p className="text-[14.5px] font-medium leading-[1.45]">{f.fact}</p>
              {f.detail && <p className="text-[13px] leading-[1.5] text-(--dd-fg2)">{f.detail}</p>}
              <p className="text-[13px] leading-[1.55] text-(--dd-fg2)">{f.advice}</p>
            </li>
          ))}
        </ul>
      )}
      {items.length > FINDINGS_STEP && <div className="mt-auto border-t border-(--dd-line) p-4 sm:px-6"><button type="button" onClick={() => setAll(!all)} className="text-[13px] font-bold underline underline-offset-4">{all ? "Show fewer" : `Show all ${items.length}`}</button></div>}
    </section>
  );
}
