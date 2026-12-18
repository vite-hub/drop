import { defineHandler, readValidatedBody } from "vite-hub/server"
import { AgentFeedByeSchema } from "#shared/agent-feed"
import { agentFeedOwner, recordBye } from "../../../utils/agent-feed"

export default defineHandler(async (event) => {
  const { ownerId } = await agentFeedOwner(event)
  return recordBye(ownerId, await readValidatedBody(event, AgentFeedByeSchema))
})
