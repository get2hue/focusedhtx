import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*ALERT_REACH_START*/")[1]?.split("/*ALERT_REACH_END*/")[0];
if (!source) throw new Error("Alert reach block missing");
const alertReach = new Function(`${source}; return alertReach;`)() as (sound: boolean, notif: boolean, permission: string) => { ok: boolean; text: string };

describe("Focused alert reach", () => {
  it("says no alert will reach the user when the sound is off and notifications are not allowed", () => {
    expect(alertReach(false, true, "default").ok).toBe(false);
    expect(alertReach(false, true, "denied").ok).toBe(false);
    expect(alertReach(false, false, "granted").ok).toBe(false);
  });
  it("counts the sound or an allowed notification as a working alert", () => {
    expect(alertReach(true, false, "default").ok).toBe(true);
    expect(alertReach(false, true, "granted").ok).toBe(true);
    expect(alertReach(true, true, "granted").ok).toBe(true);
  });
});
