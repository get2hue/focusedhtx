CREATE TABLE public.sketch_scan_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES public.sketch_scans(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  ticker text NOT NULL CHECK (char_length(ticker) BETWEEN 1 AND 12),
  timeframe text NOT NULL CHECK (timeframe IN ('4H','Daily','Weekly','Monthly')),
  score numeric NOT NULL CHECK (score >= 0 AND score <= 100),
  price numeric CHECK (price IS NULL OR price > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_id, ticker, timeframe)
);
CREATE INDEX sketch_scan_results_scan_score_idx ON public.sketch_scan_results (scan_id, score DESC);
REVOKE ALL ON public.sketch_scan_results FROM anon, authenticated;
GRANT SELECT ON public.sketch_scan_results TO authenticated;
GRANT ALL ON public.sketch_scan_results TO service_role;
ALTER TABLE public.sketch_scan_results ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved people read their own scan results, the owner reads all" ON public.sketch_scan_results FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')) OR (user_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'member'))));

CREATE TABLE public.sketch_scan_batches (
  scan_id uuid NOT NULL REFERENCES public.sketch_scans(id) ON DELETE CASCADE,
  timeframe text NOT NULL CHECK (timeframe IN ('4H','Daily','Weekly','Monthly')),
  batch_offset integer NOT NULL CHECK (batch_offset >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scan_id, timeframe, batch_offset)
);
REVOKE ALL ON public.sketch_scan_batches FROM anon, authenticated;
GRANT ALL ON public.sketch_scan_batches TO service_role;
ALTER TABLE public.sketch_scan_batches ENABLE ROW LEVEL SECURITY;

-- A mark takes its score and price from what the server recorded for that scan, never from the writer.
CREATE OR REPLACE FUNCTION public.sketch_mark_from_result()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE r record;
BEGIN
  SELECT score, price INTO r FROM public.sketch_scan_results
   WHERE scan_id = NEW.scan_id AND ticker = NEW.ticker AND timeframe = NEW.timeframe;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This result was not found by that scan';
  END IF;
  NEW.score := r.score;
  NEW.price := r.price;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sketch_marks_from_result BEFORE INSERT OR UPDATE ON public.sketch_marks
  FOR EACH ROW EXECUTE FUNCTION public.sketch_mark_from_result();

-- A scan starts empty and running; only the server finishes it.
DROP POLICY "Approved people record their own scans" ON public.sketch_scans;
CREATE POLICY "Approved people record their own scans" ON public.sketch_scans FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND status = 'running' AND scanned = 0 AND matches = 0 AND top_score IS NULL
    AND ((select public.has_role((select auth.uid()), 'admin')) OR (select public.has_role((select auth.uid()), 'member'))));
DROP POLICY "Approved people finish their own scans" ON public.sketch_scans;
REVOKE UPDATE ON public.sketch_scans FROM authenticated;