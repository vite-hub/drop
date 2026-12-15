import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { agentMetadata } from "#shared/agent"
import { CommentPatchSchema } from "#shared/schemas"
import { findThread, readerOf, resolverOf, sessionThreadOf, setResolved, wroteThread } from "../../../utils/comments"
import { recordAction } from "../../../utils/drop-actions"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
import { routeId } from "../../../utils/params"
import { mayResolveSite } from "../../../utils/review"

export default defineValidatedHandler({
  validate: { body: CommentPatchSchema },
  async handler(event) {
    const thread = await findThread(await routeId(event))
    const drop = thread ? await findDrop(thread.subject.id) : null
    const who = await identify(event)
    const mayResolve = drop && (drop.kind === "site" ? mayResolveSite(drop, who, false) : permissions(drop, who).manage)
    if (!thread || !drop || !(mayResolve || wroteThread(thread, readerOf(who))))
      throw new HTTPError({ status: 404, statusText: "No comment with that id." })
    const { resolved, agent } = await event.req.json()
    const declared = agentMetadata(agent)
    const updated = await setResolved(thread, resolved, who, declared)
    if (!resolved && who) await recordAction(drop, who, "reopen", declared)
    logDrop(event, drop, { change: resolved ? "resolve" : "reopen" })
    return {
      ok: true,
      resolvedAt: updated?.resolvedAt ?? null,
      resolvedBy: updated ? resolverOf(updated, sessionThreadOf(declared)) : null,
    }
  },
})
