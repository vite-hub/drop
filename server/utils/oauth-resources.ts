import { and, eq, gt, isNotNull, isNull, like, or } from "drizzle-orm"
import type { H3Event } from "vite-hub/server"
import type { McpOAuthOptions } from "vite-hub/auth/mcp"
import { db } from "vite-hub/database"
import { NOTES_PATH } from "#shared/oauth-consent"
import { REVIEW_TOKEN_HOURS } from "#shared/review"
import { agentListeners } from "../databases/default/agent-mentions"
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "../databases/default/index"

export const NOTES_TOKEN_SECONDS = 300

export const notesResource = (origin: string) => `${origin}${NOTES_PATH}`

export const reviewResource = (origin: string) => `${origin}/api/review`

export const reviewPageResource = (origin: string) => `${origin}/api/review/page`

export async function liveNotesGrant(
  event: H3Event,
  userId: string,
  match: { clientId: string } | { grant: string },
  now = Date.now(),
) {
  const [row] = await db
    .select({ grant: oauthRefreshToken.authorizationCodeId })
    .from(oauthRefreshToken)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthRefreshToken.clientId))
    .innerJoin(
      oauthConsent,
      and(eq(oauthConsent.clientId, oauthRefreshToken.clientId), eq(oauthConsent.userId, oauthRefreshToken.userId)),
    )
    .where(
      and(
        "clientId" in match
          ? eq(oauthRefreshToken.clientId, match.clientId)
          : eq(oauthRefreshToken.authorizationCodeId, match.grant),
        eq(oauthRefreshToken.userId, userId),
        isNotNull(oauthRefreshToken.authorizationCodeId),
        or(eq(oauthClient.disabled, false), isNull(oauthClient.disabled)),
        isNull(oauthRefreshToken.revoked),
        like(oauthRefreshToken.resources, `%${JSON.stringify(notesResource(event.url.origin))}%`),
        or(isNull(oauthRefreshToken.expiresAt), gt(oauthRefreshToken.expiresAt, new Date(now))),
      ),
    )
    .limit(1)
  return row?.grant ?? null
}

export async function revokeAgentClient(userId: string, clientId: string) {
  const mine = (table: typeof oauthRefreshToken | typeof oauthAccessToken) =>
    and(eq(table.clientId, clientId), eq(table.userId, userId))
  await db.delete(oauthRefreshToken).where(mine(oauthRefreshToken))
  await db.delete(oauthAccessToken).where(mine(oauthAccessToken))
  await db.delete(agentListeners).where(and(eq(agentListeners.clientId, clientId), eq(agentListeners.userId, userId)))
  await db.delete(oauthConsent).where(and(eq(oauthConsent.clientId, clientId), eq(oauthConsent.userId, userId)))
}

export function dropOAuth(origin: string): McpOAuthOptions {
  const mcp = `${origin}/mcp`
  const notes = notesResource(origin)
  return {
    resource: [mcp, notes],
    loginPage: "/oauth",
    provider: {
      codeExpiresIn: 30 * 60,
      enforcePerClientResources: false,
      resources: [
        mcp,
        { identifier: notes, accessTokenTtl: NOTES_TOKEN_SECONDS },
        { identifier: reviewResource(origin), accessTokenTtl: NOTES_TOKEN_SECONDS },
        { identifier: reviewPageResource(origin), accessTokenTtl: REVIEW_TOKEN_HOURS * 3600 },
      ],
      customIdTokenClaims: ({ user, scopes }) => ({
        ...(scopes.includes("profile") ? { name: user.name } : {}),
        ...(scopes.includes("email") ? { email: user.email } : {}),
      }),
    },
  }
}
