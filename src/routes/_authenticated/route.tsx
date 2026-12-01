import { createFileRoute, Outlet, redirect, useRouter } from "@tanstack/react-router";
import { usePageTheme } from "@/components/PageChrome";
import { useSignOut } from "@/hooks/use-sign-out";
import { supabase } from "@/integrations/supabase/client";
import { accessFor } from "@/lib/access";

// Every page under this folder needs a signed-in account that the owner has approved.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", data.user.id);
    return { user: { id: data.user.id, email: data.user.email ?? "" }, ...accessFor((roles ?? []).map((r) => r.role)) };
  },
  component: Gate,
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
          <button type="button" onClick={() => void signOut()} className="h-11 rounded-full border border-edge bg-card shadow-box text-[15px] font-semibold">Sign out</button>
        </div>
      </div>
    </main>
  );
}
