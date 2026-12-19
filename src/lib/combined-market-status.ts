import { et } from "./elly/engine";

/** Regular-session status, including the user's 15-minute opening/closing windows. */
export function combinedMarketStatus(nowSec: number): { label: string; tone: "long" | "ready" | "short" } {
  const { dow, min } = et(nowSec);
  if (dow < 1 || dow > 5) return { label: "Market Closed", tone: "short" };
  if (min >= 555 && min < 570) return { label: "Market opening", tone: "long" };
  if (min >= 945 && min < 960) return { label: "Market closing", tone: "ready" };
  if (min >= 570 && min < 960) return { label: "Market Open", tone: "long" };
  return { label: "Market Closed", tone: "short" };
}
