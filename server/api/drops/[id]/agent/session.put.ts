import { defineHandler, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { AgentSessionId } from "#shared/agent-thread"
import { pickAgentSession } from "../../../../utils/agent-sessions"
import { requireAgentOwner } from "../../../../utils/agent-thread"
import { findDrop } from "../../../../utils/drops"
import { requireIdentity } from "../../../../utils/identity"
import { routeId } from "../../../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = requireAgentOwner(await findDrop(await routeId(event), event), who)
  const { session } = await readValidatedBody(event, v.object({ session: AgentSessionId }))
  return pickAgentSession(drop, who, session)
})
