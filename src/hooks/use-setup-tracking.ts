import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ELLY_CONFIG } from "@/lib/elly/config";
import type { Caught } from "@/lib/elly/review";
import { beat, judge, observe, trackKey, type Judged, type Seen, type Span, type Track } from "@/lib/elly/track";

type DayStore = { tracks: Map<string, Track>; spans: Span[] };
export type TrackDay = { day: string; entries: number; called: number; late: number; seen: number; missed: number; away: number; winners: number; winnersCalled: number; avgDelayMin: number | null };

const sec = (s: string | null) => (s == null ? null : Date.parse(s) / 1000);
const iso = (t: number) => new Date(t * 1000).toISOString();
const KEY = "user_id,day,symbol,dir";

async function loadDay(day: string): Promise<DayStore> {
  const tracks = new Map<string, Track>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("elly_setup_tracks").select("symbol, dir, ready_at, start_at, late_at, called_at, called_lane, called_entry_at")
      .eq("day", day).order("id").range(from, from + 999);
    if (error) throw error;
    for (const r of data) tracks.set(`${r.symbol}:${r.dir}`, { readyAt: sec(r.ready_at), startAt: sec(r.start_at), lateAt: sec(r.late_at), calledAt: sec(r.called_at), calledLane: r.called_lane === "ENTER" || r.called_lane === "START" ? r.called_lane : null, calledEntryAt: sec(r.called_entry_at) });
    if (data.length < 1000) break;
  }
  const { data: spanRows, error } = await supabase.from("elly_watch_spans").select("from_at, to_at").eq("day", day).order("from_at");
  if (error) throw error;
  return { tracks, spans: spanRows.map((s) => ({ from: Date.parse(s.from_at) / 1000, to: Date.parse(s.to_at) / 1000 })) };
}

/** Records what the EllyD lanes list live and, once a day's entries are known, how each was handled (called, late, missed).
 *  `live` = the lanes are on screen and the market trades; `seen` = what they hold now; `review` = a finished day's entries. */
export function useSetupTracking({ today, live, seen, review }: { today: string; live: boolean; seen: readonly Seen[]; review: { day: string; list: readonly Caught[] } | null }) {
  const days = useRef(new Map<string, DayStore>()), loading = useRef(new Set<string>()), saved = useRef("");
  const [version, setVersion] = useState(0);
  const [history, setHistory] = useState<TrackDay[]>([]);

  const ensure = useCallback((day: string) => {
    if (!day || days.current.has(day) || loading.current.has(day)) return;
    loading.current.add(day);
    loadDay(day).then((store) => { days.current.set(day, store); setVersion((v) => v + 1); })
      .catch((e: unknown) => console.error("Setup tracking: could not load", day, e))
      .finally(() => loading.current.delete(day));
  }, []);

  const loadHistory = useCallback(() => {
    void supabase.from("elly_track_days").select("*").order("day", { ascending: false }).limit(ELLY_CONFIG.track.days).then(({ data, error }) => {
      if (error) { console.error("Setup tracking: could not load the past days", error); return; }
      setHistory(data.flatMap((d): TrackDay[] => d.day == null ? [] : [{ day: d.day, entries: d.entries ?? 0, called: d.called ?? 0, late: d.late ?? 0, seen: d.seen ?? 0, missed: d.missed ?? 0, away: d.away ?? 0, winners: d.winners ?? 0, winnersCalled: d.winners_called ?? 0, avgDelayMin: d.avg_delay_min }]));
    });
  }, []);
  useEffect(loadHistory, [loadHistory]);

  useEffect(() => { if (live) ensure(today); }, [live, today, ensure]);
  const reviewDay = review?.day ?? "";
  useEffect(() => { ensure(reviewDay); }, [reviewDay, ensure]);

  // The open page reports in while the market trades, so an entry fired while it was closed is not counted as missed.
  useEffect(() => {
    if (!live) return;
    const tick = () => {
      const store = days.current.get(today);
      if (!store) return;
      const now = Date.now() / 1000;
      store.spans = beat(store.spans, now);
      const last = store.spans.at(-1)!;
      void supabase.from("elly_watch_spans").upsert({ day: today, from_at: iso(last.from), to_at: iso(last.to) }, { onConflict: "user_id,from_at" })
        .then(({ error }) => { if (error) console.error("Setup tracking: could not save the watching time", error); });
    };
    tick();
    const timer = window.setInterval(tick, ELLY_CONFIG.track.beatSec * 1000);
    return () => window.clearInterval(timer);
  }, [live, today, version]);

  // Lane placement: the first time each ticker and side shows in a lane.
  const sig = seen.map((s) => `${s.symbol}:${s.dir}:${s.lane}`).join(",");
  const seenRef = useRef(seen);
  seenRef.current = seen;
  useEffect(() => {
    const store = days.current.get(today);
    if (!live || !store) return;
    const now = Date.now() / 1000, calls: object[] = [], starts: object[] = [], readies: object[] = [], lates: object[] = [];
    for (const s of seenRef.current) {
      const key = trackKey(s.symbol, s.dir), had = store.tracks.get(key), add = observe(had, s, now);
      if (!add) continue;
      store.tracks.set(key, { ...had, ...add });
      const id = { day: today, symbol: s.symbol, dir: s.dir };
      if (add.calledAt != null) calls.push({ ...id, called_at: iso(add.calledAt), called_lane: add.calledLane, called_entry_at: iso(add.calledEntryAt ?? add.calledAt) });
      if (add.startAt != null) starts.push({ ...id, start_at: iso(add.startAt) });
      if (add.readyAt != null) readies.push({ ...id, ready_at: iso(add.readyAt) });
      if (add.lateAt != null) lates.push({ ...id, late_at: iso(add.lateAt) });
    }
    // One request per lane: an upsert only writes the columns it carries, so the other lanes' times are kept.
    for (const batch of [calls, starts, readies, lates]) {
      if (batch.length === 0) continue;
      void supabase.from("elly_setup_tracks").upsert(batch as never, { onConflict: KEY }).then(({ error }) => { if (error) console.error("Setup tracking: could not save a lane listing", error); });
    }
  }, [live, today, sig, version]);

  /** How each of the reviewed day's entries was handled live; null while that day's record loads or when the day was not tracked. */
  const verdicts = useMemo(() => {
    const store = review ? days.current.get(review.day) : undefined;
    if (!review || !store || (store.spans.length === 0 && store.tracks.size === 0)) return null;
    return new Map<string, Judged>(review.list.map((c) => [trackKey(c.symbol, c.dir), judge(c.at, store.tracks.get(trackKey(c.symbol, c.dir)), store.spans)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review, version]);

  // End-of-day outcomes: saved (and corrected as late prices arrive) for a tracked day.
  useEffect(() => {
    if (!review || !verdicts || review.list.length === 0) return;
    const rows = review.list.map((c) => { const j = verdicts.get(trackKey(c.symbol, c.dir))!; return { day: review.day, symbol: c.symbol, dir: c.dir, fired_at: iso(c.at), early: c.early, entry: c.entry, stop: c.stop, t1: c.t1, result: c.result, best_pct: Math.round(c.bestPct * 100) / 100, verdict: j.verdict, delay_min: j.delayMin }; });
    const mark = rows.map((r) => `${r.day}:${r.symbol}:${r.dir}:${r.fired_at}:${r.result}:${r.verdict}`).join(",");
    if (mark === saved.current) return;
    const timer = window.setTimeout(() => {
      saved.current = mark;
      void (async () => {
        for (let i = 0; i < rows.length; i += 200) {
          const { error } = await supabase.from("elly_setup_tracks").upsert(rows.slice(i, i + 200), { onConflict: KEY });
          if (error) { console.error("Setup tracking: could not save the day's outcomes", error); saved.current = ""; return; }
        }
        loadHistory();
      })();
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [review, verdicts, loadHistory]);

  return { verdicts, history, /** True once the reviewed day's record has loaded. */ loaded: review ? days.current.has(review.day) : false };
}
