import { defineHandler, HTTPError } from "vite-hub/server"
import { expiredLink, findDropAt, permissions, waitingForReview } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { unseenOn } from "../../../utils/seen"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const version = Number(event.url.searchParams.get("v")) || undefined
  const drop = await findDropAt(await routeId(event), version, event)
  if (!drop || waitingForReview(drop, who) || expiredLink(drop, who) || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  event.res.headers.set("Cache-Control", "private, no-store")
  const unseen = (await unseenOn([drop.id], who, true)).get(drop.id)
  return { count: unseen?.count ?? 0, messages: unseen?.messages ?? [] }
})
