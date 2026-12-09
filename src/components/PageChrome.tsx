// Header pieces shared by the app's own pages (Calculator, Potter): the page dropdown, the
// light/dark bulb and the back-to-top arrow.
import { useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowUp, ChevronDown, Lightbulb, LightbulbOff } from "lucide-react";
import { useEffect, useState } from "react";

/** The Focused dashboard's saved settings; its `theme` is shared so every page switches together. */
const SETTINGS_KEY = "t2t_settings_v1";
const PAGES = [
  { value: "focused", label: "Focused", to: "/" },
  { value: "calculator", label: "Calculator", to: "/calculator" },
  { value: "ellyd", label: "EllyD", to: "/ellyd" },
  { value: "potter", label: "Potter", to: "/potter" },
  { value: "matty", label: "Matty", to: "/matty" },
  { value: "account", label: "Account", to: "/account" },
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
  const warmPages = () => { for (const next of PAGES) if (next.value !== page && next.value !== "account") void router.preloadRoute({ to: next.to }).catch(() => undefined); };
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-[26px] place-items-center rounded-lg bg-foreground text-[11px] font-extrabold text-[var(--topbar)]">{page.charAt(0).toUpperCase()}</span>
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
    </div>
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
    <button type="button" aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      className="fixed bottom-4 right-4 z-50 grid size-10 place-items-center rounded-full bg-brand text-on-brand shadow-lg">
      <ArrowUp className="size-5" aria-hidden />
    </button>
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
