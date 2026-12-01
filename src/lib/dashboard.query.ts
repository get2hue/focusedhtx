import { queryOptions } from "@tanstack/react-query";
import { getDashboardHtml } from "./dashboard.functions";

/** The Focused dashboard page. Shared so the sign-in gate can start the download before the page renders. */
export const dashboardHtmlQuery = queryOptions({
  queryKey: ["dashboard-html"],
  queryFn: () => getDashboardHtml(),
  staleTime: 30_000,
  // Kept while the tab is open, so coming back to Focused from another page shows it at once.
  gcTime: Infinity,
  retry: 1,
});
