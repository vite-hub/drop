import { defineHandler } from "vite-hub/server"
import { agentConversation, requireAgentOwner } from "../../../../utils/agent-thread"
import { findDrop } from "../../../../utils/drops"
import { requireAdmin } from "../../../../utils/identity"
import { routeId } from "../../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  const drop = requireAgentOwner(await findDrop(await routeId(event), event), who)
  event.res.headers.set("Cache-Control", "private, no-store")
  return agentConversation(drop, who)
})
