import { createFileRoute, redirect } from "@tanstack/react-router";

// Session review moved under Account as a tab; the old address still opens it.
export const Route = createFileRoute("/_authenticated/review")({
  beforeLoad: () => { throw redirect({ to: "/account", search: { tab: "review" }, replace: true }); },
});
