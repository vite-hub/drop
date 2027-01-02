import type { DropKind } from "./types"

export type Share = "private" | "team" | "team_edit" | "public" | "public_comment" | "public_edit"
export type DropMode = "personal" | "team"

export const TEAM_DROP = "drop"

export const SHARES: Share[] = ["private", "team", "team_edit", "public", "public_comment", "public_edit"]
export const PUBLIC_SHARES = ["public", "public_comment", "public_edit"] as const satisfies Share[]

export const SHARE_LABELS: Record<Share, string> = {
  private: "Restricted",
  team: "Team",
  team_edit: "Team can edit",
  public: "Public link",
  public_comment: "Public comments",
  public_edit: "Public editing",
}
export const LINK_LABELS: Partial<Record<Share, string>> = {
  private: "Restricted",
  public: "View",
  public_comment: "Comment",
  public_edit: "Edit",
}
export const SHARE_HINTS: Record<Share, string> = {
  private: "Copying the link doesn’t give anyone access.",
  team: "Team members can view and comment.",
  team_edit: "Team members can comment and edit Markdown.",
  public: "Anyone with the link can view. Sign in to comment.",
  public_comment: "Anyone with the link can comment without signing in.",
  public_edit: "Anyone with the link can comment. Signed-in users and their agents can publish versions.",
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

export const liveShare = (share: Share, mode: DropMode): Share =>
  mode === "personal" && (share === "team" || share === "team_edit") ? "private" : share

export const defaultShare = (mode: DropMode, publicLinks: boolean, nested = false): Share =>
  nested || !publicLinks ? (mode === "team" ? "team" : "private") : "public"

export function shareBlock(
  share: Share,
  mode: DropMode,
  publicLinks: boolean,
  drop: { kind: DropKind; teamFolder?: boolean },
  teams = false,
): string | null {
  if (share === "private") return drop.teamFolder ? "Team folders are always shared with the team." : null
  if (isPublic(share)) {
    if (!publicLinks) return "Public links are off on this Drop."
    if (share === "public_edit" && !LINK_EDITABLE.has(drop.kind))
      return "Boards, site reviews, and links can only be shared publicly for viewing or commenting."
    return null
  }
  if (mode !== "team")
    return teams ? "Move this drop to a team folder to share with a team." : "Teams aren't enabled on this Drop."
  if (share === "team_edit" && drop.kind !== "markdown" && drop.kind !== "folder")
    return "Only Markdown docs and folders support collaborative editing."
  return null
}
