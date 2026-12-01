import { describe, expect, it } from "vitest";
import { accessFor, listPeople } from "@/lib/access";

describe("Who gets in", () => {
  it("keeps a registered person out until the owner approves them", () => {
    expect(accessFor([])).toEqual({ approved: false, isAdmin: false });
  });
  it("lets an approved person in without the owner's controls", () => {
    expect(accessFor(["member"])).toEqual({ approved: true, isAdmin: false });
  });
  it("gives the owner access and the people list", () => {
    expect(accessFor(["admin"])).toEqual({ approved: true, isAdmin: true });
  });
});

describe("People list", () => {
  it("shows each person's status, with those waiting for approval first", () => {
    const people = listPeople(
      [
        { id: "a", email: "owner@x.com", created_at: "2026-12-01T10:00:00Z" },
        { id: "b", email: "friend@x.com", created_at: "2026-12-02T10:00:00Z" },
        { id: "c", email: "new@x.com", created_at: "2026-12-03T10:00:00Z" },
      ],
      [{ user_id: "a", role: "admin" }, { user_id: "b", role: "member" }],
    );
    expect(people.map((p) => [p.email, p.status])).toEqual([
      ["new@x.com", "waiting"],
      ["owner@x.com", "owner"],
      ["friend@x.com", "approved"],
    ]);
  });
});
