import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { clearCachedDashboard } from "@/lib/dashboard-cache";

/** Signs out: stops and drops loaded data first, then ends the session and returns to sign-in. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    clearCachedDashboard();
    await supabase.auth.signOut();
    void navigate({ to: "/auth", replace: true });
  };
}
