import { defineHandler } from "vite-hub/server"
import { LEASE, pendingMentions, publicDelivery } from "../../../utils/agent-deliveries"
import { agentStates } from "../../../utils/agent-states"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const [who, id] = await Promise.all([requireIdentity(event), routeId(event)])
  const { agents, pending } = await pendingMentions(event, who, id)
  const sessions = await agentStates(who.userId, [id])
  const current = sessions.find(({ state }) => state === "working") ?? sessions.find(({ publisher }) => publisher)
  const agent = agents.find((item) => item.id === current?.id)
  const lapses = pending.flatMap(({ claimed, claimedAt }) => (claimed ? [claimedAt! + LEASE - Date.now()] : []))
  return {
    agents,
    pending: pending.map(publicDelivery),
    ...(current
      ? {
          current: {
            name: agent?.name ?? current.name,
            state: current.state,
            endsIn: Math.min(current.endsIn, ...lapses),
          },
        }
      : {}),
  }
})
