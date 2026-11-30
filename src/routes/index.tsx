import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "@Team2Trading Live Dashboard — SPY · QQQ · IWM" },
      {
        name: "description",
        content: "Live 3-chart trading dashboard for SPY, QQQ, and IWM implementing @Team2Trading's 15m breaks, 2m 13 EMA pullbacks, 48 EMA adds, flag channels, and real-time alerts.",
      },
      { property: "og:title", content: "@Team2Trading Live Dashboard — SPY · QQQ · IWM" },
      {
        property: "og:description",
        content: "Live 3-chart trading dashboard for SPY, QQQ, and IWM implementing @Team2Trading's 15m breaks, 2m 13 EMA pullbacks, 48 EMA adds, flag channels, and real-time alerts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div className="h-dvh w-full overflow-hidden bg-background">
      <iframe
        src="/team2trading-dashboard.html?v=10"
        title="@Team2Trading Live Dashboard — SPY · QQQ · IWM"
        className="h-full w-full border-0"
      />
    </div>
  );
}
