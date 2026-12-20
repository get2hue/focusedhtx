import { expect, it } from "vitest";
import { yahooLogoFromPage } from "@/lib/yahoo-logo";

const page = (rows: unknown[]) => `<script data-sveltekit-fetched>${JSON.stringify({ body: JSON.stringify({ quoteResponse: { result: rows } }) })}</script>`;
it("uses the requested ticker's Yahoo logo, never a neighboring ticker", () => {
  expect(yahooLogoFromPage(page([{ symbol: "SPY", logoUrl: "https://s.yimg.com/spy.png" }, { symbol: "FSLY", companyLogoUrl: "https://s.yimg.com/fsly.png" }]), "FSLY")).toBe("https://s.yimg.com/fsly.png");
  expect(yahooLogoFromPage(page([{ symbol: "SPY", logoUrl: "https://s.yimg.com/spy.png" }]), "FSLY")).toBeNull();
});
it("rejects non-Yahoo and unsafe logo addresses and handles missing logos", () => {
  for (const logoUrl of ["https://example.com/logo.png", "http://s.yimg.com/logo.png", "https://s.yimg.com.evil.com/logo.png", "javascript:alert(1)"]) {
    expect(yahooLogoFromPage(page([{ symbol: "FSLY", logoUrl }]), "FSLY")).toBeNull();
  }
  expect(yahooLogoFromPage("<script data-sveltekit-fetched>broken</script>", "FSLY")).toBeNull();
  expect(yahooLogoFromPage(page([{ symbol: "FSLY" }]), "FSLY")).toBeNull();
});