DROP POLICY "Approved people change their own marks" ON public.sketch_marks;
CREATE POLICY "Approved people change their own marks" ON public.sketch_marks FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()) AND scan_id IN (SELECT s.id FROM public.sketch_scans s WHERE s.user_id = (select auth.uid())));

ALTER TABLE public.sketch_marks
  ADD CONSTRAINT sketch_marks_score_check CHECK (score >= 0 AND score <= 100),
  ADD CONSTRAINT sketch_marks_price_check CHECK (price IS NULL OR price > 0);

DROP POLICY "Approved people finish their own scans" ON public.sketch_scans;
CREATE POLICY "Approved people finish their own scans" ON public.sketch_scans FOR UPDATE TO authenticated
  USING (status = 'running' AND user_id = (select auth.uid()) AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))))
  WITH CHECK (user_id = (select auth.uid()));

ALTER TABLE public.sketch_scans
  ADD CONSTRAINT sketch_scans_scanned_max CHECK (scanned <= 2000),
  ADD CONSTRAINT sketch_scans_matches_max CHECK (matches <= 8000),
  ADD CONSTRAINT sketch_scans_top_score_check CHECK (top_score IS NULL OR (top_score >= 0 AND top_score <= 100));

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id and role = _role
      and (_user_id = (select auth.uid()) or (select auth.role()) = 'service_role')
  )
$$;