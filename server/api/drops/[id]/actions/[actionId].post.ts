import * as v from "valibot"
import { CommentSchema } from "#shared/schemas"
import { defineHandler, HTTPError, readValidatedBody } from "vite-hub/server"
import { findDrop, permissions } from "../../../../utils/drops"
import { requireAdmin } from "../../../../utils/identity"
import { routeAction } from "../../../../utils/params"
import { postComment } from "../../../../utils/post-comment"

const Press = v.object({ requestId: v.pipe(v.string(), v.uuid()), version: v.pipe(v.number(), v.integer()) })

/** A press on a page's button posts the prompt its publisher declared in the drop's chat, never words from the page. */
export default defineHandler(async (event) => {
  const [{ id, actionId }, who] = await Promise.all([routeAction(event), requireAdmin(event)])
  const drop = await findDrop(id, event)
  if (!drop || !permissions(drop, who).owner)
    throw new HTTPError({ status: 404, statusText: "No drop of yours with that id." })
  if (!permissions(drop, who).comment)
    throw new HTTPError({ status: 409, statusText: "This drop is in the Trash. Restore it first." })
  const { requestId, version } = await readValidatedBody(event, Press)
  if (version !== drop.version)
    throw new HTTPError({ status: 409, statusText: "The page changed. Review the button again." })
  const action = drop.pageActions?.find((item) => item.id === actionId)
  if (!action) throw new HTTPError({ status: 404, statusText: "This version of the drop has no button with that id." })
  const message = v.parse(CommentSchema, { kind: "page", selector: "", ox: 0, oy: 0, body: action.prompt, requestId })
  return postComment(event, drop, who, message)
})
