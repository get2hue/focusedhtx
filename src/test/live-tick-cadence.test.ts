import { readFileSync } from "node:fs";
import { createElement } from "react";
import { render, act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TICK_MS, useLiveTicks } from "@/lib/live-ticks";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("Focused uses the same two-second tick pace as EllyD and Combined", () => {
  const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
  const block = html.split("/*LIVE_TICK_START*/")[1]?.split("/*LIVE_TICK_END*/")[0];
  if (!block) throw new Error("Focused tick block missing");
  expect(new Function(`${block}; return TICK_MS;`)()).toBe(TICK_MS);
  expect(TICK_MS).toBe(2000);
});

it("checks every two seconds but never overlaps a pending batched request", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T15:00:00Z"));
  const fetch = vi.fn().mockReturnValue(new Promise(() => {}));
  vi.stubGlobal("fetch", fetch);
  function Probe() { useLiveTicks(["SPY", "QQQ"], () => {}); return null; }
  const view = render(createElement(Probe));
  await act(async () => { vi.advanceTimersByTime(1999); });
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => { vi.advanceTimersByTime(1); });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[0]).toBe("/api/public/yahoo?ticks=SPY,QQQ");
  await act(async () => { vi.advanceTimersByTime(6000); });
  expect(fetch).toHaveBeenCalledTimes(1);
  view.unmount();
});