import { defineHandler } from "vite-hub/server"
import { pressAction, requireAgentDrop } from "../../../../../utils/agent-thread"
import { routeAction } from "../../../../../utils/params"

export default defineHandler(async (event) => {
  const { actionId } = await routeAction(event)
  const { drop, who } = await requireAgentDrop(event)
  return pressAction(event, drop, who, actionId)
})
