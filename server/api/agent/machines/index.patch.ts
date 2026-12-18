import { defineHandler, getValidatedQuery, HTTPError, readValidatedBody } from "vite-hub/server"
import { AgentMachineNameSchema, AgentMachinePatchSchema } from "#shared/agent-feed"
import { updateAgentMachine } from "../../../utils/agent-feed"
import { requireAdmin } from "../../../utils/identity"

export default defineHandler(async (event) => {
  const who = await requireAdmin(event)
  const { machine } = await getValidatedQuery(event, AgentMachineNameSchema)
  const changes = await readValidatedBody(event, AgentMachinePatchSchema)
  if (!(await updateAgentMachine(who.userId, machine, changes)))
    throw new HTTPError({ status: 404, statusText: "No computer of yours with that name." })
  return { ok: true }
})
