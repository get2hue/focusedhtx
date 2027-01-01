import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import type React from "react";
import { BackToTop, PageSelect, ThemeBulb, usePageTheme, PageMenu } from "@/components/PageChrome";
import { useSignOut } from "@/hooks/use-sign-out";
import { supabase } from "@/integrations/supabase/client";
import { listPeople, type Person, type PersonStatus } from "@/lib/access";

const TITLE = "Account — Focused";
const DESCRIPTION = "Your Focused account, the people who have access to the site, and the review of each trading session.";
// The review brings its own data and rules, so it loads only when its tab is opened.
const SessionReview = lazy(() => import("@/components/review/SessionReview"));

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
  // The open tab lives in the address, so the review can be linked and reloaded.
  validateSearch: (search: Record<string, unknown>): { tab?: "review" } => (search["tab"] === "review" ? { tab: "review" } : {}),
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
const STATUS_TONE: Record<PersonStatus, string> = { owner: "text-(--dd-fg)", approved: "text-long", waiting: "text-(--dd-accent)" };

const tabLink = (on: boolean) => `inline-flex h-11 items-center border-b-2 text-[14px] transition-colors ${on ? "border-(--dd-fg) font-bold text-(--dd-fg)" : "border-transparent font-medium text-(--dd-fg2) hover:text-(--dd-fg)"}`;

function AccountPage() {
  const [dark, toggleTheme] = usePageTheme();
  const { user, isAdmin } = Route.useRouteContext();
  const { tab } = Route.useSearch();
  const review = tab === "review";
  const signOut = useSignOut();
  return (
    <div className="dd min-h-dvh">
      <header className="page-topbar flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-6 sm:py-3 relative z-10">
        <PageSelect page="account" />
        <PageMenu><ThemeBulb dark={dark} onToggle={toggleTheme} /></PageMenu>
      </header>
      <main className="mx-auto grid max-w-[1280px] grid-cols-[minmax(0,1fr)] gap-5 px-4 pb-16 pt-3 sm:px-6 sm:pt-4">
        <nav aria-label="Account sections" className="flex gap-6 border-b border-(--dd-line)">
          <Link to="/account" search={{}} aria-current={review ? undefined : "page"} className={tabLink(!review)}>Account</Link>
          <Link to="/account" search={{ tab: "review" }} aria-current={review ? "page" : undefined} className={tabLink(review)}>Session review</Link>
        </nav>
        {review ? (
          <Suspense fallback={<p role="status" className="text-[14px] text-(--dd-fg2)">Loading the review…</p>}><SessionReview /></Suspense>
        ) : (
          <div className="grid max-w-2xl gap-5">
            <h1 className="sr-only">Account</h1>
            <section className="dd-card dd-rise grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 p-4 sm:p-6" style={{ "--i": 1 } as React.CSSProperties}>
              <div className="min-w-0">
                <p className="dd-label">Signed in as</p>
                <p className="mt-2 truncate text-[17px] font-bold">{user.email}</p>
                <p className="mt-1 text-[13.5px] text-(--dd-fg2)">{isAdmin ? "You decide who gets in." : "You have access."}</p>
              </div>
              <button type="button" onClick={() => void signOut()} className="h-10 shrink-0 rounded-full border border-(--dd-line) px-4 text-[13.5px] font-medium transition-colors hover:bg-(--dd-bg)">Sign out</button>
            </section>
            {isAdmin && <People ownId={user.id} />}
          </div>
        )}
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
    <section className="dd-card dd-rise" style={{ "--i": 2 } as React.CSSProperties}>
      <div className="border-b border-(--dd-line) p-4 sm:p-6">
        <h2 className="text-[20px] font-bold">People</h2>
        <p className="mt-1 text-[13.5px] text-(--dd-fg2)" role="status">
          {people.length} registered · {waiting ? `${waiting} waiting for your approval` : "nobody waiting"}
        </p>
        {change.isError && <p role="alert" className="mt-2 text-[13px] font-bold text-short">That change didn't save. Please try again.</p>}
      </div>
      <ul className="divide-y divide-(--dd-line)">
        {people.map((p) => (
          <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 p-4 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-[15px] font-medium">{p.email || "No email"}{p.id === ownId && <span className="font-light text-(--dd-fg2)"> (you)</span>}</p>
              <p className="mt-0.5 text-[12.5px] text-(--dd-fg2)">
                <strong className={STATUS_TONE[p.status]}>{STATUS_WORD[p.status]}</strong> · registered {new Date(p.joined).toLocaleDateString()}
              </p>
            </div>
            {p.status === "waiting" && (
              <button type="button" disabled={change.isPending} onClick={() => change.mutate({ person: p, allow: true })} className="h-10 shrink-0 rounded-full bg-(--dd-accent) px-4 text-[13.5px] font-bold text-on-brand disabled:opacity-50">Approve</button>
            )}
            {p.status === "approved" && (
              <button type="button" disabled={change.isPending} onClick={() => change.mutate({ person: p, allow: false })} className="h-10 shrink-0 rounded-full border border-(--dd-line) px-4 text-[13.5px] font-medium transition-colors hover:bg-(--dd-bg) disabled:opacity-50">Remove access</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
