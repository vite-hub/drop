import { defineHandler, HTTPError } from "vite-hub/server"
import { refuseSend } from "../../../utils/comment-images"
import { findDropAt, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { postComment } from "../../../utils/post-comment"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const version = Number(event.url.searchParams.get("v")) || undefined
  const [drop, who] = await Promise.all([findDropAt(id, version, event), identify(event)])
  if (!drop || !permissions(drop, who).comment)
    return refuseSend(event, who, new HTTPError({ status: 404, statusText: "You can't comment on this drop." }))
  return postComment(event, drop, who)
})
