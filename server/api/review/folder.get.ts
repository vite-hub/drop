import { reviewApi, reviewSession, sealFolderDoc } from "../../utils/review"
import { expiryPolicy } from "../../utils/expiry"
import { folderReviewOf } from "../../utils/drops"

export default reviewApi(async (event) => {
  const { site, claims, who } = await reviewSession(event)
  if (site.role === "notes" || !who) return { folder: null }
  const found = await folderReviewOf(site, who, expiryPolicy(event).days)
  const review = found?.review
  if (!review) return { folder: null }
  const open = (id: string) => sealFolderDoc(event, id, who, claims.e)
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
