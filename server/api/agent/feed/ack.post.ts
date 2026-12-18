import { defineHandler, readValidatedBody } from "vite-hub/server"
import { AgentFeedAckSchema } from "#shared/agent-feed"
import { ackAgentFeed, agentFeedOwner } from "../../../utils/agent-feed"

export default defineHandler(async (event) => {
  const { ownerId } = await agentFeedOwner(event)
  return ackAgentFeed(ownerId, await readValidatedBody(event, AgentFeedAckSchema))
})
