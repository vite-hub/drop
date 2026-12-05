import { defineValidatedHandler } from "h3"
import * as v from "valibot"
import { AgentDraftInput, writeAgentDraft } from "../../../utils/agent-drafts"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: { body: v.omit(AgentDraftInput, ["previous"]) },
  async handler(event) {
    const who = await requireIdentity(event)
    const { base, markdown } = await event.req.json()
    const { id, rev, started } = await writeAgentDraft(who, { id: await routeId(event), base, markdown }, event)
    return { id, rev, base, started }
  },
})
