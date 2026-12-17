import { defineHandler } from "vite-hub/server"
import { requireAgentDrop, sendToAgent } from "../../../../../utils/agent-thread"

export default defineHandler(async (event) => {
  const { drop, who } = await requireAgentDrop(event)
  return sendToAgent(event, drop, who)
})
