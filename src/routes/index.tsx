import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Focused Live Dashboard — SPY · QQQ · IWM" },
      {
        name: "description",
        content: "Live 3-chart trading dashboard for SPY, QQQ, and IWM with 15min breaks, simple 2min entries and live alerts.",
      },
      { property: "og:title", content: "Focused Live Dashboard — SPY · QQQ · IWM" },
      {
        property: "og:description",
        content: "Live 3-chart trading dashboard for SPY, QQQ, and IWM with 15min breaks, simple 2min entries and live alerts.",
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
        src="/team2trading-dashboard.html?v=42"
        title="Focused Live Dashboard — SPY · QQQ · IWM"
        className="h-full w-full border-0"
      />
    </div>
  );
}
