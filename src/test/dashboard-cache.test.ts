import { beforeEach, expect, it } from "vitest";
import { clearCachedDashboard, readCachedDashboard, writeCachedDashboard } from "@/lib/dashboard-cache";

beforeEach(() => window.localStorage.clear());
it("returns the last dashboard immediately for a repeat visit", () => {
  expect(readCachedDashboard()).toBeNull();
  const html = "<html>" + "dashboard".repeat(200) + "</html>";
  writeCachedDashboard(html);
  expect(readCachedDashboard()).toBe(html);
  const fresh = html + "<!-- updated -->";
  writeCachedDashboard(fresh);
  expect(readCachedDashboard()).toBe(fresh);
});
it("removes the downloaded dashboard at sign-out", () => {
  writeCachedDashboard("dashboard".repeat(200));
  clearCachedDashboard();
  expect(readCachedDashboard()).toBeNull();
});