import { defineHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { findDrop, permissions } from "../../../utils/drops"
import { REVIEW_EVENTS, requireGitHubReview, sendReview } from "../../../utils/github-review"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

const Body = v.object({
  target: v.object({ repo: v.string(), number: v.pipe(v.number(), v.safeInteger(), v.minValue(1)) }),
  preview: v.optional(v.pipe(v.string(), v.maxLength(300))),
  event: v.picklist(REVIEW_EVENTS),
  message: v.optional(v.pipe(v.string(), v.maxLength(10_000)), ""),
})

export default defineHandler(async (event) => {
  requireGitHubReview(event)
  const who = await requireIdentity(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 403, statusText: "Only people review on GitHub." })
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).comment)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const body = v.safeParse(Body, await event.req.json().catch(() => null))
  if (!body.success) throw new HTTPError({ status: 400, statusText: "Choose a pull request and review verdict." })
  return sendReview(event, drop, who, body.output)
})
