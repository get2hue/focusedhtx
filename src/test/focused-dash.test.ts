import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*DASH_START*/")[1]?.split("/*DASH_END*/")[0] ?? "";
type Life = { dir: "LONG" | "SHORT"; armedTs: number; disarmedTs: number | null; armedPrice?: number };
type Bar = { ts: number; open: number; high: number; low: number; close: number };
type Call = { dir: string; ts: number; idx: number; from: number; best: number; endTs: number | null };
type Timeline = { calls: Call[]; sides: (string | null)[] };
const { dashCalls, dashRead, dashHeld, dashPart, dashBell, dashDrivers, dashReviewAt, dashFlow, dashMoney, dashNice, dashFlowScale, dashWhy, dashEnded, dashTrade } = new Function(
  `${source}; return { dashCalls, dashRead, dashHeld, dashPart, dashBell, dashDrivers, dashReviewAt, dashFlow, dashMoney, dashNice, dashFlowScale, dashWhy, dashEnded, dashTrade };`,
)() as {
  dashCalls: (l: Life[], b: Bar[], now?: number) => Timeline;
  dashReviewAt: (ts: number, bars: Bar[]) => number;
  dashFlow: (b: (Bar & { volume?: number })[]) => number[];
  dashMoney: (v: number) => string;
  dashNice: (v: number) => number;
  dashFlowScale: (flow: number[], moves: number[]) => number;
  dashWhy: (c: object) => string;
  dashEnded: (c: object) => string;
  dashTrade: (c: Call, b: Bar[], now: number) => { closes: number[]; result: number; heldMin: number; live: boolean };
  dashRead: (t: Timeline, price: number, now: number) => { side: string | null; heldMin: number; from: number | null; move: number | null; count: number; best: number | null };
  dashHeld: (m: number) => string;
  dashPart: (m: number) => string;
  dashBell: (toOpen: number, toClose: number) => string;
  dashDrivers: (b: Bar[], vwap: number) => { key: string; value: number; pct?: boolean }[];
};
const bar = (i: number, open: number, close: number): Bar => ({ ts: i * 120, open, high: Math.max(open, close), low: Math.min(open, close), close });

describe("Focused live dashboard", () => {
  it("offers only 5, 10, 15 and 30-minute display sizes, defaulting to 5", () => {
    const {dashTimeframe,dashLineBars} = new Function(`${source};return {dashTimeframe,dashLineBars};`)() as {dashTimeframe:(n:unknown)=>number;dashLineBars:(b:Bar[],m:number)=>Bar[]};
    expect([5,10,15,30].map(dashTimeframe)).toEqual([5,10,15,30]);
    expect(dashTimeframe(undefined)).toBe(5);expect(dashTimeframe(2)).toBe(5);
    const bars=Array.from({length:6},(_,i)=>({...bar(i,100+i,101+i),ts:i*300,minOfDay:570+i*5,session:"regular"}));
    const before=structuredClone(bars);
    for (const [minutes,count] of [[5,6],[10,3],[15,2],[30,1]]) {
      const result=dashLineBars(bars,minutes!);
      expect(result).toHaveLength(count!);
      expect(result[result.length-1]?.close).toBe(106);
    }
    expect(bars).toEqual(before);
  });

  it("pauses a confirmed momentum call when the newest price breaks its live alignment", () => {
    const liveRead = new Function(`${source};return dashLiveRead;`)() as (t: Timeline,b:Bar[],price:number,ts:number)=>{side:string|null;pause:string};
    const bars = Array.from({length:40},(_,i)=>bar(i,100+i,101+i));
    const timeline = { calls: [{dir:"LONG",kind:"turn",ts:120,idx:1,from:101,best:1,endTs:null}], sides: [] };
    expect(liveRead(timeline,bars,140,4800).side).toBe("LONG");
    expect(liveRead(timeline,bars,105,4800)).toMatchObject({side:null,pause:expect.stringContaining("LONG paused live")});
    expect(liveRead(timeline,bars,140,4800).side).toBe("LONG");
    expect(timeline.calls[0]?.endTs).toBeNull();
    const short = {...timeline,calls:timeline.calls.map(c=>({...c,dir:"SHORT"}))};
    const falling=Array.from({length:40},(_,i)=>bar(i,100-i,99-i));
    expect(liveRead(short,falling,60,4800).side).toBe("SHORT");
    expect(liveRead(short,falling,96,4800).side).toBeNull();
  });
  it("turns both closing warnings red only during the final 15 minutes", () => {
    const urgent = new Function(`${source}; return dashCloseUrgent;`)() as (open: number, close: number) => boolean;
    expect(urgent(-1, 901)).toBe(false);
    expect(urgent(-1, 900)).toBe(true);
    expect(urgent(-1, 1)).toBe(true);
    expect(urgent(-1, 0)).toBe(false);
    expect(urgent(10, 900)).toBe(false);
  });
  it("reveals dots on the identical smoothed price path without shifting the chart", () => {
    const { dashPricePath, dashPathAt } = new Function(`${source};return {dashPricePath,dashPathAt};`)() as { dashPricePath: (p: {x:number;y:number}[]) => {x:number;y:number}[]; dashPathAt: (p:{x:number;y:number}[],x:number)=>number };
    const points = [{x:0,y:10},{x:10,y:30},{x:20,y:0},{x:30,y:20}];
    const path = dashPricePath(points);
    expect(path[0]).toEqual(points[0]);
    expect(path[path.length-1]).toEqual(points[3]);
    for (const p of path) expect(dashPathAt(path,p.x)).toBeCloseTo(p.y);
    expect(dashPathAt(path,5)).toBeGreaterThan(10);
    expect(points).toEqual([{x:0,y:10},{x:10,y:30},{x:20,y:0},{x:30,y:20}]);
  });
  it("keeps the line on real five-minute closes and updates only the last price live", () => {
    const line = new Function(`${source};return dashLinePoints;`)() as (b: Bar[], step: number, live?: number, now?: number) => {ts:number;price:number}[];
    const bars = [0, 300, 600].map((ts, i) => ({...bar(i, 100+i, 101+i), ts}));
    const before = structuredClone(bars);
    expect(line(bars,300)).toEqual([{ts:0,price:100},{ts:300,price:101},{ts:600,price:102},{ts:900,price:103}]);
    expect(line(bars,300,104,720)).toEqual([{ts:0,price:100},{ts:300,price:101},{ts:600,price:102},{ts:720,price:104}]);
    expect(bars).toEqual(before);
    expect(line([],300)).toEqual([]);
  });
  it("uses independent five-minute display data while calls retain two-minute candles", () => {
    const history = new Function(`${source};return dashHistory;`)() as (s:object, pm?:boolean)=>{line:Bar[];regular:Bar[]};
    const two = [bar(0,100,99),bar(1,99,98)], five=[{...bar(0,100,98),ts:0}];
    const pm=[{...bar(0,102,100),ts:-300},...five];
    const series={"2m":{candles:two},"5m":{candles:five},"5m+pm":{candles:pm}};
    expect(history(series).line).toEqual(five);
    expect(history(series,true).line).toEqual(pm);
    expect(history(series,true).regular).toEqual(two);
    expect(history({"2m":{candles:two}}).line).toEqual([]);
  });
  it("sums net volume into 5min bars and says whether the last 30 minutes back the call", () => {
    const { dashFlowBars, dashVolumeRead } = new Function(`${source};return {dashFlowBars,dashVolumeRead};`)() as { dashFlowBars: (b:{ts:number}[], f:number[], step:number)=>{ts:number;v:number}[]; dashVolumeRead: (f:number[], side:string|null)=>string };
    const bars = [0, 120, 240, 360, 480].map(ts => ({ ts }));
    expect(dashFlowBars(bars, [5, 3, 4, 10, 6], 300)).toEqual([{ ts: 0, v: 4 }, { ts: 300, v: 2 }]);
    expect(dashVolumeRead([0, -5], "SHORT")).toBe("last 30min backs SHORT");
    expect(dashVolumeRead([0, 5], "SHORT")).toBe("last 30min against SHORT");
    expect(dashVolumeRead([0, 5], "LONG")).toBe("last 30min backs LONG");
    expect(dashVolumeRead([0, -5], null)).toBe("last 30min selling");
    expect(dashVolumeRead([3, 3], "LONG")).toBe("");
    const long = Array.from({ length: 40 }, (_, i) => (i < 24 ? i : 24 - (i - 24)));
    expect(dashVolumeRead(long, "LONG")).toBe("last 30min against LONG");
  });
  it("shows Close, never Power, once the bell has rung", () => {
    const label = new Function(`${source}; return dashPartLabel;`)() as (m: number, closed: boolean, sec: number) => string;
    expect(label(958, false, 60)).toBe("Power");
    expect(label(958, false, 0)).toBe("Close");
    expect(label(958, false, -300)).toBe("Close");
    expect(label(958, true, 600)).toBe("Close");
    expect(label(700, false, 9000)).toBe("Midday");
  });
  it("counts down to the exchange bell in seconds, with open and closed states", () => {
    const countdown = new Function(`${source}; return dashCountdown;`)() as (open: number, close: number) => { time: string; label: string };
    expect(countdown(-1, 18 * 60)).toEqual({ time: "18:00", label: "TO THE BELL" });
    expect(countdown(-2, 18 * 60 - 1)).toEqual({ time: "17:59", label: "TO THE BELL" });
    expect(countdown(-1, 3601)).toEqual({ time: "1:00:01", label: "TO THE BELL" });
    expect(countdown(60, 9000)).toEqual({ time: "01:00", label: "TO OPEN" });
    expect(countdown(-1, -5)).toEqual({ time: "00:00", label: "MARKET CLOSED" });
  });
  const dashCardTrend = new Function(`${source}; return dashCardTrend;`)() as (series: object, price: number) => string;
  const trendBars = (direction: number): Bar[] => Array.from({ length: 40 }, (_, i) => bar(i, 100 + direction * i, 100 + direction * (i + 1)));
  it("colors bearish momentum red and bullish momentum green, independent of an older break", () => {
    expect(dashCardTrend({ "2m": { candles: trendBars(-1) } }, 60)).toBe("red");
    expect(dashCardTrend({ "2m": { candles: trendBars(1) } }, 140)).toBe("green");
  });
  it("colors mixed or reversing momentum amber and responds to the live price without changing candles", () => {
    const candles = trendBars(-1), before = structuredClone(candles);
    expect(dashCardTrend({ "2m": { candles } }, 96)).toBe("amber");
    expect(dashCardTrend({ "2m": { candles } }, 150)).toBe("green");
    expect(candles).toEqual(before);
    expect(dashCardTrend({ "2m": { candles: trendBars(0) } }, 100)).toBe("amber");
    expect(dashCardTrend({}, 100)).toBe("amber");
  });
  it("never uses premarket to choose the card edge color", () => {
    const regular = trendBars(-1);
    expect(dashCardTrend({ "2m": { candles: regular }, "2m+pm": { candles: trendBars(1) } }, 60)).toBe("red");
  });
  it("adds premarket only to display history, leaving regular-session calls unchanged", () => {
    const dashHistory = new Function(`${source}; return dashHistory;`)() as (series: object, premarket?: boolean) => { display: Bar[]; regular: Bar[] };
    const regular = [bar(10, 100, 100), bar(11, 100, 99), bar(12, 99, 98)];
    const premarket = [bar(0, 500, 600), bar(1, 600, 1)];
    const life: Life[] = [{ dir: "SHORT", armedTs: 1320, armedPrice: 100, disarmedTs: null }];
    const history = dashHistory({ "2m": { candles: regular }, "2m+pm": { candles: [...premarket, ...regular] } }, true);
    expect(history.display).toEqual([...premarket, ...regular]);
    // Premarket is off until the PM button is pressed.
    expect(dashHistory({ "2m": { candles: regular }, "2m+pm": { candles: [...premarket, ...regular] } }).display).toEqual(regular);
    expect(history.regular).toEqual(regular);
    expect(dashCalls(life, history.regular, 1560)).toEqual(dashCalls(life, regular, 1560));
    expect(dashRead(dashCalls(life, history.regular, 1560), 98, 1560)).toMatchObject({ side: "SHORT", count: 1, from: 100 });
    expect(dashHistory({ "2m+pm": { candles: premarket } }).regular).toEqual([]);
    expect(dashCalls(life, [], 120)).toEqual({ calls: [], sides: [] });
  });
  it("changes at the actual 15min confirmation, even inside a two-minute candle", () => {
    const bars = [bar(0, 100, 100), bar(1, 100, 101)];
    const life: Life[] = [{ dir: "LONG", armedTs: 180, armedPrice: 100.5, disarmedTs: 210 }];
    const held = dashCalls(life, bars, 200);
    expect(held.calls[0]).toMatchObject({ ts: 180, from: 100.5, endTs: null, best: 0 });
    expect(dashRead(held, 101, 200).side).toBe("LONG");
    const failed = dashCalls(life, bars, 220);
    expect(failed.calls[0]?.endTs).toBe(210);
    expect(dashRead(failed, 101, 220).side).toBeNull();
  });
  it("never includes calls confirmed after the read time", () => {
    const bars = [bar(0, 100, 100), bar(1, 100, 101), bar(2, 101, 102)];
    const life: Life[] = [{ dir: "LONG", armedTs: 240, disarmedTs: null }];
    expect(dashCalls(life, bars, 180).calls).toHaveLength(0);
    expect(dashCalls(life, bars, 300).calls).toHaveLength(1);
  });
  it("is aside until a 15min break holds, then calls that side from the next 2min candle", () => {
    const bars = [bar(0, 100, 100), bar(1, 100, 99), bar(2, 99, 98), bar(3, 98, 97)];
    const t = dashCalls([{ dir: "SHORT", armedTs: 240, disarmedTs: null }], bars);
    expect(t.sides).toEqual([null, null, "SHORT", "SHORT"]);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]).toMatchObject({ dir: "SHORT", from: 99, endTs: null });
    expect(t.calls[0]!.best).toBeCloseTo(((99 - 97) / 99) * 100, 6);
    const r = dashRead(t, 97, 480);
    expect(r).toMatchObject({ side: "SHORT", heldMin: 4, from: 99, count: 1 });
    expect(r.move).toBeCloseTo(-2, 6);
  });
  it("ends a call when its break fails and takes the newest held break when sides conflict", () => {
    const bars = [bar(0, 100, 101), bar(1, 101, 102), bar(2, 102, 100), bar(3, 100, 99)];
    const t = dashCalls([
      { dir: "LONG", armedTs: 0, disarmedTs: 240 },
      { dir: "SHORT", armedTs: 360, disarmedTs: null },
    ], bars);
    expect(t.sides).toEqual(["LONG", "LONG", null, "SHORT"]);
    expect(t.calls.map((c) => [c.dir, c.endTs])).toEqual([["LONG", 240], ["SHORT", null]]);
    expect(dashRead(t, 99, 480).count).toBe(2);
    const both = dashCalls([{ dir: "LONG", armedTs: 0, disarmedTs: null }, { dir: "SHORT", armedTs: 120, disarmedTs: null }], bars);
    expect(both.sides).toEqual(["LONG", "SHORT", "SHORT", "SHORT"]);
  });
  it("maps the history cursor to actual candle close times, including gaps", () => {
    const bars = [bar(0, 100, 100), bar(1, 100, 99), bar(5, 99, 98)];
    expect(dashReviewAt(120, bars)).toBe(0);
    expect(dashReviewAt(240, bars)).toBe(1);
    expect(dashReviewAt(600, bars)).toBe(1);
    expect(dashReviewAt(720, bars)).toBe(2);
  });
  it("adds each 2min candle's dollar volume to the side it closed on", () => {
    const v = (i: number, open: number, close: number, volume: number) => ({ ...bar(i, open, close), volume });
    // typical price = (high + low + close) / 3
    expect(dashFlow([v(0, 100, 100, 50), v(1, 100, 103, 10), v(2, 103, 100, 20), v(3, 99, 99, 30)])).toEqual([0, 1020, -1000, -1000 - 2970]);
    expect(dashFlow([bar(0, 1, 2)])).toEqual([0]);
    expect(dashFlow([])).toEqual([]);
  });
  it("words amounts and picks a round guide line", () => {
    expect([dashMoney(-35_100_000), dashMoney(3_300_000), dashMoney(-1_250_000_000), dashMoney(0), dashMoney(950), dashMoney(-250_000_000)]).toEqual(["−$35.1m", "+$3.3m", "−$1.3b", "$0", "+$950", "−$250m"]);
    expect([dashNice(30), dashNice(26_000_000), dashNice(4.9), dashNice(0.3), dashNice(0)]).toEqual([25, 25_000_000, 2.5, 0.25, 0]);
  });
  it("says why each call began and what ended it", () => {
    const bars = [bar(0, 100, 101), bar(1, 101, 102), bar(2, 102, 100), bar(3, 100, 99), bar(4, 99, 98)];
    const t = dashCalls([
      { dir: "LONG", armedTs: 0, armedPrice: 100.5, disarmedTs: 240, levelName: "PDH", levelPrice: 100.2 } as Life,
      { dir: "SHORT", armedTs: 360, armedPrice: 99, disarmedTs: null, levelName: "PDL", levelPrice: 99.5 } as Life,
    ], bars, 600);
    expect(dashWhy(t.calls[0]!)).toBe("15min candle closed at 100.50, above PDH 100.20");
    expect(dashEnded(t.calls[0]!)).toBe("ended: 15min close back below PDH");
    expect(dashWhy(t.calls[1]!)).toBe("15min candle closed at 99.00, below PDL 99.50");
    expect(dashEnded(t.calls[1]!)).toBe("");
    const flip = dashCalls([{ dir: "LONG", armedTs: 0, disarmedTs: null } as Life, { dir: "SHORT", armedTs: 240, disarmedTs: null } as Life], bars, 600);
    expect(dashEnded(flip.calls[0]!)).toBe("ended by a newer SHORT break");
  });
  it("scores a call as a stock trade its own way", () => {
    const bars = [bar(0, 100, 100), bar(1, 100, 99), bar(2, 99, 98), bar(3, 98, 99)];
    const live = dashCalls([{ dir: "SHORT", armedTs: 120, armedPrice: 100, disarmedTs: null }], bars, 480).calls[0]!;
    expect(dashTrade(live, bars, 480)).toMatchObject({ closes: [100, 99, 98, 99], heldMin: 6, live: true });
    expect(dashTrade(live, bars, 480).result).toBeCloseTo(1, 9);
    const ended = dashCalls([{ dir: "LONG", armedTs: 120, armedPrice: 100, disarmedTs: 360 }], bars, 480).calls[0]!;
    expect(dashTrade(ended, bars, 480)).toMatchObject({ closes: [100, 99, 98], heldMin: 4, live: false });
    expect(dashTrade(ended, bars, 480).result).toBeCloseTo(-2, 9);
  });
  it("puts net volume on the price scale", () => {
    expect(dashFlowScale([10, 20], [1, 2])).toBeCloseTo(0.1, 9);
    expect(dashFlowScale([10, 20], [-1, -4])).toBeCloseTo(0.2, 9);
    expect(dashFlowScale([0, 0], [1, 2])).toBe(0);
  });
  it("preserves the confirmed level explaining a SHORT call", () => {
    const life = [{ dir: "SHORT" as const, armedTs: 240, armedPrice: 99, disarmedTs: null, levelName: "PDL", levelPrice: 99.5 }];
    expect(dashRead(dashCalls(life, [bar(0, 100, 100), bar(1, 100, 99), bar(2, 99, 98)], 360), 98, 360)).toMatchObject({ side: "SHORT", level: "PDL", levelPrice: 99.5, from: 99 });
  });
  it("reads aside with no call", () => {
    expect(dashRead(dashCalls([], [bar(0, 1, 1)]), 1, 0)).toMatchObject({ side: null, count: 0, best: null, move: null });
  });
  // A day that falls for an hour, bases, then climbs back through its average price.
  const turnDay = (): Bar[] => {
    const px = [...Array.from({ length: 30 }, (_, i) => 100 - i * 0.1), ...Array.from({ length: 30 }, () => 97), ...Array.from({ length: 30 }, (_, i) => 97.1 + i * 0.1)];
    return px.map((c, i) => ({ ...bar(i, i ? px[i - 1]! : 100, c), minOfDay: 570 + i * 2 }));
  };
  it("flips the call live when momentum turns against the held break, and says why", () => {
    const bars = turnDay(), life: Life[] = [{ dir: "SHORT", armedTs: 15 * 120, armedPrice: 98.6, disarmedTs: null }];
    const t = dashCalls(life, bars) as unknown as { calls: (Call & { kind: string; endBy: string | null; score?: number })[]; sides: (string | null)[] };
    expect(t.calls.map((c) => [c.dir, c.kind])).toEqual([["SHORT", "break"], ["LONG", "turn"]]);
    const [brk, turn] = [t.calls[0]!, t.calls[1]!];
    expect(brk.endTs).toBe(turn.ts);
    expect(dashEnded(brk)).toBe("ended: momentum turned up");
    expect(turn.from).toBe(bars[turn.idx - 1]!.close);
    expect(turn.score).toBeGreaterThanOrEqual(12);
    expect(dashWhy(turn)).toContain("momentum turned up for two 2min closes");
    expect(dashWhy(turn)).toContain("at the switch: PART +");
    expect(dashWhy(turn)).toContain("two scores +");
    expect(dashWhy(turn)).toContain("momentum lean, not a pullback entry");
    expect(dashRead(t, 100, 90 * 120)).toMatchObject({ side: "LONG", count: 2 });
    // Nothing before the turn's own candle knows about it: the same day cut short still reads SHORT.
    const cut = bars.slice(0, turn.idx - 1);
    expect(dashRead(dashCalls(life, cut), 97, cut.length * 120).side).toBe("SHORT");
    // The candle still forming never flips the call.
    expect(dashRead(dashCalls(life, bars.slice(0, turn.idx), turn.ts - 60), 97, turn.ts - 60).side).toBe("SHORT");
  });
  it("hands the call back to the held break when the turn fades, and stays aside without one", () => {
    const up = turnDay(), n = up.length;
    const fade = Array.from({ length: 25 }, (_, i) => ({ ...bar(n + i, 100 - i * 0.12, 100 - (i + 1) * 0.12), minOfDay: 570 + (n + i) * 2 }));
    const bars = [...up, ...fade], life: Life[] = [{ dir: "SHORT", armedTs: 15 * 120, armedPrice: 98.6, disarmedTs: null }];
    const held = dashCalls(life, bars) as unknown as { calls: (Call & { kind: string; resumed?: boolean })[] };
    expect(held.calls.map((c) => [c.dir, c.kind])).toEqual([["SHORT", "break"], ["LONG", "turn"], ["SHORT", "break"]]);
    expect(dashEnded(held.calls[1]!)).toBe("ended: momentum faded, back to the SHORT break");
    expect(dashWhy({ ...held.calls[2]!, level: "PDL", levelPrice: 99.5 })).toBe("momentum faded and the 15min break below PDL 99.50 still holds");
    const alone = dashCalls([], bars) as unknown as { calls: (Call & { kind: string })[] };
    expect(alone.calls.every((c) => c.kind === "turn")).toBe(true);
    expect(dashEnded(alone.calls.find((c) => c.dir === "LONG")!)).toMatch(/^ended: momentum (faded|turned down)$/);
  });
  it("words the held time, the part of the day and the bell", () => {
    expect(dashHeld(31)).toBe("31m");
    expect(dashHeld(193)).toBe("3h 13m");
    expect([dashPart(600), dashPart(690), dashPart(840), dashPart(899), dashPart(900)]).toEqual(["Morning", "Midday", "Afternoon", "Afternoon", "Power"]);
    expect(dashBell(-100, 142 * 60)).toBe("2h 22m to the bell");
    expect(dashBell(-100, 14 * 60)).toBe("14m to the bell");
    expect(dashBell(-100, 0)).toBe("After the bell");
    expect(dashBell(60, 9000)).toBe("Before the bell");
  });
  it("scores drivers from price only, as a share of today's range", () => {
    const bars = Array.from({ length: 20 }, (_, i) => bar(i, 100 - i, 99 - i));
    const d = Object.fromEntries(dashDrivers(bars, 95).map((r) => [r.key, r.value]));
    expect(d["SES"]).toBe(-100);
    expect(d["30M"]).toBe(-75);
    expect(d["10M"]).toBe(-25);
    expect(d["VWAP"]).toBe(-100);
    expect(d["STDY"]).toBe(100);
    expect(dashDrivers([], NaN)).toEqual([]);
  });

  it("starts a break call at the 2min close through the level and lets the 15min close decide", () => {
    type EarlyCall = Call & { early: boolean; confirmTs: number | null; level: string | null };
    const calls = dashCalls as unknown as (l: object[], b: Bar[], now: number, levels?: Record<string, number | null>) => { calls: EarlyCall[] };
    const levels = { PDH: null, PMH: null, PDL: 99.5, PML: null };
    // 2min closes: 100, 100, 99 (crosses at 360s), 98, 98 ... the 15min candle ends at 900s.
    const bars = [bar(0, 100, 100), bar(1, 100, 100), bar(2, 100, 99), bar(3, 99, 98), bar(4, 98, 98), bar(5, 98, 98), bar(6, 98, 98), bar(7, 98, 97)];
    const engine = [{ dir: "SHORT", levelName: "PDL", levelPrice: 99.5, armedTs: 900, armedPrice: 98, disarmedTs: null }];
    const before = structuredClone(engine);
    // Before the 15min close no engine break exists yet: the call is already live from the crossing.
    const pending = calls([], bars, 600, levels).calls;
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ dir: "SHORT", ts: 360, from: 99, early: true, confirmTs: null, endTs: null, level: "PDL" });
    expect(dashWhy(pending[0]!)).toContain("waiting for the 15min close");
    // Confirmed: the same call, same start, no second mark.
    const confirmed = calls(engine, bars, 960, levels).calls;
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]).toMatchObject({ ts: 360, from: 99, early: true, confirmTs: 900, endTs: null });
    expect(dashWhy(confirmed[0]!)).toContain("confirmed by the 15min close at 98.00");
    expect(engine).toEqual(before);
    // Not confirmed: the 15min close made no break, so the call ends there.
    const failed = calls([], bars, 960, levels).calls;
    expect(failed[0]).toMatchObject({ ts: 360, endTs: 900 });
    expect(dashEnded(failed[0]!)).toContain("not confirmed");
    // A 2min close back above the level ends it before the 15min close.
    const slip = calls([], [bar(0, 100, 100), bar(1, 100, 99), bar(2, 99, 100), bar(3, 100, 100)], 480, levels).calls;
    expect(slip[0]).toMatchObject({ ts: 240, endTs: 360 });
    expect(dashEnded(slip[0]!)).toContain("2min close back above PDL");
    // A wick through the level, a forming candle, or no level prices never start a call.
    expect(calls([], [bar(0, 100, 100), { ...bar(1, 100, 100), low: 99 }], 240, levels).calls).toHaveLength(0);
    expect(calls([], bars, 300, levels).calls).toHaveLength(0);
    expect(calls(engine, bars, 960).calls[0]).toMatchObject({ ts: 900, early: false });
  });
  it("puts a call mark where the drawn line crosses its level, else on the line", () => {
    const dashMarkAt = new Function(`${source};return dashMarkAt;`)() as (p: { x: number; y: number }[], cx: number, levelY: number, reach: number) => { x: number; y: number; onLevel: boolean };
    const path = [{ x: 0, y: 10 }, { x: 10, y: 20 }, { x: 20, y: 40 }, { x: 30, y: 30 }];
    expect(dashMarkAt(path, 18, 30, 10)).toEqual({ x: 15, y: 30, onLevel: true });
    expect(dashMarkAt(path, 27, 30, 10)).toEqual({ x: 30, y: 30, onLevel: true });
    expect(dashMarkAt(path, 5, 100, 10)).toEqual({ x: 5, y: 15, onLevel: false });
    expect(dashMarkAt(path, 5, 30, 4)).toEqual({ x: 5, y: 15, onLevel: false });
  });
});
