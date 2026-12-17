import { type Share, SHARE_HINTS, SHARE_ICONS, SHARE_LABELS, SHARES, shareBlock } from "#shared/share"
import type { DropSummary, Viewer } from "#shared/types"

export function shareItems(viewer: Viewer | null | undefined, drop: Pick<DropSummary, "kind" | "teamFolder" | "team">) {
  const mode = drop.team ? "team" : (viewer?.mode ?? "personal")
  const teams = Boolean(viewer?.teams)
  const shares =
    mode === "personal" && !teams ? SHARES.filter((value) => value !== "team" && value !== "team_edit") : SHARES
  return shares.map((value) => {
    const blocked = shareBlock(value, mode, viewer?.publicLinks ?? true, drop, teams)
    const hint =
      value === "public_edit" && drop.kind === "folder"
        ? "Anyone can comment. Sign in to publish new versions of docs, HTML pages, apps and files inside."
        : SHARE_HINTS[value]
    return {
      value,
      label: SHARE_LABELS[value],
      icon: SHARE_ICONS[value],
      description: blocked ?? hint,
      disabled: Boolean(blocked),
    }
  })
}

export function shareStatus(drop: Pick<DropSummary, "share" | "shareReview" | "quarantinedAt">) {
  if (drop.quarantinedAt) return "Quarantined"
  if (drop.shareReview === "pending") return "Pending review"
  if (drop.shareReview === "rejected") return "Share rejected"
  return SHARE_LABELS[drop.share]
}

export const SHARED_TITLES: Record<Share, string> = {
  private: "Link access restricted",
  team: "Shared with the team",
  team_edit: "The team can edit it",
  public: "Public link on",
  public_comment: "Public link on, anyone comments",
  public_edit: "Public link on, anyone edits",
}
