import { reviewApi, reviewSession } from "../../utils/review"
import { markSeen, readSeenBody, unseenOn } from "../../utils/seen"

export default reviewApi(async (event) => {
  const { site, claims, who } = await reviewSession(event)
  if (!who || claims.a) return { unseen: null }
  await markSeen(site.id, who, (await readSeenBody(event)).messages)
  return { unseen: (await unseenOn([site.id], who, true)).get(site.id) ?? null }
})
