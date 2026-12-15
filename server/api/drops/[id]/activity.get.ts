import { defineHandler, HTTPError } from "vite-hub/server"
import { recentActions } from "../../../utils/drop-actions"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  event.res.headers.set("Cache-Control", "private, no-store")
  const who = await identify(event)
  if (!who) return []
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view) throw new HTTPError({ status: 404, statusText: "No drop with that id." })
  return recentActions(drop.id, who.userId)
})
