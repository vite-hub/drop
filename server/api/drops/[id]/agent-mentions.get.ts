import { defineHandler } from "vite-hub/server"
import { pendingMentions, publicDelivery } from "../../../utils/agent-deliveries"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const { agents, pending } = await pendingMentions(event, await requireIdentity(event), await routeId(event))
  return { agents, pending: pending.map(publicDelivery) }
})
