import { and, eq } from "drizzle-orm"
import * as v from "valibot"
import { defineHandler, HTTPError } from "vite-hub/server"
import { db } from "vite-hub/database"
import { grantKind } from "#shared/oauth-consent"
import { oauthConsent, oauthRefreshToken } from "../../databases/default/index"
import { connect } from "../../utils/agent-feed"
import { requireIdentity } from "../../utils/identity"
import { logAudit } from "../../utils/logs"
import { revokeAgentClient } from "../../utils/oauth-resources"
import { routeId } from "../../utils/params"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const [consent] = await db
    .select()
    .from(oauthConsent)
    .where(and(eq(oauthConsent.id, await routeId(event)), eq(oauthConsent.userId, who.userId)))
    .limit(1)
  if (!consent) throw new HTTPError({ status: 404, statusText: "No connected agent with that id." })
  const tokens = await db
    .select({ resources: oauthRefreshToken.resources })
    .from(oauthRefreshToken)
    .where(and(eq(oauthRefreshToken.clientId, consent.clientId), eq(oauthRefreshToken.userId, who.userId)))
  const readsFeed = tokens.some(({ resources }) =>
    (resources ? v.parse(v.array(v.string()), JSON.parse(resources)) : []).some(
      (resource) => grantKind(resource) === "feed",
    ),
  )
  await revokeAgentClient(who.userId, consent.clientId)
  if (readsFeed) await connect.close(who.userId)
  logAudit(event, who, "agent.disconnect", { type: "oauth-client", id: consent.clientId })
  return { ok: true }
})
