CREATE TABLE public.elly_setup_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  day date NOT NULL,
  symbol text NOT NULL,
  dir text NOT NULL CHECK (dir IN ('LONG','SHORT')),
  ready_at timestamptz,
  start_at timestamptz,
  late_at timestamptz,
  called_at timestamptz,
  called_lane text CHECK (called_lane IN ('ENTER','START')),
  called_entry_at timestamptz,
  fired_at timestamptz,
  early boolean,
  entry numeric,
  stop numeric,
  t1 numeric,
  result text CHECK (result IN ('T1','STOP','OPEN')),
  best_pct numeric,
  verdict text CHECK (verdict IN ('CALLED','LATE','SEEN','MISSED','AWAY')),
  delay_min numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, day, symbol, dir)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.elly_setup_tracks TO authenticated;
GRANT ALL ON public.elly_setup_tracks TO service_role;
ALTER TABLE public.elly_setup_tracks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own setup tracks" ON public.elly_setup_tracks FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people add their own setup tracks" ON public.elly_setup_tracks FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people change their own setup tracks" ON public.elly_setup_tracks FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Approved people delete their own setup tracks" ON public.elly_setup_tracks FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));

CREATE TABLE public.elly_watch_spans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  day date NOT NULL,
  from_at timestamptz NOT NULL,
  to_at timestamptz NOT NULL,
  UNIQUE (user_id, from_at)
);
CREATE INDEX elly_watch_spans_user_day_idx ON public.elly_watch_spans (user_id, day);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.elly_watch_spans TO authenticated;
GRANT ALL ON public.elly_watch_spans TO service_role;
ALTER TABLE public.elly_watch_spans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own watch spans" ON public.elly_watch_spans FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people add their own watch spans" ON public.elly_watch_spans FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people change their own watch spans" ON public.elly_watch_spans FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Approved people delete their own watch spans" ON public.elly_watch_spans FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));

CREATE VIEW public.elly_track_days WITH (security_invoker = true) AS
SELECT user_id, day,
  count(*)::int AS entries,
  count(*) FILTER (WHERE verdict = 'CALLED')::int AS called,
  count(*) FILTER (WHERE verdict = 'LATE')::int AS late,
  count(*) FILTER (WHERE verdict = 'SEEN')::int AS seen,
  count(*) FILTER (WHERE verdict = 'MISSED')::int AS missed,
  count(*) FILTER (WHERE verdict = 'AWAY')::int AS away,
  count(*) FILTER (WHERE result = 'T1' AND verdict <> 'AWAY')::int AS winners,
  count(*) FILTER (WHERE result = 'T1' AND verdict = 'CALLED')::int AS winners_called,
  round(avg(delay_min) FILTER (WHERE verdict = 'CALLED'), 1) AS avg_delay_min
FROM public.elly_setup_tracks
WHERE fired_at IS NOT NULL AND verdict IS NOT NULL
GROUP BY user_id, day;
GRANT SELECT ON public.elly_track_days TO authenticated;
GRANT ALL ON public.elly_track_days TO service_role;