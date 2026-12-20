import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const handler = html.split('document.getElementById("clearWatchlistBtn").addEventListener("click", () => {')[1]?.split('\n    });')[0];
if (!handler) throw new Error("Clear watchlist handler missing");

it("clears all Focus tickers and the selected ticker, saves the empty list and refreshes the view", () => {
  const settings = { watchlist: ["SPY", "QQQ", "AMD"], focus: "AMD" };
  const save = vi.fn(), render = vi.fn(), apply = vi.fn();
  const message = { textContent: "" };
  new Function("settings", "saveJsonStorage", "STORAGE_KEYS", "document", "renderWatchlist", "applyView", handler)(
    settings, save, { settings: "settings" }, { getElementById: () => message }, render, apply,
  );
  expect(settings).toEqual({ watchlist: [], focus: "" });
  expect(save).toHaveBeenCalledWith("settings", settings);
  expect(render).toHaveBeenCalledOnce();
  expect(apply).toHaveBeenCalledOnce();
});