import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { usePageTheme } from "@/components/PageChrome";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";

const TITLE = "Sign in — Focused";
const DESCRIPTION = "Sign in to the Focused trading dashboard with your Google account.";

export const Route = createFileRoute("/auth")({
  // The session lives in the browser, so this page checks it there and sends signed-in people on.
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/" });
  },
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
  component: AuthPage,
});

function GoogleLogo() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="shrink-0">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

function AuthPage() {
  usePageTheme();
  const navigate = Route.useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const signIn = async () => {
    setBusy(true);
    setProblem("");
    // Google returns to this public page; the signed-in check above then sends the person on.
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/auth`,
      extraParams: { prompt: "select_account" },
    });
    if (result.redirected) return;
    if (result.error) {
      setBusy(false);
      setProblem("Google sign-in didn't finish. Please try again.");
      return;
    }
    void navigate({ to: "/" });
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 text-foreground">
      <div className="w-full max-w-sm rounded-2xl border border-foreground/40 bg-card shadow-box p-6 text-center">
        <span className="mx-auto grid size-10 place-items-center rounded-xl bg-foreground text-[17px] font-extrabold text-background">F</span>
        <h1 className="mt-4 text-2xl font-bold">Focused</h1>
        <p className="mt-1.5 text-[14px] text-muted-foreground">Sign in or register with your Google account.</p>
        {/* Google's own button colours, light and dark. */}
        <button
          type="button"
          onClick={() => void signIn()}
          disabled={busy}
          className="mt-5 flex h-11 w-full items-center justify-center gap-[10px] rounded-full border border-[#747775] bg-white px-3 text-[14px] font-medium leading-5 text-[#1F1F1F] disabled:opacity-60 dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3]"
        >
          <GoogleLogo />
          {busy ? "Opening Google…" : "Continue with Google"}
        </button>
        {problem && <p role="alert" className="mt-3 text-[13px] font-semibold text-short">{problem}</p>}
        <p className="mt-4 text-[12.5px] text-muted-foreground">New here? Your first sign-in registers you. The owner then approves your account.</p>
      </div>
    </main>
  );
}
