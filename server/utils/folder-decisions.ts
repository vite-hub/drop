import type { DropApproval, DropLabel, DropPick } from "#shared/types"
import type { H3Event } from "vite-hub/server"
import { childReviews, type DropRow, findDrops, listFolder, toSummary } from "./drops"
import type { Identity } from "./identity"

interface FolderDecision {
  drop: { id: string; title: string; link: string; slug: string; version: number; label?: DropLabel; linked?: true }
  picks: DropPick[]
  approval?: DropApproval
  at: number
}

export async function folderDecisions(folder: DropRow, who: Identity, event: H3Event) {
  const children = await listFolder(folder, event, { who })
  const reviews = await childReviews(folder, children, who, event.url.origin, event)
  const targets = await findDrops(
    [...reviews.values()].flatMap((review) => (review.linked ? [review.linked.id] : [])),
    event,
  )
  const seen = new Set(children.filter((child) => !reviews.get(child.id)?.linked).map((child) => child.id))
  const decided: FolderDecision[] = []
  let waiting = 0
  for (const child of children) {
    const review = reviews.get(child.id)
    if (!review) continue
    if (review.linked) {
      if (seen.has(review.linked.id)) continue
      seen.add(review.linked.id)
    }
    if (review.unanswered) waiting++
    const picks = review.picks ?? []
    if (!picks.length && !review.approval) continue
    const target = review.linked && targets.get(review.linked.id)
    const shown = target ? toSummary(target) : child
    decided.push({
      drop: {
        id: shown.id,
        title: shown.title,
        link: shown.link,
        slug: shown.slug,
        version: shown.version,
        ...(child.label ? { label: child.label } : {}),
        ...(target ? { linked: true as const } : {}),
      },
      picks,
      ...(review.approval ? { approval: review.approval } : {}),
      at: Math.max(review.approval?.at ?? 0, ...picks.map((pick) => pick.at)),
    })
  }
  return { decided: decided.sort((a, b) => b.at - a.at), waiting }
}
