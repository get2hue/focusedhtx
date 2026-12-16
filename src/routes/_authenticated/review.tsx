import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackToTop, PageMenu, PageSelect, SideTag, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { POTTER_ALL } from "@/lib/potter/watchlist";
import { PAGE_NAME, REVIEW_PAGES, SESSION_CONFIG, sessionAt, type ReviewPage, type Verdict } from "@/lib/session/log";
import { findPatterns, stats, type Finding, type Row } from "@/lib/session/patterns";
import { scoreMatty, scorePotter } from "@/lib/session/score";
import { loadReview } from "@/lib/session/store";

const TITLE = "Session review — missed entries and recurring patterns";
const DESCRIPTION = "After each session: every entry the Focused, EllyD, Potter and Matty rules fired, which ones reached you in time, which were missed, and the patterns that keep repeating.";

export const Route = createFileRoute("/_authenticated/review")({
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
  component: ReviewPage,
});

const SCORED_KEY = "review.scored";
const card = "grid gap-4 rounded-xl border border-edge bg-card shadow-box p-4 sm:p-5";
const VERDICT_WORD: Record<Verdict, string> = { CALLED: "Called", LATE: "Late", MISSED: "Missed", SEEN: "Listed, not called", AWAY: "Page closed", UNCONFIRMED: "Not confirmed" };
const VERDICT_TONE: Record<Verdict, string> = { CALLED: "bg-long text-background", LATE: "bg-ready text-foreground", MISSED: "bg-short text-background", SEEN: "bg-ready text-foreground", AWAY: "bg-muted text-muted-foreground", UNCONFIRMED: "bg-muted text-foreground" };
const VERDICT_NOTE: Record<Verdict, string> = {
  CALLED: "Shown in time.", LATE: "Shown, but after the time allowed.", MISSED: "Fired with the page open and never shown in time.",
  SEEN: "Listed in a waiting lane, but its entry was never called.", AWAY: "Fired while the page was closed.", UNCONFIRMED: "Alerted live, but the finished candles do not give this entry.",
};
/** The filters over the day's entries: what was not called first. */
const FILTERS: { id: string; label: string; has: (v: Verdict) => boolean }[] = [
  { id: "missed", label: "Not called", has: (v) => v === "MISSED" || v === "LATE" || v === "SEEN" },
  { id: "unconfirmed", label: "Not confirmed", has: (v) => v === "UNCONFIRMED" },
  { id: "away", label: "Page closed", has: (v) => v === "AWAY" },
  { id: "called", label: "Called", has: (v) => v === "CALLED" },
  { id: "all", label: "All", has: () => true },
];
const ROWS_STEP = 25;
const etTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayWord = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const readList = (key: string): string[] => {
  try { const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};
const readScored = (): Record<string, number> => {
  try { const v: unknown = JSON.parse(window.localStorage.getItem(SCORED_KEY) ?? "null"); return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {}; } catch { return {}; }
};

function ReviewPage() {
  const [dark, toggleTheme] = usePageTheme();
  const queryClient = useQueryClient();
  const { data: rows = [], isLoading, isError, refetch } = useQuery({ queryKey: ["session-review"], queryFn: loadReview, staleTime: 60_000 });
  const [session, setSession] = useState<ReturnType<typeof sessionAt> | null>(null);
  useEffect(() => { setSession(sessionAt(Date.now() / 1000)); }, []);
  const [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState("missed");
  const [limit, setLimit] = useState(ROWS_STEP);
  const [job, setJob] = useState<{ page: "potter" | "matty"; done: number; total: number } | null>(null);
  const [note, setNote] = useState("");
  const running = useRef(false);

  const days = useMemo(() => [...new Set([...rows.map((r) => r.day), ...(session ? [session.day] : [])])].sort().reverse().slice(0, SESSION_CONFIG.days), [rows, session]);
  const day = picked && days.includes(picked) ? picked : days[0] ?? "";
  const dayRows = useMemo(() => rows.filter((r) => r.day === day), [rows, day]);
  const patterns = useMemo(() => findPatterns(rows), [rows]);
  const sessions = useMemo(() => new Set(rows.map((r) => r.day)).size, [rows]);

  /** Potter and Matty are replayed here: their rules are run again at every candle close of the session. */
  const replay = useCallback(async (target: string) => {
    if (running.current) return;
    running.current = true;
    setNote("");
    try {
      const potter = await scorePotter(target, [...POTTER_ALL, ...readList("potter.extra")], (done, total) => setJob({ page: "potter", done, total }));
      const matty = await scoreMatty(target, [...POTTER_ALL, ...readList("matty.extra")], (done, total) => setJob({ page: "matty", done, total }));
      try { window.localStorage.setItem(SCORED_KEY, JSON.stringify({ ...readScored(), [target]: Date.now() })); } catch { /* storage is optional */ }
      const failed = potter.failed + matty.failed;
      setNote(`Replayed ${dayWord(target)}: ${potter.entries} Potter and ${matty.entries} Matty entries${failed ? `; prices for ${failed} tickers did not load` : ""}.`);
      await queryClient.invalidateQueries({ queryKey: ["session-review"] });
    } catch (e) {
      console.error("Session review: the replay failed", e);
      setNote("The replay could not finish. Try again.");
    } finally { running.current = false; setJob(null); }
  }, [queryClient]);

  // Once a session has closed it is replayed by itself, one time.
  useEffect(() => {
    if (!session?.closed || isLoading || isError || readScored()[session.day]) return;
    void replay(session.day);
  }, [session, isLoading, isError, replay]);

  const active = FILTERS.find((f) => f.id === filter) ?? FILTERS[0]!;
  const listed = useMemo(() => dayRows.filter((r) => active.has(r.verdict)).sort((a, b) => Number(b.result === "WIN") - Number(a.result === "WIN") || (b.bestPct ?? 0) - (a.bestPct ?? 0)), [dayRows, active]);
  const canReplay = Boolean(session && day === session.day);
  const th = "px-2 py-2 text-left text-[12px] font-bold uppercase tracking-wide text-muted-foreground sm:px-3";
  const td = "px-2 py-2.5 align-top text-[13.5px] sm:px-3";

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="page-topbar relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <PageSelect page="review" />
        <PageMenu><ThemeBulb dark={dark} onToggle={toggleTheme} /></PageMenu>
      </header>

      <main className="mx-auto grid max-w-[1100px] gap-5 px-3 py-5 sm:px-6 sm:py-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Session review</h1>
          <p className="mt-1 text-[14.5px] text-muted-foreground">Every entry the four pages' rules fired, what reached you in time, what was missed, and what keeps repeating.</p>
        </div>

        <section aria-label="Session" className="flex flex-wrap items-center gap-2">
          {days.map((d) => (
            <button key={d} type="button" aria-pressed={d === day} onClick={() => { setPicked(d); setLimit(ROWS_STEP); }}
              className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold ${d === day ? "border-transparent bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>{dayWord(d)}</button>
          ))}
          {canReplay && (
            <button type="button" disabled={job != null} onClick={() => void replay(day)} className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold disabled:opacity-60">
              <RefreshCw className={`size-3.5 ${job ? "animate-spin" : ""}`} aria-hidden />{job ? `Replaying ${PAGE_NAME[job.page]} ${job.done} / ${job.total}` : "Replay Potter and Matty"}
            </button>
          )}
        </section>
        <p role="status" className="-mt-2 min-h-5 text-[13px] text-muted-foreground">
          {isError ? <>The review did not load. <button type="button" className="font-bold text-foreground underline" onClick={() => void refetch()}>Try again</button></>
            : isLoading ? "Loading the review…"
            : note || (session?.open && day === session.day ? "The session is still trading: this is the day so far. Potter and Matty are replayed after the close." : "")}
        </p>

        <section aria-labelledby="pages-h" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <h2 id="pages-h" className="sr-only">By page</h2>
          {REVIEW_PAGES.map((p) => <PageCard key={p} page={p} rows={dayRows.filter((r) => r.page === p)} live={Boolean(session?.open && day === session.day)} />)}
        </section>

        <section aria-labelledby="entries-h" className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="entries-h" className="mr-auto text-lg font-bold">Entries on {day ? dayWord(day) : "this session"}</h2>
            {FILTERS.map((f) => {
              const n = dayRows.filter((r) => f.has(r.verdict)).length;
              return <button key={f.id} type="button" aria-pressed={f.id === active.id} onClick={() => { setFilter(f.id); setLimit(ROWS_STEP); }}
                className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${f.id === active.id ? "border-transparent bg-brand text-on-brand" : "border-pill bg-card text-muted-foreground"}`}>{f.label} {n}</button>;
            })}
          </div>
          {listed.length === 0 ? (
            <p className="text-[14px] text-muted-foreground">{dayRows.length === 0 ? "Nothing is recorded for this session yet. Entries are kept while a page is open during market hours, and judged after the close." : "No entries under this filter."}</p>
          ) : (
            <div className="-mx-2 overflow-x-auto sm:mx-0">
              <table className="w-full border-collapse">
                <thead><tr className="border-b border-border">
                  <th className={th}>Ticker</th><th className={th}>Page</th><th className={`${th} hidden sm:table-cell`}>Setup</th><th className={th}>Fired</th><th className={th}>Live</th><th className={th}>Result</th>
                </tr></thead>
                <tbody>
                  {listed.slice(0, limit).map((r) => (
                    <tr key={`${r.page}:${r.symbol}:${r.dir}:${r.setup}:${r.tf}:${r.firedAt}`} className="border-b border-border last:border-0">
                      <td className={td}><div className="flex flex-wrap items-center gap-1.5 font-bold">{r.symbol}<SideTag long={r.dir === "LONG"} word={r.dir === "LONG" ? "Long" : "Short"} /></div></td>
                      <td className={td}>{PAGE_NAME[r.page]}<div className="text-[12.5px] text-muted-foreground sm:hidden">{[r.tf, r.setup].filter(Boolean).join(" · ")}</div></td>
                      <td className={`${td} hidden sm:table-cell`}>{[r.tf, r.setup].filter(Boolean).join(" · ")}</td>
                      <td className={`${td} tabular-nums`}>{r.firedAt == null ? "—" : etTime.format(r.firedAt * 1000)}</td>
                      <td className={td}><span title={VERDICT_NOTE[r.verdict]} className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-bold ${VERDICT_TONE[r.verdict]}`}>{VERDICT_WORD[r.verdict]}</span>
                        {r.delayMin != null && <div className="mt-0.5 text-[12.5px] tabular-nums text-muted-foreground">{r.delayMin} min after</div>}</td>
                      <td className={`${td} tabular-nums`}><span className={r.result === "WIN" ? "font-bold text-long" : r.result === "LOSS" ? "font-bold text-short" : "text-muted-foreground"}>{r.result === "WIN" ? "Target" : r.result === "LOSS" ? "Stopped" : "Open"}</span>
                        {r.bestPct != null && <div className="text-[12.5px] text-muted-foreground">best {r.bestPct >= 0 ? "+" : ""}{r.bestPct}%</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {listed.length > limit && <button type="button" onClick={() => setLimit(limit + ROWS_STEP)} className="justify-self-start rounded-full border border-pill bg-card px-3 py-1.5 text-[13px] font-semibold">Show {Math.min(ROWS_STEP, listed.length - limit)} more</button>}
        </section>

        <section aria-labelledby="patterns-h" className={card}>
          <div>
            <h2 id="patterns-h" className="text-lg font-bold">Recurring patterns</h2>
            <p className="mt-0.5 text-[13.5px] text-muted-foreground">{sessions === 0 ? "No judged session yet." : `Counted over ${sessions} ${sessions === 1 ? "session" : "sessions"} on all four pages. A pattern on a single session is marked as such.`}</p>
          </div>
          {patterns.length === 0 ? (
            <p className="text-[14px] text-muted-foreground">{sessions === 0 ? "Patterns appear once a session has been recorded and judged." : "Nothing stands out yet: no group of entries is missed or stopped out often enough to count as a pattern."}</p>
          ) : (
            <ul className="grid gap-3">{patterns.map((f) => <PatternItem key={`${f.page}:${f.kind}:${f.dim}:${f.label}`} f={f} />)}</ul>
          )}
        </section>
      </main>
      <BackToTop />
    </div>
  );
}

function PageCard({ page, rows, live }: { page: ReviewPage; rows: Row[]; live: boolean }) {
  const s = stats(rows);
  const cell = (label: string, n: number, tone = "") => <div><dt className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt><dd className={`text-[19px] font-bold tabular-nums ${n ? tone : "text-muted-foreground"}`}>{n}</dd></div>;
  return (
    <article className="grid content-start gap-3 rounded-xl border border-edge bg-card shadow-box p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[16px] font-bold">{PAGE_NAME[page]}</h3>
        <span className="text-[13px] tabular-nums text-muted-foreground">{s.entries} {s.entries === 1 ? "entry" : "entries"}</span>
      </div>
      {s.entries === 0 ? (
        <p className="text-[13px] text-muted-foreground">{page === "potter" || page === "matty"
          ? (live ? "Nothing fired live yet. The full replay runs after the close." : "No entry fired, or this session has not been replayed.")
          : `Nothing recorded. ${PAGE_NAME[page]} is judged from its own page: keep it open in the session and open it once after the close.`}</p>
      ) : (
        <>
          <dl className="grid grid-cols-4 gap-2">
            {cell("Called", s.called, "text-long")}{cell("Late", s.late + s.seen)}{cell("Missed", s.missed, "text-short")}{cell("Closed", s.away)}
          </dl>
          <p className="text-[13px] text-muted-foreground">
            {s.winsWatched > 0 ? `${s.winsWatched - s.winsNotCalled} of ${s.winsWatched} winners called` : s.wins > 0 ? `${s.wins} reached target, none with the page open` : "No entry reached target yet"}
            {s.avgDelayMin != null && ` · shown ${s.avgDelayMin} min after firing`}{s.unconfirmed > 0 && ` · ${s.unconfirmed} not confirmed`}
          </p>
        </>
      )}
    </article>
  );
}

function PatternItem({ f }: { f: Finding }) {
  const rewrite = f.action === "REWRITE";
  return (
    <li className={`grid gap-1.5 rounded-xl border border-edge border-l-[5px] p-3 ${rewrite ? "border-l-short" : "border-l-ready"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-extrabold uppercase tracking-wide ${rewrite ? "bg-short text-background" : "bg-ready text-foreground"}`}>{rewrite ? "Rewrite" : "Review"}</span>
        <h3 className="text-[15px] font-bold">{PAGE_NAME[f.page]}{f.dim === "page" ? "" : ` · ${f.label}`}</h3>
        <span className="ml-auto text-[12.5px] text-muted-foreground">{f.recurring ? `on ${f.days} sessions` : "one session so far"}</span>
      </div>
      <p className="text-[14px]">{f.fact}</p>
      <p className="text-[13.5px] text-muted-foreground">{f.advice}</p>
    </li>
  );
}
