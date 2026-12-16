import type { DropKind } from "./types"

export type Share = "private" | "team" | "team_edit" | "public" | "public_comment" | "public_edit"
export type DropMode = "personal" | "team"

// A team Drop is one team itself: its comment fields and webhooks belong to this id, and its admins run them.
export const TEAM_DROP = "drop"

export const SHARES: Share[] = ["private", "team", "team_edit", "public", "public_comment", "public_edit"]
export const PUBLIC_SHARES = ["public", "public_comment", "public_edit"] as const satisfies Share[]

export const SHARE_LABELS: Record<Share, string> = {
  private: "Restricted",
  team: "Team",
  team_edit: "Team can edit",
  public: "Public link",
  public_comment: "Public, anyone comments",
  public_edit: "Public, anyone edits",
}
export const SHARE_HINTS: Record<Share, string> = {
  private: "The link alone gives no access.",
  team: "The team finds it, opens it, and comments.",
  team_edit: "The team also edits it with you.",
  public: "Anyone with the link opens it. Sign in to comment.",
  public_comment: "Anyone with the link opens it and comments, no sign-in.",
  public_edit: "Anyone with the link comments. Signed in, they and their agents publish new versions.",
}
export const SHARE_ICONS: Record<Share, string> = {
  private: "i-mingcute-lock-line",
  team: "i-mingcute-group-2-line",
  team_edit: "i-mingcute-group-3-line",
  public: "i-mingcute-world-2-line",
  public_comment: "i-mingcute-world-2-line",
  public_edit: "i-mingcute-world-2-line",
}

export const SHARE_RANK: Record<Share, number> = {
  private: 0,
  team: 1,
  team_edit: 2,
  public: 3,
  public_comment: 4,
  public_edit: 5,
}

export const isPublic = (share: Share) => PUBLIC_SHARES.some((open) => open === share)

export const LINK_EDITABLE = new Set<DropKind>(["markdown", "html", "app", "file", "image", "folder"])

export function shareLevel(share: Share, signedIn: boolean): -1 | 0 | 1 | 2 {
  if (share === "public_edit") return signedIn ? 2 : 1
  if (share === "public_comment") return 1
  if (share === "public") return signedIn ? 1 : 0
  if (!signedIn || share === "private") return -1
  return share === "team_edit" ? 2 : 1
}

export function liveShare(share: Share, publicUntil: number | null, mode: DropMode, now = Date.now()): Share {
  if (isPublic(share) && publicUntil !== null && publicUntil <= now) return mode === "team" ? "team" : "private"
  if (mode === "personal" && (share === "team" || share === "team_edit")) return "private"
  return share
}

export const defaultShare = (mode: DropMode, publicLinkDays: number | null, nested = false): Share =>
  nested || publicLinkDays === 0 ? (mode === "team" ? "team" : "private") : "public"

export function shareBlock(
  share: Share,
  mode: DropMode,
  publicLinkDays: number | null,
  drop: { kind: DropKind; teamFolder?: boolean },
  teams = false,
): string | null {
  if (share === "private") return drop.teamFolder ? "A team folder always reaches the team." : null
  if (isPublic(share)) {
    if (publicLinkDays === 0) return "Public links are off on this Drop."
    if (share === "public_edit" && !LINK_EDITABLE.has(drop.kind))
      return "Boards, site reviews, and links can only be shared publicly for viewing or commenting."
    return null
  }
  if (mode !== "team")
    return teams ? "Only drops in a team's folders share with a team." : "This Drop is personal, so it has no team."
  if (share === "team_edit" && drop.kind !== "markdown" && drop.kind !== "folder")
    return "Only Markdown docs and folders can be edited together."
  return null
}

export const publicUntilFrom = (publicLinkDays: number | null, lifetime: string, now = Date.now()) =>
  publicLinkDays && lifetime !== "keep" ? now + publicLinkDays * 86_400_000 : null
