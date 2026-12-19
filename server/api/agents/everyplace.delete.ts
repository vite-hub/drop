import { and, eq } from "drizzle-orm"
import { defineHandler } from "vite-hub/server"
import { db } from "vite-hub/database"
import { oauthClient, oauthConsent } from "../../databases/default/index"
import { connect } from "../../utils/agent-feed"
import { requireIdentity } from "../../utils/identity"
import { logAudit } from "../../utils/logs"
import { EVERYPLACE, revokeAgentClient } from "../../utils/oauth-resources"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const grants = await db
    .select({ clientId: oauthConsent.clientId })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.userId, who.userId), eq(oauthClient.name, EVERYPLACE)))
  for (const { clientId } of grants) {
    await revokeAgentClient(who.userId, clientId)
    logAudit(event, who, "agent.disconnect", { type: "oauth-client", id: clientId })
  }
  await connect.close(who.userId)
  return { ok: true }
})
