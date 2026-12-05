import { defineHandler, HTTPError, noContent } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { markSeen, readSeenBody } from "../../../utils/seen"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  if (who.actorKind !== "browser")
    throw new HTTPError({ status: 403, statusText: "Only people can mark comments seen." })
  await markSeen(drop.id, who, (await readSeenBody(event)).messages)
  return noContent()
})
