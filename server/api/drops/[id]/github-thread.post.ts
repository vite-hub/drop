import * as v from "valibot"
import { defineHandler, HTTPError } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { pullRequestFor, requireReviewer } from "../../../utils/github-review"
import { changeThread } from "../../../utils/github-thread"
import { routeId } from "../../../utils/params"

const Body = v.object({
  preview: v.optional(v.pipe(v.string(), v.maxLength(300))),
  change: v.variant("action", [
    v.object({
      action: v.literal("reply"),
      body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(10_000)),
      thread: v.optional(v.pipe(v.string(), v.maxLength(200))),
    }),
    v.object({ action: v.picklist(["resolve", "reopen"]), thread: v.pipe(v.string(), v.maxLength(200)) }),
  ]),
})

export default defineHandler(async (event) => {
  const { who } = await requireReviewer(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 403, statusText: "Only people reply on GitHub." })
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).comment)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const body = v.safeParse(Body, await event.req.json().catch(() => null))
  if (!body.success) throw new HTTPError({ status: 400, statusText: "Choose a conversation and what to do." })
  const pull = await pullRequestFor(drop, who, event, body.output.preview)
  if (!pull) throw new HTTPError({ status: 404, statusText: "This drop links no pull request." })
  return changeThread(event, who.userId, { url: pull.url, repo: pull.repo, number: pull.number }, body.output.change)
})
