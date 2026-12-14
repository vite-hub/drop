import { reviewApi, reviewSession } from "../../utils/review"
import { markSeen, unseenOn } from "../../utils/seen"

export default reviewApi(async (event) => {
  const { site, claims, who } = await reviewSession(event)
  if (!who || claims.a) return { unseen: null }
  await markSeen(event, site.id, who)
  return { unseen: (await unseenOn([site.id], who, true)).get(site.id) ?? null }
})
