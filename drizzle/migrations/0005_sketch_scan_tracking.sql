CREATE TABLE public.sketch_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  pattern text NOT NULL CHECK (char_length(pattern) BETWEEN 1 AND 60),
  timeframe text NOT NULL CHECK (timeframe IN ('4H','Daily','Weekly','Monthly')),
  window_len integer NOT NULL CHECK (window_len BETWEEN 1 AND 500),
  threshold integer NOT NULL CHECK (threshold BETWEEN 0 AND 100),
  scanned integer NOT NULL DEFAULT 0 CHECK (scanned >= 0),
  matches integer NOT NULL DEFAULT 0 CHECK (matches >= 0),
  top_score numeric,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','stopped')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sketch_scans_user_created_idx ON public.sketch_scans (user_id, created_at DESC);
CREATE INDEX sketch_scans_created_idx ON public.sketch_scans (created_at DESC);
GRANT SELECT, INSERT, UPDATE ON public.sketch_scans TO authenticated;
GRANT ALL ON public.sketch_scans TO service_role;
ALTER TABLE public.sketch_scans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own scans, the owner reads all" ON public.sketch_scans FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')) OR (user_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people record their own scans" ON public.sketch_scans FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people finish their own scans" ON public.sketch_scans FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.sketch_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  scan_id uuid NOT NULL REFERENCES public.sketch_scans(id) ON DELETE CASCADE,
  ticker text NOT NULL CHECK (char_length(ticker) BETWEEN 1 AND 12),
  verdict text NOT NULL CHECK (verdict IN ('saved','dismissed')),
  score numeric NOT NULL,
  price numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_id, ticker)
);
CREATE INDEX sketch_marks_user_created_idx ON public.sketch_marks (user_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sketch_marks TO authenticated;
GRANT ALL ON public.sketch_marks TO service_role;
ALTER TABLE public.sketch_marks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own marks, the owner reads all" ON public.sketch_marks FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')) OR (user_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people mark results of their own scans" ON public.sketch_marks FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND scan_id IN (select id from public.sketch_scans where user_id = (select auth.uid())) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
CREATE POLICY "Approved people change their own marks" ON public.sketch_marks FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Approved people remove their own marks" ON public.sketch_marks FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));