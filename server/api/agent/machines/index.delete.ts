import { defineValidatedHandler, getValidatedQuery, HTTPError } from "vite-hub/server"
import { AgentMachineNameSchema } from "#shared/agent-feed"
import { removeAgentMachine } from "../../../utils/agent-feed"
import { requireAdmin } from "../../../utils/identity"
import { logAudit } from "../../../utils/logs"
import { revokeAgentClient } from "../../../utils/oauth-resources"

export default defineValidatedHandler({
  validate: { query: AgentMachineNameSchema },
  async handler(event) {
    const who = await requireAdmin(event)
    const { machine } = await getValidatedQuery(event, AgentMachineNameSchema)
    const removed = await removeAgentMachine(who.userId, machine)
    if (!removed) throw new HTTPError({ status: 404, statusText: "No computer of yours with that name." })
    if (removed.clientId) await revokeAgentClient(who.userId, removed.clientId)
    logAudit(event, who, "agent.computer.disconnect", { type: "agent-machine", id: machine })
    return { ok: true }
  },
})
