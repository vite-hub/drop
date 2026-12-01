import { HTTPError } from "h3"
import * as v from "valibot"
import { requireRateLimit } from "vite-hub/rate-limit"
import { approvable } from "../../utils/approvals"
import { setApproval } from "../../utils/drops"
import { reviewApi, reviewSession } from "../../utils/review"

const ApprovalSchema = v.object({ approved: v.boolean() })

export default reviewApi(async (event) => {
  const { site, claims, who } = await reviewSession(event).catch(async (error) => {
    await event.req.body?.cancel().catch(() => {})
    throw error
  })
  if (claims.a) throw new HTTPError({ status: 403, statusText: "Only people can approve a drop, not agents." })
  if (!who) throw new HTTPError({ status: 403, statusText: "Sign in to Drop to approve." })
  await requireRateLimit(event, "review-approval", { key: who.userId, limit: 30, window: "1m" })
  const body = v.safeParse(ApprovalSchema, await event.req.json().catch(() => null))
  if (!body.success) throw new HTTPError({ status: 400, statusText: "Say whether the drop is approved." })
  approvable(site, who)
  return { approval: await setApproval(site, who, body.output.approved) }
})
