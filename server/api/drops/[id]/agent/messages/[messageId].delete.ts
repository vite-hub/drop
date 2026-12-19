import { defineHandler, noContent } from "vite-hub/server"
import { cancelMessage, requireAgentView } from "../../../../../utils/agent-thread"
import { findDrop } from "../../../../../utils/drops"
import { requireAdmin } from "../../../../../utils/identity"
import { routeMessage } from "../../../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  const { id, messageId } = await routeMessage(event)
  await cancelMessage(requireAgentView(await findDrop(id, event), who), messageId)
  return noContent()
})
