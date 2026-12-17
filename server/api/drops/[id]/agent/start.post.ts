import { defineHandler } from "vite-hub/server"
import { startSession } from "../../../../utils/agent-start"
import { requireAgentDrop } from "../../../../utils/agent-thread"

export default defineHandler(async (event) => {
  const { drop } = await requireAgentDrop(event)
  return startSession(event, drop)
})
