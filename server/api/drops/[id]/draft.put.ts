import { defineValidatedHandler } from "vite-hub/server"
import * as v from "valibot"
import { AgentDraftInput, writeAgentDraft } from "../../../utils/agent-drafts"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: { body: v.omit(AgentDraftInput, ["previous"]) },
  async handler(event) {
    const who = await requireIdentity(event)
    const body = await event.req.json()
    return writeAgentDraft(who, { ...body, previous: await routeId(event) }, event)
  },
})
