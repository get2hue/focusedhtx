CREATE TABLE public.session_replays (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  day date NOT NULL,
  page text NOT NULL CHECK (page IN ('potter', 'matty')),
  replayed_at timestamptz NOT NULL DEFAULT now(),
  entries integer NOT NULL DEFAULT 0 CHECK (entries >= 0),
  failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
  PRIMARY KEY (user_id, day, page)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.session_replays TO authenticated;
GRANT ALL ON public.session_replays TO service_role;
ALTER TABLE public.session_replays ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own session replays" ON public.session_replays FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))));
CREATE POLICY "Approved people add their own session replays" ON public.session_replays FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))));
CREATE POLICY "Approved people change their own session replays" ON public.session_replays FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Approved people delete their own session replays" ON public.session_replays FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'member'::public.app_role))));