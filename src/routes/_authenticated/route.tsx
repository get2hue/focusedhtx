import { createFileRoute, Outlet, redirect, useRouter } from "@tanstack/react-router";
import { usePageTheme } from "@/components/PageChrome";
import { useSignOut } from "@/hooks/use-sign-out";
import { supabase } from "@/integrations/supabase/client";
import { accessFor, type AppRole } from "@/lib/access";
import { dashboardHtmlQuery } from "@/lib/dashboard.query";

/** How long an approved person's access is remembered, so switching pages does not wait on the network. */
const ACCESS_FRESH_MS = 2 * 60 * 1000;

// Every page under this folder needs a signed-in account that the owner has approved.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ context, location }) => {
    // The saved session is read without a network trip; the database and every server function
    // still verify the person themselves, so this check only decides what the page shows.
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) throw redirect({ to: "/auth" });
    // The dashboard download starts now, alongside the access check, instead of after it.
    if (location.pathname === "/") void context.queryClient.prefetchQuery(dashboardHtmlQuery);
    const rolesKey = ["my-roles", user.id];
    const roles = await context.queryClient.fetchQuery({
      queryKey: rolesKey,
      staleTime: ACCESS_FRESH_MS,
      queryFn: async (): Promise<AppRole[]> => {
        const { data: rows } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
        return (rows ?? []).map((r) => r.role);
      },
    });
    const access = accessFor(roles);
    // Someone still waiting is asked again every time, so an approval shows up straight away.
    if (!access.approved) context.queryClient.removeQueries({ queryKey: rolesKey });
    return { user: { id: user.id, email: user.email ?? "" }, ...access };
  },
  component: Gate,
  // Paint at once while the saved session and access are checked, instead of a blank screen.
  pendingMs: 0,
  pendingComponent: () => (
    <div role="status" className="grid min-h-dvh place-items-center bg-background px-4 text-[14px] text-muted-foreground">Loading…</div>
  ),
});

function Gate() {
  const { approved, user } = Route.useRouteContext();
  if (approved) return <Outlet />;
  return <Waiting email={user.email} />;
}

function Waiting({ email }: { email: string }) {
  usePageTheme();
  const router = useRouter();
  const signOut = useSignOut();
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 text-foreground">
      <div className="w-full max-w-sm rounded-2xl border border-edge bg-card shadow-box p-6 text-center">
        <span className="mx-auto grid size-10 place-items-center rounded-xl bg-foreground text-[17px] font-extrabold text-background">F</span>
        <h1 className="mt-4 text-xl font-bold">Waiting for approval</h1>
        <p className="mt-2 text-[14px] text-muted-foreground">
          You're registered as <strong className="break-all text-foreground">{email}</strong>. The owner needs to approve your account before you can come in.
        </p>
        <div className="mt-5 grid gap-2">
          <button type="button" onClick={() => void router.invalidate()} className="h-11 rounded-full bg-foreground text-[15px] font-bold text-background">Check again</button>
          <button type="button" onClick={() => void signOut()} className="h-11 rounded-full border border-pill bg-card shadow-box text-[15px] font-semibold">Sign out</button>
        </div>
      </div>
    </main>
  );
}
