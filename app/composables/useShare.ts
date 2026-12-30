import { type Share, SHARE_HINTS, SHARE_ICONS, SHARE_LABELS, SHARES, shareBlock } from "#shared/share"
import type { DropSummary, Viewer } from "#shared/types"

export function shareHint(value: Share, kind: DropSummary["kind"]) {
  if (value === "team_edit" && kind !== "markdown" && kind !== "folder") return SHARE_HINTS.team
  if (value === "public_edit" && kind === "folder")
    return "Anyone with the link can comment. Signed-in users and their agents can publish new versions of docs, HTML pages, apps, files, and images inside."
  return SHARE_HINTS[value]
}

export function shareItems(viewer: Viewer | null | undefined, drop: Pick<DropSummary, "kind" | "teamFolder" | "team">) {
  const mode = drop.team ? "team" : (viewer?.mode ?? "personal")
  const teams = Boolean(viewer?.teams)
  const shares =
    mode === "personal" && !teams ? SHARES.filter((value) => value !== "team" && value !== "team_edit") : SHARES
  return shares.map((value) => {
    const blocked = shareBlock(value, mode, viewer?.publicLinks ?? true, drop, teams)
    return {
      value,
      label: SHARE_LABELS[value],
      icon: SHARE_ICONS[value],
      description: blocked ?? shareHint(value, drop.kind),
      disabled: Boolean(blocked),
    }
  })
}

export function shareStatus(drop: Pick<DropSummary, "share" | "shareReview" | "quarantinedAt">) {
  if (drop.quarantinedAt) return "Quarantined"
  if (drop.shareReview === "pending") return "Pending review"
  if (drop.shareReview === "rejected") return "Public link rejected"
  return SHARE_LABELS[drop.share]
}
