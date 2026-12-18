import { defineValidatedHandler, getValidatedQuery } from "vite-hub/server"
import { AgentFeedQuerySchema } from "#shared/agent-feed"
import { agentFeedOwner, machineSwitches, recordPoll, takeAgentFeed } from "../../../utils/agent-feed"

const RECHECK_MS = 2000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default defineValidatedHandler({
  validate: { query: AgentFeedQuerySchema },
  async handler(event) {
    const { ownerId, clientId } = await agentFeedOwner(event)
    const { after, wait, id, starts, ...query } = await getValidatedQuery(event, AgentFeedQuerySchema)
    const machine = await recordPoll(ownerId, query.machine, {
      id,
      clientId,
      starts: starts === undefined ? undefined : starts === "1",
    })
    const until = Date.now() + wait * 1000
    for (;;) {
      const switches = await machineSwitches(ownerId, machine)
      if (switches?.goneOffline) return new Response(null, { status: 204 })
      const events = switches?.enabled ? await takeAgentFeed(ownerId, after, switches.mayStart) : []
      if (events.length) return { events, cursor: Math.max(after, events.at(-1)!.seq) }
      const left = until - Date.now()
      if (left <= 0) return new Response(null, { status: 204 })
      await sleep(Math.min(left, RECHECK_MS))
    }
  },
})
