// Header pieces shared by the app's own pages (Calculator, Potter): the page dropdown, the
// light/dark bulb and the back-to-top arrow.
import { useNavigate } from "@tanstack/react-router";
import { ArrowUp, Lightbulb, LightbulbOff } from "lucide-react";
import { useEffect, useState } from "react";

/** The Focused dashboard's saved settings; its `theme` is shared so every page switches together. */
const SETTINGS_KEY = "t2t_settings_v1";
const PAGES = [
  { value: "focused", label: "Focused", to: "/" },
  { value: "calculator", label: "Calculator", to: "/calculator" },
  { value: "potter", label: "Potter", to: "/potter" },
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
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-[26px] place-items-center rounded-lg bg-foreground text-[11px] font-extrabold text-background">{page === "calculator" ? "C" : "P"}</span>
      <select
        aria-label="Page"
        value={page}
        onChange={(e) => { const next = PAGES.find((p) => p.value === e.target.value); if (next && next.value !== page) void navigate({ to: next.to }); }}
        className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-1 text-[15px] font-bold"
      >
        {PAGES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
    </div>
  );
}

export function ThemeBulb({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={label} className="grid size-8 place-items-center rounded-full border border-border bg-card">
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
      className="fixed bottom-4 right-4 z-50 grid size-10 place-items-center rounded-full bg-brand text-background shadow-lg">
      <ArrowUp className="size-5" aria-hidden />
    </button>
  );
}
