import { afterEach, expect, it, vi } from "vitest";
import { loadDaily } from "@/lib/elly/data";

const stamp = Date.UTC(2026, 11, 28, 14, 30) / 1000;
const chart = { chart: { result: [{ timestamp: [stamp - 86400, stamp], indicators: { quote: [{ open: [100, 101], high: [102, 103], low: [99, 100], close: [101, 102] }] } }] } };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("uses a same-day verified daily history through a transient failure and pauses repeat page requests", async () => {
  let now = Date.UTC(2026, 11, 28, 15, 0);
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(chart)).mockRejectedValueOnce(new Error("source down"));
  vi.stubGlobal("fetch", fetchMock);
  const first = await loadDaily("TESTA");
  now += 120_000;
  await expect(loadDaily("TESTA")).resolves.toEqual(first);
  await expect(loadDaily("TESTA")).resolves.toEqual(first);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("does not hammer a ticker with no usable daily history", async () => {
  const fetchMock = vi.fn().mockRejectedValue(new Error("source down"));
  vi.stubGlobal("fetch", fetchMock);
  await expect(loadDaily("TESTB")).rejects.toThrow("source down");
  await expect(loadDaily("TESTB")).rejects.toThrow("Prices for TESTB could not be loaded");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("never carries a cached daily history into another session", async () => {
  let now = Date.UTC(2026, 11, 28, 15, 0);
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(chart)).mockRejectedValueOnce(new Error("source down"));
  vi.stubGlobal("fetch", fetchMock);
  await loadDaily("TESTC");
  now = Date.UTC(2026, 11, 29, 15, 0);
  await expect(loadDaily("TESTC")).rejects.toThrow("source down");
});
