# src/routes/api/public

- `/api/public/gappers` reads the last session while the next one's premarket has not started (Yahoo already points at the next day overnight). Why: the scan came back empty every evening and weekend.
- Scans download history in batches: `preload` asks `/api/public/yahoo?symbols=…&ranges=…` for `BATCH` stocks at once (Matty: `preloadScan`), `load` reads what came back and falls back to one request per stock; every download has a timeout. Why: hundreds of single requests made the scan crawl, and one stuck request froze it at "0 of 242".
