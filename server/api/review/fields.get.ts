import { commentFieldsFor } from "../../utils/comment-fields"
import { reviewApi, reviewSession } from "../../utils/review"

export default reviewApi(async (event) => {
  const { site, claims } = await reviewSession(event)
  return { schema: await commentFieldsFor(site, event, claims.o) }
})
