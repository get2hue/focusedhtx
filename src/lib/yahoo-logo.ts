/** Read only the requested ticker's logo from Yahoo's embedded quote response. */
export function yahooLogoFromPage(html: string, symbol: string): string | null {
  for (const match of html.matchAll(/<script\b[^>]*data-sveltekit-fetched[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const envelope = JSON.parse(match[1] ?? "{}");
      const payload = JSON.parse(envelope.body ?? "{}");
      const rows = payload?.quoteResponse?.result;
      if (!Array.isArray(rows)) continue;
      const row = rows.find((item: { symbol?: string }) => item?.symbol === symbol);
      const raw: unknown = row?.companyLogoUrl ?? row?.logoUrl;
      if (typeof raw !== "string") continue;
      const url = new URL(raw);
      if (url.protocol === "https:" && url.hostname === "s.yimg.com" && !url.username && !url.password) return url.href;
    } catch { /* An unrelated or malformed embedded response is not a logo. */ }
  }
  return null;
}