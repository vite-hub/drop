import { defineHandler, HTTPError, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { pendingMentions, takeDelivery } from "../../../utils/agent-deliveries"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

const Assign = v.object({ id: v.string(), agentId: v.string(), to: v.string() })
export default defineHandler(async (event) => {
  const { agents, pending } = await pendingMentions(event, await requireIdentity(event), await routeId(event))
  const { id, agentId, to } = await readValidatedBody(event, Assign)
  if (agentId === to || !agents.some((agent) => agent.id === to))
    throw new HTTPError({ status: 400, message: "Choose another session on this drop." })
  return takeDelivery(
    pending.find((item) => item.id === id && item.agentId === agentId),
    to,
  )
})
