import { desc, eq } from "drizzle-orm"
import { defineHandler } from "vite-hub/server"
import { db } from "vite-hub/database"
import { EXTENSION_REDIRECT } from "#shared/oauth-consent"
import type { ConnectedAgent } from "#shared/types"
import { oauthClient, oauthConsent } from "../../databases/default/index"
import { connect } from "../../utils/agent-feed"
import { requireIdentity } from "../../utils/identity"
import { EVERYPLACE, everyplaceGrant } from "../../utils/oauth-resources"

const isExtension = (redirects: string | null) => {
  const uris: unknown = redirects ? JSON.parse(redirects) : []
  return Array.isArray(uris) && uris.length > 0 && uris.every((uri) => EXTENSION_REDIRECT.test(String(uri)))
}

export default defineHandler(async (event): Promise<ConnectedAgent[]> => {
  const who = await requireIdentity(event)
  const rows = await db
    .select({
      id: oauthConsent.id,
      clientId: oauthConsent.clientId,
      name: oauthClient.name,
      redirects: oauthClient.redirectUris,
      createdAt: oauthConsent.createdAt,
    })
    .from(oauthConsent)
    .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, who.userId))
    .orderBy(desc(oauthConsent.createdAt))
  const everyplace = rows.filter((row) => row.name === EVERYPLACE)
  const agents: ConnectedAgent[] = rows
    .filter((row) => row.name !== EVERYPLACE)
    .map((row) => {
      const extension = isExtension(row.redirects)
      return {
        id: row.id,
        name: extension ? "Browser extension" : row.name || "MCP client",
        extension,
        connectedAt: row.createdAt?.getTime() ?? null,
      }
    })
  if (!everyplace.length) return agents
  const [{ scope, signIn }, listening] = await Promise.all([everyplaceGrant(who.userId), connect.listening(who.userId)])
  return [
    {
      id: EVERYPLACE.toLowerCase(),
      name: EVERYPLACE,
      extension: false,
      connectedAt: everyplace[0]!.createdAt?.getTime() ?? null,
      everyplace: { scope, listening, signIn },
    },
    ...agents,
  ]
})
