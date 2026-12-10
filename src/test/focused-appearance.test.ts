import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const initialization = html.slice(html.indexOf("  const DEFAULT_SETTINGS ="), html.indexOf("  // Only whole multiples"));
const loadSettings = new Function("saved", `
  const MIN_REFRESH_SEC = 900, CORE_SYMBOLS = ["SPY", "QQQ", "IWM"];
  const STORAGE_KEYS = { settings: "test" };
  const loadJsonStorage = () => saved;
  const saveJsonStorage = () => {};
  ${initialization}
  return settings;
`) as (saved: Record<string, unknown>) => { warmCards: boolean; warmCardsVersion: number };

it("defaults all Focused cards to cream, including previously saved appearances", () => {
  expect(loadSettings({}).warmCards).toBe(true);
  expect(loadSettings({ warmCards: false }).warmCards).toBe(true);
});

it("remembers the bulb choice to return to the original color after adopting cream", () => {
  expect(loadSettings({ warmCards: false, warmCardsVersion: 1 }).warmCards).toBe(false);
  expect(loadSettings({ warmCards: true, warmCardsVersion: 1 }).warmCards).toBe(true);
});

it("toggles dark frosting independently of the light-mode cream choice", () => {
  const handler = html.slice(html.indexOf('      tState.dom.cardLight.addEventListener("click", () => {'), html.indexOf('      tState.dom.zoomLock.addEventListener'));
  const toggle = new Function("settings", `
    const tState = { dom: { cardLight: { addEventListener: (_event, callback) => callback() } } };
    const STORAGE_KEYS = { settings: "test" };
    const saveJsonStorage = () => {}, applyAppearance = () => {};
    ${handler}
  `) as (settings: { theme: string; warmCards: boolean; frostyCards: boolean }) => void;
  const settings = { theme: "dark", warmCards: true, frostyCards: false };
  toggle(settings);
  expect(settings).toEqual({ theme: "dark", warmCards: true, frostyCards: true });
  toggle(settings);
  expect(settings.frostyCards).toBe(false);
  settings.theme = "light";
  toggle(settings);
  expect(settings).toEqual({ theme: "light", warmCards: false, frostyCards: false });
});