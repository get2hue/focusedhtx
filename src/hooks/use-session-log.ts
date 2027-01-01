import { useEffect, useRef, useState } from "react";
import { beat, judge, SESSION_CONFIG, sessionAt, type Fired, type LogPage } from "@/lib/session/log";
import { iso, loadDay, saveEntries, saveSpan, type DayLog, type EntryWrite } from "@/lib/session/store";

/** An entry a page shows as fired. Matty signals carry no time: theirs is filled in by the end-of-session replay. */
export type Observed = Omit<Fired, "firedAt"> & { firedAt: number | null; /** The New York day it belongs to. */ day: string; /** Focused: when its ticker joined the open tab. */ watchedFrom?: number | null };

/** Records, while the market trades, when this page is open and the first time it shows each fired entry.
 *  `full` (Focused): the page's entries are the whole day's, so one first seen after the close is kept as never shown live.
 *  Reads only: it never changes what the page shows. */
export function useSessionLog(page: LogPage, entries: readonly Observed[], full = false) {
  const store = useRef<{ day: string; log: DayLog } | null>(null);
  const [tick, setTick] = useState(0);

  // The record of the current session is loaded once, and again when a new session starts.
  useEffect(() => {
    let off = false;
    const sync = () => {
      const { day } = sessionAt(Date.now() / 1000);
      if (store.current?.day === day) return;
      loadDay(page, day).then((log) => { if (!off) { store.current = { day, log }; setTick((v) => v + 1); } })
        .catch((e: unknown) => console.error("Session log: could not load", page, day, e));
    };
    sync();
    const timer = window.setInterval(sync, 5 * 60_000);
    return () => { off = true; window.clearInterval(timer); };
  }, [page]);

  // The open page reports in while the market trades, so an entry fired while it was closed is not counted as missed.
  useEffect(() => {
    const beatNow = () => {
      const s = sessionAt(Date.now() / 1000), cur = store.current;
      if (!s.open || !cur || cur.day !== s.day) return;
      // Potter and Matty stop rescanning in a hidden tab, so a hidden tab is not watching; Focused keeps pulling and chimes there.
      if (page !== "focused" && document.hidden) return;
      cur.log.spans = beat(cur.log.spans, Date.now() / 1000);
      void saveSpan(page, s.day, cur.log.spans.at(-1)!).catch((e: unknown) => console.error("Session log: could not save the open time", e));
    };
    beatNow();
    const timer = window.setInterval(beatNow, SESSION_CONFIG.beatSec * 1000);
    return () => window.clearInterval(timer);
  }, [page, tick]);

  const sig = entries.map((e) => `${e.key}:${e.result ?? ""}`).join(",");
  const ref = useRef(entries);
  ref.current = entries;
  useEffect(() => {
    const cur = store.current, now = Date.now() / 1000, s = sessionAt(now);
    if (!cur || cur.day !== s.day) return;
    const fresh: EntryWrite[] = [], results: EntryWrite[] = [];
    for (const e of ref.current) {
      if (e.day !== cur.day) continue;
      const had = cur.log.rows.get(e.key), id = { key: e.key, symbol: e.symbol, dir: e.dir, setup: e.setup, tf: e.tf };
      if (!had) {
        // After the close only a page that holds the whole day's entries adds one (as never shown live).
        if (!s.open && !full) continue;
        const shownAt = s.open ? now : null, j = e.firedAt == null ? null : judge(page, e.firedAt, shownAt, cur.log.spans, e.watchedFrom ?? null);
        cur.log.rows.set(e.key, { ...id, firedAt: e.firedAt, shownAt, entry: e.entry, stop: e.stop, target: e.target, result: e.result ?? null, verdict: j?.verdict ?? null });
        fresh.push({ ...id, fired_at: e.firedAt == null ? null : iso(e.firedAt), shown_at: shownAt == null ? null : iso(shownAt), entry: e.entry, stop: e.stop, target: e.target, result: e.result ?? "OPEN", best_pct: e.bestPct ?? null, verdict: j?.verdict ?? null, delay_min: j?.delayMin ?? null });
      } else if (e.result && e.result !== had.result) {
        had.result = e.result;
        results.push({ ...id, result: e.result, best_pct: e.bestPct ?? null });
      }
    }
    for (const batch of [fresh, results]) {
      if (batch.length) void saveEntries(page, cur.day, batch).catch((e: unknown) => console.error("Session log: could not save entries", e));
    }
  }, [page, sig, tick, full]);
}
