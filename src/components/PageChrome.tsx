// Header pieces shared by the app's own pages (Calculator, Potter): the page dropdown, the
// light/dark bulb and the back-to-top arrow.
import { IconHint } from "@/components/trio/IconHint";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useIpadMode } from "@/lib/ipad-mode";
import { ArrowUp, ChevronDown, ChevronUp, Lightbulb, LightbulbOff, Menu, Tablet } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

/** The Focused dashboard's saved settings; its `theme` is shared so every page switches together. */
const SETTINGS_KEY = "t2t_settings_v1";
const PAGES = [
  { value: "focused", label: "Focused", to: "/" },
  { value: "ellyd", label: "EllyD", to: "/ellyd" },
  { value: "foelydpot", label: "Combined", to: "/foelydpot" },
  { value: "potter", label: "Potter", to: "/potter" },
  { value: "matty", label: "Matty", to: "/matty" },
  { value: "sketch", label: "Sketch", to: "/sketch" },
  { value: "review", label: "Review", to: "/review" },
  { value: "account", label: "Account", to: "/account" },
  { value: "calculator", label: "Calculator", to: "/calculator" },
] as const;
export type PageName = (typeof PAGES)[number]["value"];

/** Reads the saved light/dark choice after load and returns it with a switch that saves it. */
export function usePageTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    try {
      const settings: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null");
      if (settings && typeof settings === "object" && (settings as Record<string, unknown>)["theme"] === "dark") setDark(true);
    } catch { /* keep light */ }
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    return () => document.documentElement.classList.remove("dark");
  }, [dark]);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null");
      const settings = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, theme: next ? "dark" : "light" }));
    } catch { /* storage is optional */ }
  };
  return [dark, toggle];
}

export function PageSelect({ page }: { page: PageName }) {
  const navigate = useNavigate();
  const router = useRouter();
  const warmPages = () => {
    // A phone's page picker must not download every scanner before the person chooses a page.
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    for (const next of PAGES) if (next.value !== page && next.value !== "account") void router.preloadRoute({ to: next.to }).catch(() => undefined);
  };
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-[26px] place-items-center rounded-lg bg-foreground text-[11px] font-extrabold text-[var(--topbar)]">{PAGES.find((p) => p.value === page)?.label.charAt(0)}</span>
      <span className="relative inline-flex rounded-full border border-pill bg-muted p-[3px] shadow-box">
      <select
        aria-label="Page"
        onFocus={warmPages}
        onPointerEnter={warmPages}
        value={page}
        onChange={(e) => { const next = PAGES.find((p) => p.value === e.target.value); if (next && next.value !== page) void navigate({ to: next.to }); }}
        className="cursor-pointer appearance-none rounded-full bg-brand py-[5px] pl-3.5 pr-8 text-[13px] font-semibold text-on-brand [&>option]:bg-card [&>option]:text-foreground"
      >
        {PAGES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-3.5 -translate-y-1/2 text-background" aria-hidden />
      </span>
      <span id="data-heartbeat-slot" className="inline-flex shrink-0" />
    </div>
  );
}

/** The header's controls: in a row from tablet up, behind a hamburger button on phones. */
export function PageMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconHint word={open ? "Close menu" : "Menu"}><button type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="page-menu" onClick={() => setOpen(!open)} className="ml-auto grid size-11 place-items-center rounded-full border border-pill bg-card shadow-box sm:hidden">
        {open ? <ChevronUp className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />}
      </button></IconHint>
      <div id="page-menu" className={`${open ? "flex" : "hidden"} min-w-0 max-w-full basis-full flex-wrap items-center gap-2 max-sm:[&>button]:min-h-11 max-sm:[&>label]:min-h-11 sm:ml-auto sm:flex sm:basis-auto sm:justify-end`}>{children}</div>
    </>
  );
}

export function ThemeBulb({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={label} className="grid size-8 place-items-center rounded-full border border-pill bg-card shadow-box">
      {dark ? <LightbulbOff className="size-4" aria-hidden /> : <Lightbulb className="size-4 fill-ready/40" aria-hidden />}
    </button>
  );
}

/** The iPad layout switch: exists on an iPad only. */
export function IpadToggle() {
  const { device, on, toggle } = useIpadMode();
  if (!device) return null;
  return (
    <IconHint word={on ? "iPad layout on" : "iPad layout"}><button type="button" onClick={toggle} aria-pressed={on} aria-label="iPad layout" className={`grid size-10 place-items-center rounded-full border shadow-box ${on ? "border-brand bg-brand text-on-brand" : "border-pill bg-card"}`}>
      <Tablet className="size-[18px]" aria-hidden />
    </button></IconHint>
  );
}

/** A round arrow that appears once the page is scrolled down and returns to the top. */
export function BackToTop() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const sync = () => setScrolled(window.scrollY > 300);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);
  if (!scrolled) return null;
  return (
    <IconHint word="Back to top"><button type="button" aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      className="fixed bottom-4 right-4 z-50 grid size-10 place-items-center rounded-full bg-brand text-on-brand shadow-lg">
      <ArrowUp className="size-5" aria-hidden />
    </button></IconHint>
  );
}

/** One short notice at a time: a single line that shows for a few seconds, then goes away by itself. */
export function BriefNotice({ text }: { text: string }) {
  const [shown, setShown] = useState("");
  useEffect(() => {
    setShown(text);
    if (!text) return;
    const timer = window.setTimeout(() => setShown(""), 5000);
    return () => window.clearTimeout(timer);
  }, [text]);
  if (!shown) return null;
  return (
    <p role="status" className="fixed left-1/2 top-2.5 z-[70] max-w-[min(92vw,520px)] -translate-x-1/2 truncate rounded-full bg-foreground shadow-box px-4 py-2 text-[13px] font-semibold text-background shadow-lg">
      {shown}
    </p>
  );
}

/** The direction at first glance: a solid green "▲ Long" or red "▼ Short" tag (or Calls / Puts). */
export function SideTag({ long, word }: { long: boolean; word: string }) {
  return (
    <span data-side={long ? "long" : "short"} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12.5px] font-extrabold uppercase tracking-wide text-background ${long ? "bg-long" : "bg-short"}`}>
      <span aria-hidden>{long ? "▲" : "▼"}</span>{word}
    </span>
  );
}

/** The newest price and how far it is from the trigger (before the entry) or has moved since it (after). */
export function NowTag({ now, trigger, long, fired }: { now: number | undefined; trigger: number; long: boolean; fired: boolean }) {
  if (now == null || !Number.isFinite(now) || !(trigger > 0)) return null;
  const move = ((now - trigger) / trigger) * 100 * (long ? 1 : -1);
  const text = fired ? `${move >= 0 ? "+" : "−"}${Math.abs(move).toFixed(1)}% since entry` : `${Math.abs(move).toFixed(1)}% ${move < 0 ? "to trigger" : "past trigger"}`;
  return (
    <span className="ml-auto text-right leading-tight tabular-nums">
      <span className="block text-[15px] font-bold">Now {now >= 1000 ? now.toFixed(0) : now.toFixed(2)}</span>
      <span className={`block text-[12px] font-semibold ${fired ? (move >= 0 ? "text-long" : "text-short") : "text-muted-foreground"}`}>{text}</span>
    </span>
  );
}

// One shared watcher tells every chart when the page's layout moved, so forty charts cost one measurement pass.
const layoutSubs = new Set<() => void>();
let layoutWatch: ResizeObserver | null = null, layoutFrame = 0;
const layoutMoved = () => { if (!layoutFrame) layoutFrame = window.requestAnimationFrame(() => { layoutFrame = 0; for (const fn of [...layoutSubs]) fn(); }); };
function onLayout(fn: () => void): () => void {
  layoutSubs.add(fn);
  if (!layoutWatch) { layoutWatch = new ResizeObserver(layoutMoved); layoutWatch.observe(document.body); window.addEventListener("resize", layoutMoved); }
  return () => { layoutSubs.delete(fn); };
}

/**
 * A chart box's real size in whole pixels plus the tiny shift that puts the drawing exactly on the screen's
 * pixel grid. A chart is drawn at the size it is shown (stretching lands candles between pixels and blurs
 * them), and text above a chart often leaves it a fraction of a pixel off the grid, which smears every edge.
 * Put the ref on the holder and the style on the drawing inside it.
 */
export function useCrispBox<T extends HTMLElement>(fallback: number, min = 1): [RefObject<T | null>, number, CSSProperties, number] {
  const holder = useRef<T>(null);
  const [box, setBox] = useState({ w: fallback, h: 0, x: 0, y: 0 });
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const snap = (v: number) => Math.round((Math.round(v * dpr) / dpr - v) * 1000) / 1000;
      const next = { w: Math.max(min, Math.floor(el.clientWidth)), h: Math.floor(el.clientHeight), x: snap(r.left + window.scrollX), y: snap(r.top + window.scrollY) };
      setBox((old) => (old.w === next.w && old.h === next.h && old.x === next.x && old.y === next.y ? old : next));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const off = onLayout(fit);
    return () => { ro.disconnect(); off(); };
  }, [min]);
  return [holder, box.w, { position: "relative", left: box.x, top: box.y }, box.h];
}
