import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { dashboardHtmlQuery } from "@/lib/dashboard.query";
import { readCachedDashboard, writeCachedDashboard } from "@/lib/dashboard-cache";
import { cleanFocusedZoneList, loadZonePrefs, saveZonePrefs } from "@/lib/zone-prefs";
import { useSessionLog, type Observed } from "@/hooks/use-session-log";

/** What the dashboard reports for the session review: its entries for today, checked field by field before they are kept. */
function readEntries(list: unknown): Observed[] {
  if (!Array.isArray(list)) return [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return list.slice(0, 2000).flatMap((raw: unknown): Observed[] => {
    if (!raw || typeof raw !== "object") return [];
    const e = raw as Record<string, unknown>, firedAt = num(e["firedAt"]), dir = e["dir"], result = e["result"];
    if (typeof e["key"] !== "string" || typeof e["symbol"] !== "string" || typeof e["day"] !== "string" || firedAt == null || (dir !== "LONG" && dir !== "SHORT")) return [];
    return [{
      key: e["key"].slice(0, 80), symbol: e["symbol"].slice(0, 16), dir, setup: typeof e["setup"] === "string" ? e["setup"].slice(0, 60) : "", tf: typeof e["tf"] === "string" ? e["tf"].slice(0, 12) : "",
      day: e["day"], firedAt, entry: num(e["entry"]), stop: num(e["stop"]), target: num(e["target"]), result: result === "WIN" || result === "LOSS" ? result : "OPEN", watchedFrom: num(e["watchedFrom"]),
    }];
  });
}

/** Pages the dashboard's own page picker may open. */
const PAGE_PATHS = { calculator: "/calculator", ellyd: "/ellyd", potter: "/potter", matty: "/matty", sketch: "/sketch", foelydpot: "/foelydpot", account: "/account" } as const;
const isPage = (v: unknown): v is keyof typeof PAGE_PATHS => typeof v === "string" && Object.hasOwn(PAGE_PATHS, v);

const TITLE = "Focused Live Dashboard — SPY · QQQ · IWM";
const DESCRIPTION = "Live 3-chart trading dashboard for SPY, QQQ, and IWM with 15min breaks, simple 2min entries and live alerts.";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const [cachedHtml, setCachedHtml] = useState<string | null>(null);
  useEffect(() => { setCachedHtml(readCachedDashboard()); }, []);
  const { data, isError, isPlaceholderData, refetch } = useQuery({
    ...dashboardHtmlQuery,
    // The last copy this browser saw paints at once; the fresh copy replaces it only if it changed.
    placeholderData: () => cachedHtml ? { html: cachedHtml } : undefined,
    // Re-check for a newer copy of the page; an unchanged copy keeps the same data, so the open dashboard is not reloaded.
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (data && !isPlaceholderData) writeCachedDashboard(data.html);
  }, [data, isPlaceholderData]);
  // The dashboard reports its entries here (it has no sign-in of its own); the session review keeps when each was first shown.
  const [entries, setEntries] = useState<Observed[]>([]);
  useEffect(() => {
    const w = window as unknown as { __sessionLog?: (list: unknown) => void };
    w.__sessionLog = (list) => setEntries(readEntries(list));
    return () => { delete w.__sessionLog; };
  }, []);
  useSessionLog("focused", entries, true);
  // The dashboard's zones choice is kept with the account through this page (it has no sign-in of its own).
  useEffect(() => {
    const w = window as unknown as { __zonePrefs?: { load: () => Promise<string[] | null>; save: (list: unknown) => Promise<void> } };
    w.__zonePrefs = { load: () => loadZonePrefs("focused"), save: (list) => saveZonePrefs("focused", cleanFocusedZoneList(list)) };
    return () => { delete w.__zonePrefs; };
  }, []);
  // The dashboard's page picker asks this page to switch, so the next page opens without a full reload.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      const msg: unknown = event.data;
      if (!msg || typeof msg !== "object") return;
      const { type, page } = msg as { type?: unknown; page?: unknown };
      if (type === "focused:navigate" && isPage(page)) void router.navigate({ to: PAGE_PATHS[page] });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);
  // Once the dashboard is up, fetch the other pages' code quietly so the first switch is instant.
  useEffect(() => {
    if (!data) return;
    // Keep phone bandwidth and CPU available for the current charts, not five unopened scanners.
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const timer = window.setTimeout(() => {
      for (const to of [PAGE_PATHS.calculator, PAGE_PATHS.ellyd, PAGE_PATHS.potter, PAGE_PATHS.matty, PAGE_PATHS.foelydpot]) void router.preloadRoute({ to }).catch(() => undefined);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [data, router]);
  // The page arrives only after the sign-in check, so it is shown from memory instead of a public address.
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([data.html], { type: "text/html;charset=utf-8" }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [data?.html]);

  return (
    <div className="h-dvh w-full overflow-hidden bg-background">
      {src ? (
        <iframe ref={frame} src={src} title={TITLE} className="h-full w-full border-0" />
      ) : (
        <div className="grid h-full place-items-center px-4 text-center text-[14px] text-muted-foreground" role="status">
          {isError ? (
            <p>The dashboard didn't load. <button type="button" onClick={() => void refetch()} className="font-bold text-foreground underline">Try again</button></p>
          ) : "Loading the dashboard…"}
        </div>
      )}
    </div>
  );
}
