import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { BackToTop, PageSelect, ThemeBulb, usePageTheme } from "@/components/PageChrome";
import { useSignOut } from "@/hooks/use-sign-out";
import { supabase } from "@/integrations/supabase/client";
import { listPeople, type Person, type PersonStatus } from "@/lib/access";

const TITLE = "Account — Focused";
const DESCRIPTION = "Your Focused account and the people who have access to the site.";

// The database returns only what the signed-in person may see: their own row, or everyone for the owner.
const peopleQuery = queryOptions({
  queryKey: ["access-people"],
  queryFn: async () => {
    const [profiles, roles] = await Promise.all([
      supabase.from("profiles").select("id, email, created_at"),
      supabase.from("user_roles").select("user_id, role"),
    ]);
    if (profiles.error) throw profiles.error;
    if (roles.error) throw roles.error;
    return listPeople(profiles.data, roles.data);
  },
});

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context }) => (context.isAdmin ? context.queryClient.ensureQueryData(peopleQuery) : undefined),
  errorComponent: AccountError,
  notFoundComponent: () => <p className="p-6 text-center text-muted-foreground">Nothing here.</p>,
  component: AccountPage,
});

function AccountError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4 text-center text-foreground">
      <p className="text-[14px] text-muted-foreground">
        The list of people didn't load.{" "}
        <button type="button" onClick={() => { void router.invalidate(); reset(); }} className="font-bold text-foreground underline">Try again</button>
      </p>
    </div>
  );
}

const STATUS_WORD: Record<PersonStatus, string> = { owner: "Owner", approved: "Has access", waiting: "Waiting" };
const STATUS_TONE: Record<PersonStatus, string> = { owner: "text-foreground", approved: "text-long", waiting: "text-ready" };

function AccountPage() {
  const [dark, toggleTheme] = usePageTheme();
  const { user, isAdmin } = Route.useRouteContext();
  const signOut = useSignOut();
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-divider px-3 py-2.5 shadow-box sm:px-6 sm:py-3 relative z-10">
        <PageSelect page="account" />
        <div className="ml-auto"><ThemeBulb dark={dark} onToggle={toggleTheme} /></div>
      </header>
      <main className="mx-auto grid max-w-2xl gap-5 px-3 py-5 sm:px-6">
        <section className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-edge bg-card shadow-box p-4">
          <div className="min-w-0">
            <h1 className="text-[13px] font-semibold text-muted-foreground">Signed in as</h1>
            <p className="truncate text-[17px] font-bold">{user.email}</p>
            <p className="text-[13px] text-muted-foreground">{isAdmin ? "Owner — you decide who gets in." : "You have access."}</p>
          </div>
          <button type="button" onClick={() => void signOut()} className="h-10 shrink-0 rounded-full border border-pill bg-card shadow-box px-4 text-[14px] font-bold">Sign out</button>
        </section>
        {isAdmin && <People ownId={user.id} />}
      </main>
      <BackToTop />
    </div>
  );
}

function People({ ownId }: { ownId: string }) {
  const queryClient = useQueryClient();
  const { data: people } = useSuspenseQuery(peopleQuery);
  const change = useMutation({
    mutationFn: async ({ person, allow }: { person: Person; allow: boolean }) => {
      const { error } = allow
        ? await supabase.from("user_roles").insert({ user_id: person.id, role: "member" })
        : await supabase.from("user_roles").delete().eq("user_id", person.id).eq("role", "member");
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: peopleQuery.queryKey }),
  });
  const waiting = people.filter((p) => p.status === "waiting").length;

  return (
    <section className="rounded-2xl border border-edge bg-card shadow-box">
      <div className="border-b border-divider px-4 py-3">
        <h2 className="text-[17px] font-bold">People</h2>
        <p className="text-[13px] text-muted-foreground" role="status">
          {people.length} registered · {waiting ? `${waiting} waiting for your approval` : "nobody waiting"}
        </p>
        {change.isError && <p role="alert" className="mt-1 text-[13px] font-semibold text-short">That change didn't save. Please try again.</p>}
      </div>
      <ul>
        {people.map((p) => (
          <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-divider px-4 py-3 last:border-b-0">
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{p.email || "No email"}{p.id === ownId && <span className="font-normal text-muted-foreground"> (you)</span>}</p>
              <p className="text-[12.5px] text-muted-foreground">
                <strong className={STATUS_TONE[p.status]}>{STATUS_WORD[p.status]}</strong> · registered {new Date(p.joined).toLocaleDateString()}
              </p>
            </div>
            {p.status === "waiting" && (
              <button type="button" disabled={change.isPending} onClick={() => change.mutate({ person: p, allow: true })} className="h-9 shrink-0 rounded-full bg-foreground shadow-box px-4 text-[13px] font-bold text-background disabled:opacity-50">Approve</button>
            )}
            {p.status === "approved" && (
              <button type="button" disabled={change.isPending} onClick={() => change.mutate({ person: p, allow: false })} className="h-9 shrink-0 rounded-full border border-pill bg-card shadow-box px-4 text-[13px] font-semibold disabled:opacity-50">Remove access</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
