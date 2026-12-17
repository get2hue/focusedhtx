CREATE TABLE public.sketch_patterns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  points jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sketch_patterns_user_created_idx ON public.sketch_patterns (user_id, created_at DESC);
GRANT SELECT, INSERT, DELETE ON public.sketch_patterns TO authenticated;
GRANT ALL ON public.sketch_patterns TO service_role;
ALTER TABLE public.sketch_patterns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own sketch patterns" ON public.sketch_patterns FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people add their own sketch patterns" ON public.sketch_patterns FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people delete their own sketch patterns" ON public.sketch_patterns FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));

CREATE TABLE public.sketch_price_cache (
  cache_key text PRIMARY KEY,
  candles jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.sketch_price_cache TO service_role;
ALTER TABLE public.sketch_price_cache ENABLE ROW LEVEL SECURITY;