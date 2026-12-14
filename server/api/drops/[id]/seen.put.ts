import { defineHandler, HTTPError, noContent } from "vite-hub/server"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { markSeen } from "../../../utils/seen"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  if (who.actorKind !== "browser")
    throw new HTTPError({ status: 403, statusText: "Only people can mark comments seen." })
  await markSeen(event, drop.id, who)
  return noContent()
})
