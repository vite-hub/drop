import { defineHandler, HTTPError } from "vite-hub/server"
import { findThread, readerOf, removeThread, wroteThread } from "../../../utils/comments"
import { recordAction } from "../../../utils/drop-actions"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const thread = await findThread(await routeId(event))
  const drop = thread ? await findDrop(thread.meta.dropId) : null
  const who = await identify(event)
  if (!thread || !drop || !(permissions(drop, who).manage || wroteThread(thread, readerOf(who))))
    throw new HTTPError({ status: 404, statusText: "No comment with that id." })
  await removeThread(thread, who)
  if (who) await recordAction(drop, who, "delete-thread")
  logDrop(event, drop, { change: "comment-delete" })
  return { ok: true }
})
