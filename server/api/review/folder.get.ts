import { reviewApi, reviewSession, sealDoc } from "../../utils/review"
import { findableBy } from "../../utils/related"
import { expiryPolicy } from "../../utils/expiry"
import { folderReviewOf } from "../../utils/drops"

export default reviewApi(async (event) => {
  const { site, claims, who } = await reviewSession(event)
  const found =
    site.role === "notes" || !who
      ? null
      : await folderReviewOf(site, who, expiryPolicy(event).days, async (nodes) => {
          const findable = new Set(await findableBy(who, nodes, event))
          return nodes.filter((node) => node.id === site.id || findable.has(node))
        })
  const review = found?.review
  if (!review) return { folder: null }
  const open = (id: string) => sealDoc(event, { id }, claims.e)
  return {
    folder: { title: review.folder.title, open: await open(review.folder.id) },
    at: review.at,
    items: await Promise.all(
      review.items.map(async (item) => ({
        title: item.title,
        kind: item.kind,
        pr: item.pr,
        approved: item.approved,
        open: await open(item.id),
      })),
    ),
    approval: found.approval,
    canApprove: !claims.a,
  }
})
