import { defineHandler, HTTPError } from "vite-hub/server"
import { requireAgentOwner, sendToAgent } from "../../../../../utils/agent-thread"
import { findDrop, permissions } from "../../../../../utils/drops"
import { requireAdmin } from "../../../../../utils/identity"
import { routeId } from "../../../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  const drop = requireAgentOwner(await findDrop(await routeId(event), event), who)
  if (!permissions(drop, who).comment)
    throw new HTTPError({ status: 409, statusText: "This drop is in the Trash. Restore it first." })
  return sendToAgent(event, drop, who)
})
