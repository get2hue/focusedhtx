CREATE TABLE public.session_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  day date NOT NULL,
  page text NOT NULL CHECK (page IN ('focused','potter','matty')),
  key text NOT NULL,
  symbol text NOT NULL,
  dir text NOT NULL CHECK (dir IN ('LONG','SHORT')),
  setup text NOT NULL DEFAULT '',
  tf text NOT NULL DEFAULT '',
  fired_at timestamptz,
  shown_at timestamptz,
  entry numeric,
  stop numeric,
  target numeric,
  result text CHECK (result IN ('WIN','LOSS','OPEN')),
  best_pct numeric,
  verdict text CHECK (verdict IN ('CALLED','LATE','MISSED','AWAY','UNCONFIRMED')),
  delay_min numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, day, page, key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.session_entries TO authenticated;
GRANT ALL ON public.session_entries TO service_role;
ALTER TABLE public.session_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own session entries" ON public.session_entries FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people add their own session entries" ON public.session_entries FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people change their own session entries" ON public.session_entries FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Approved people delete their own session entries" ON public.session_entries FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));

CREATE TABLE public.session_watch_spans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  page text NOT NULL CHECK (page IN ('focused','potter','matty')),
  day date NOT NULL,
  from_at timestamptz NOT NULL,
  to_at timestamptz NOT NULL,
  UNIQUE (user_id, page, from_at)
);
CREATE INDEX session_watch_spans_user_day_idx ON public.session_watch_spans (user_id, day, page);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.session_watch_spans TO authenticated;
GRANT ALL ON public.session_watch_spans TO service_role;
ALTER TABLE public.session_watch_spans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own session watch spans" ON public.session_watch_spans FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people add their own session watch spans" ON public.session_watch_spans FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people change their own session watch spans" ON public.session_watch_spans FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Approved people delete their own session watch spans" ON public.session_watch_spans FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));