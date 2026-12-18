import { defineHandler } from "vite-hub/server"
import { listAgentMachines } from "../../../utils/agent-feed"
import { requireAdmin } from "../../../utils/identity"

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  event.res.headers.set("Cache-Control", "private, no-store")
  return listAgentMachines(who.userId)
})
