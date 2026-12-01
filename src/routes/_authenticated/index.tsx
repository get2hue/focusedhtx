import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getDashboardHtml } from "@/lib/dashboard.functions";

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
  const fetchHtml = useServerFn(getDashboardHtml);
  const { data, isError, refetch } = useQuery({
    queryKey: ["dashboard-html"],
    queryFn: () => fetchHtml(),
    // Re-check for a newer copy of the page; an unchanged copy keeps the same data, so the open dashboard is not reloaded.
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  // The page arrives only after the sign-in check, so it is shown from memory instead of a public address.
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([data.html], { type: "text/html;charset=utf-8" }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [data]);

  return (
    <div className="h-dvh w-full overflow-hidden bg-background">
      {src ? (
        <iframe src={src} title={TITLE} className="h-full w-full border-0" />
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
