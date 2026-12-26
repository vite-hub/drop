import type { H3Event } from "vite-hub/server"
import { linkedDropTarget } from "#shared/links"
import type { FolderRowStatus } from "#shared/types"
import { childReviews, type DropRow, listFolder } from "./drops"
import type { Identity } from "./identity"

export async function folderDecisions(folder: DropRow, who: Identity, event: H3Event) {
  const children = await listFolder(folder, event, { who, appPaths: false })
  const reviews = await childReviews(folder, children, who, event.url.origin, event)
  const rows: Record<string, FolderRowStatus> = {}
  for (const child of children) {
    const review = reviews.get(child.id)
    if (!review) continue
    const pinned =
      child.kind === "link" && child.href ? linkedDropTarget(child.href, event.url.origin)?.version : undefined
    if (pinned !== undefined && pinned !== review.linked?.version) continue
    const pick = review.picks?.reduce((latest, next) => (next.at > latest.at ? next : latest))
    if (!review.asking && !pick && !review.approval) continue
    rows[child.id] = {
      version: review.linked?.version ?? child.version,
      ...(review.asking ? { asking: review.asking, open: review.open } : {}),
      ...(pick ? { pick } : {}),
      ...(review.approval ? { approval: review.approval } : {}),
    }
  }
  return { rows }
}
