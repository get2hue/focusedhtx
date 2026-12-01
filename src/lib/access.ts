// Who may use the site. A role row is the only thing that grants access: "admin" is the owner,
// "member" is someone the owner approved, and no role at all means still waiting.
export type AppRole = "admin" | "member";
export type Access = { approved: boolean; isAdmin: boolean };
export type PersonStatus = "owner" | "approved" | "waiting";
export type Person = { id: string; email: string; joined: string; status: PersonStatus };

export function accessFor(roles: readonly AppRole[]): Access {
  return { approved: roles.length > 0, isAdmin: roles.includes("admin") };
}

const ORDER: Record<PersonStatus, number> = { waiting: 0, owner: 1, approved: 2 };

/** Everyone who registered, people waiting for approval first, then by the date they registered. */
export function listPeople(
  profiles: readonly { id: string; email: string; created_at: string }[],
  roles: readonly { user_id: string; role: AppRole }[],
): Person[] {
  return profiles
    .map((p): Person => {
      const access = accessFor(roles.filter((r) => r.user_id === p.id).map((r) => r.role));
      return { id: p.id, email: p.email, joined: p.created_at, status: access.isAdmin ? "owner" : access.approved ? "approved" : "waiting" };
    })
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.joined.localeCompare(b.joined));
}
