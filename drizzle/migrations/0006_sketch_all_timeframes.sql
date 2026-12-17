ALTER TABLE public.sketch_scans DROP CONSTRAINT IF EXISTS sketch_scans_timeframe_check;
ALTER TABLE public.sketch_scans ADD CONSTRAINT sketch_scans_timeframe_check CHECK (timeframe IN ('4H','Daily','Weekly','Monthly','All'));
ALTER TABLE public.sketch_marks ADD COLUMN timeframe text NOT NULL DEFAULT '' CHECK (timeframe IN ('','4H','Daily','Weekly','Monthly'));
ALTER TABLE public.sketch_marks DROP CONSTRAINT IF EXISTS sketch_marks_scan_id_ticker_key;
ALTER TABLE public.sketch_marks ADD CONSTRAINT sketch_marks_scan_ticker_timeframe_key UNIQUE (scan_id, ticker, timeframe);