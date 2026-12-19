import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import { defineHandler } from "vite-hub/server"
import { db } from "vite-hub/database"
import { EXTENSION_REDIRECT, grantKind } from "#shared/oauth-consent"
import type { ConnectedAgent } from "#shared/types"
import { oauthClient, oauthConsent, oauthRefreshToken } from "../../databases/default/index"
import { connect } from "../../utils/agent-feed"
import { requireIdentity } from "../../utils/identity"
import { EVERYPLACE } from "../../utils/oauth-resources"

const isExtension = (redirects: string | null) => {
  const uris: unknown = redirects ? JSON.parse(redirects) : []
  return Array.isArray(uris) && uris.length > 0 && uris.every((uri) => EXTENSION_REDIRECT.test(String(uri)))
}

async function everyplaceScope(userId: string, clients: string[]) {
  const tokens = await db
    .select({ resources: oauthRefreshToken.resources })
    .from(oauthRefreshToken)
    .where(
      and(
        eq(oauthRefreshToken.userId, userId),
        inArray(oauthRefreshToken.clientId, clients),
        isNull(oauthRefreshToken.revoked),
      ),
    )
  return grantKind(tokens.flatMap((token) => (token.resources ? JSON.parse(token.resources) : [])))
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
  const clients = everyplace.map((row) => row.clientId)
  const [scope, listening] = await Promise.all([everyplaceScope(who.userId, clients), connect.listening(who.userId)])
  return [
    {
      id: EVERYPLACE.toLowerCase(),
      name: EVERYPLACE,
      extension: false,
      connectedAt: everyplace[0]!.createdAt?.getTime() ?? null,
      everyplace: { scope, listening },
    },
    ...agents,
  ]
})
