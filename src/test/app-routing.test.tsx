import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});

describe("Calculator page", () => {
  it("has its own page at /calculator", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/calculator").at(-1)?.routeId).toBe("/_authenticated/calculator");
  });
});

describe("Potter page", () => {
  it("has its own page at /potter", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/potter").at(-1)?.routeId).toBe("/_authenticated/potter");
  });
});

describe("Sign-in wall", () => {
  const router = () => createRouter({ routeTree, context: { queryClient: new QueryClient() } });
  it("keeps every page of the site behind the sign-in check", () => {
    for (const path of ["/", "/calculator", "/ellyd", "/potter", "/matty", "/foelydpot", "/account"]) {
      expect(router().matchRoutes(path).map((m) => m.routeId)).toContain("/_authenticated");
    }
  });
  it("leaves only the sign-in page open", () => {
    expect(router().matchRoutes("/auth").map((m) => m.routeId)).not.toContain("/_authenticated");
  });
});
