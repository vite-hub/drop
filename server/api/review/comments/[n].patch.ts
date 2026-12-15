import { HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { CommentPatchSchema } from "#shared/schemas"
import { findCommentByNumber, readerOf, setResolved, wroteThread } from "../../../utils/comments"
import { recordAction } from "../../../utils/drop-actions"
import { logDrop } from "../../../utils/logs"
import { routeNumber } from "../../../utils/review-params"
import { mayResolveSite, reviewApi, reviewSession } from "../../../utils/review"

export default reviewApi(async (event) => {
  const { site, who } = await reviewSession(event)
  const thread = await findCommentByNumber(site, await routeNumber(event))
  if (!thread) throw new HTTPError({ status: 404, statusText: "No comment with that number." })
  if (!mayResolveSite(site, who, wroteThread(thread, readerOf(who))))
    throw new HTTPError({ status: 403, statusText: "Sign in to Drop to resolve other people's comments." })
  const parsed = v.safeParse(CommentPatchSchema, await event.req.json().catch(() => null))
  if (!parsed.success) throw new HTTPError({ status: 400, statusText: parsed.issues[0].message })
  await setResolved(thread, parsed.output.resolved, who)
  if (!parsed.output.resolved && who) await recordAction(site, who, "reopen")
  logDrop(event, site, { change: parsed.output.resolved ? "resolve" : "reopen" })
  return { ok: true }
})
