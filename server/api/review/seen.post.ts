import { noContent } from "h3"
import { reviewApi, reviewSession } from "../../utils/review"
import { markSeen } from "../../utils/seen"

export default reviewApi(async (event) => {
  const { site, claims, who } = await reviewSession(event)
  if (who && !claims.a) await markSeen(site, who)
  return noContent()
})
