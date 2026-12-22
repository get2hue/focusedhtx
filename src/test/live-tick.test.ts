import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*LIVE_TICK_START*/")[1]?.split("/*LIVE_TICK_END*/")[0] ?? "";
type Tick = { ts: number; p: number; open: number; hi: number; lo: number };
type Bar = { ts: number; dateKey: string; minOfDay: number; label: string; session: string; open: number; high: number; low: number; close: number; volume: number };
type Et = { dateKey: string; minOfDay: number; label: string };
const { noteTick, withTick, TICK_MS } = new Function(`${source}; return { noteTick, withTick, TICK_MS };`)() as {
  noteTick: (prev: Tick | null, p: number, ts: number) => Tick | null;
  withTick: (bars: Bar[], tick: Tick | null, etOf: (ts: number) => Et) => Bar[];
  TICK_MS: number;
};

// A fake day: second 0 is 09:30:00 ET.
const etOf = (ts: number): Et => { const m = 570 + Math.floor(ts / 60); return { dateKey: ts >= 86400 ? "next" : "day", minOfDay: m % 1440, label: `${Math.floor(m / 60)}:${m % 60}` }; };
const bar = (ts: number, o: number, h: number, l: number, c: number, session = "regular"): Bar => ({ ts, ...etOf(ts), session, open: o, high: h, low: l, close: c, volume: 10 });
const bars = [bar(0, 100, 100.4, 99.9, 100.2), bar(60, 100.2, 100.3, 100.1, 100.25)];

describe("live ticks between pulls", () => {
  it("moves the forming candle every few seconds", () => {
    expect(TICK_MS).toBeLessThanOrEqual(5000);
  });

  it("starts a new minute at the first tick and keeps that minute's high and low", () => {
    let tick = noteTick(null, 100.5, 125);
    tick = noteTick(tick, 100.8, 130);
    tick = noteTick(tick, 100.6, 135);
    const out = withTick(bars, tick, etOf);
    expect(out).toHaveLength(3);
    expect(out[2]).toMatchObject({ minOfDay: 572, open: 100.5, high: 100.8, low: 100.5, close: 100.6, session: "regular" });
    expect(bars).toHaveLength(2);
  });

  it("moves the close of the minute the feed already started, without touching the feed's bar", () => {
    const out = withTick(bars, noteTick(null, 100.05, 90), etOf);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ open: 100.2, high: 100.3, low: 100.05, close: 100.05 });
    expect(bars[1]?.close).toBe(100.25);
  });

  it("ignores an older tick, a stray print, another day and prices outside the session", () => {
    expect(withTick(bars, noteTick(null, 100.5, 60), etOf)).toBe(bars);
    expect(withTick(bars, noteTick(null, 103, 125), etOf)).toBe(bars);
    expect(withTick(bars, noteTick(null, 100.5, 86400 + 125), etOf)).toBe(bars);
    expect(withTick(bars, noteTick(null, 100.5, 391 * 60), etOf)).toBe(bars);
    const closed = [...bars, bar(120, 100.2, 100.2, 100.2, 100.2, "afterhours")];
    expect(withTick(closed, noteTick(null, 100.3, 200), etOf)).toBe(closed);
  });

  it("keeps the running tick when the same or an older price time comes back", () => {
    const tick = noteTick(null, 100.5, 125);
    expect(noteTick(tick, 100.9, 125)).toBe(tick);
    expect(noteTick(tick, Number.NaN, 130)).toBe(tick);
  });
});
