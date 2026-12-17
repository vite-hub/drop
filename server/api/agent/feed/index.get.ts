import { defineValidatedHandler, getValidatedQuery } from "vite-hub/server"
import { AgentFeedQuerySchema } from "#shared/agent-feed"
import { agentFeedOwner, recordHangup, recordPoll, takeAgentFeed } from "../../../utils/agent-feed"

const RECHECK_MS = 2000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default defineValidatedHandler({
  validate: { query: AgentFeedQuerySchema },
  async handler(event) {
    const ownerId = await agentFeedOwner(event)
    const { after, wait, machine } = await getValidatedQuery(event, AgentFeedQuerySchema)
    const polledAt = await recordPoll(ownerId, machine)
    const until = Date.now() + wait * 1000
    for (;;) {
      const events = await takeAgentFeed(ownerId, after)
      if (events.length) return { events, cursor: Math.max(after, events.at(-1)!.seq) }
      if (event.req.signal.aborted) {
        await recordHangup(ownerId, machine, polledAt)
        return new Response(null, { status: 204 })
      }
      const left = until - Date.now()
      if (left <= 0) return new Response(null, { status: 204 })
      await sleep(Math.min(left, RECHECK_MS))
    }
  },
})
