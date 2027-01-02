import { defineHandler, HTTPError, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { pendingMentions, takeDelivery } from "../../../utils/agent-deliveries"
import { notifyInbox } from "../../../utils/inbox-notices"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

const Assign = v.object({ id: v.string(), agentId: v.string(), to: v.string() })
export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const { agents, pending } = await pendingMentions(event, who, await routeId(event))
  const { id, agentId, to } = await readValidatedBody(event, Assign)
  if (agentId === to || !agents.some((agent) => agent.id === to))
    throw new HTTPError({ status: 400, message: "Choose another session on this drop." })
  const moved = await takeDelivery(
    pending.find((item) => item.id === id && item.agentId === agentId),
    to,
  )
  await notifyInbox([who.userId], event)
  return moved
})
