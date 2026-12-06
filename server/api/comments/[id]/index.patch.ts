import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { CommentPatchSchema } from "#shared/schemas"
import { findThread, readerOf, resolverOf, setResolved, wroteThread } from "../../../utils/comments"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: { body: CommentPatchSchema },
  async handler(event) {
    const thread = await findThread(await routeId(event))
    const drop = thread ? await findDrop(thread.meta.dropId) : null
    const who = await identify(event)
    if (!thread || !drop || !(permissions(drop, who).manage || wroteThread(thread, readerOf(who))))
      throw new HTTPError({ status: 404, statusText: "No comment with that id." })
    const { resolved } = await event.req.json()
    const updated = await setResolved(thread, resolved, who)
    logDrop(event, drop, { change: resolved ? "resolve" : "reopen" })
    return { ok: true, resolvedAt: updated?.resolvedAt ?? null, resolvedBy: updated ? resolverOf(updated) : null }
  },
})
