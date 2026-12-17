CREATE TABLE public.zone_prefs (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  focused text[],
  combined text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.zone_prefs TO authenticated;
GRANT ALL ON public.zone_prefs TO service_role;
ALTER TABLE public.zone_prefs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own zone prefs" ON public.zone_prefs FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))));
CREATE POLICY "Approved people add their own zone prefs" ON public.zone_prefs FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))));
CREATE POLICY "Approved people change their own zone prefs" ON public.zone_prefs FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))))
  WITH CHECK (user_id = (SELECT auth.uid()));