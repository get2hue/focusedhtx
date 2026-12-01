import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Hands the Focused dashboard page to a signed-in person who has been given access. */
// POST and no-store: a browser or proxy must never hand back an older copy of the page.
export const getDashboardHtml = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    if (error || !data || data.length === 0) throw new Error("Forbidden: this account has no access yet");
    const { dashboardHtml } = await import("./dashboard.server");
    setResponseHeader("Cache-Control", "no-store");
    return { html: dashboardHtml };
  });
