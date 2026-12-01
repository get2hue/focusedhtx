import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Hands the Focused dashboard page to a signed-in person who has been given access. */
export const getDashboardHtml = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    if (error || !data || data.length === 0) throw new Error("Forbidden: this account has no access yet");
    const { dashboardHtml } = await import("./dashboard.server");
    return { html: dashboardHtml };
  });
