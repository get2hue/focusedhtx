// A signed-in browser keeps its last copy of the Focused dashboard so the next visit shows it at once,
// while the fresh copy downloads. Cleared on sign-out; only shown after the sign-in gate passes.
const KEY = "t2t_dashboard_html_v1";

export function readCachedDashboard(): string | null {
  try {
    const html = window.localStorage.getItem(KEY);
    return html && html.length > 1000 ? html : null;
  } catch {
    return null;
  }
}

export function writeCachedDashboard(html: string): void {
  try {
    if (window.localStorage.getItem(KEY) !== html) window.localStorage.setItem(KEY, html);
  } catch { /* storage full or blocked: the page still loads from the network */ }
}

export function clearCachedDashboard(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch { /* nothing to clear */ }
}