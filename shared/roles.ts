export type Role = "admin" | "member"

export const ROLES: Role[] = ["admin", "member"]

export const ROLE_LABELS: Record<Role, string> = { admin: "Admin", member: "Member" }

export const ROLE_SUMMARY: Record<Role, string> = {
  admin: "Everything, plus members, settings, and the team's folders.",
  member: "Create, share, and comment on drops, and add to the team's folders.",
}

export const appRole = (role: unknown): Role => (role === "admin" ? "admin" : "member")
