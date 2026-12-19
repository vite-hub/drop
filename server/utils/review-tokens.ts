import { getOAuthProviderApi, type OAuthOptions, type OAuthProviderApi, type Scope } from "@better-auth/oauth-provider"
import type { BetterAuthPlugin } from "better-auth"
import { APIError, createAuthEndpoint } from "better-auth/api"
import * as v from "valibot"
import type { H3Event } from "vite-hub/server"
import { authFor } from "./identity"
import { reviewResource } from "./oauth-resources"

/** The grant Drop names on review access tokens it mints for a notes token, so logs tell them apart. */
const REVIEW_GRANT = "urn:drop:grant-type:review-session"
const CLAIM = "drop_review"

const Binding = v.object({ d: v.string(), n: v.string(), o: v.string(), grant: v.string() })
const Issue = v.object({ clientId: v.string(), userId: v.string(), resource: v.string(), review: Binding })
const Verify = v.object({ token: v.string(), resource: v.string() })
const Verified = v.object({
  sub: v.string(),
  exp: v.number(),
  aud: v.union([v.string(), v.array(v.string())]),
  [CLAIM]: Binding,
})

function providerOf(ctx: Parameters<typeof getOAuthProviderApi>[0], grant?: string): OAuthProviderApi {
  // SAFETY: Better Auth returns the registered plugin object, and oauthProvider() keeps its options on `options`.
  const plugin = ctx.context.getPlugin("oauth-provider") as { options: OAuthOptions<Scope[]> } | null
  if (!plugin) throw new APIError("INTERNAL_SERVER_ERROR", { message: "Review tokens need the OAuth provider." })
  return getOAuthProviderApi(ctx, plugin.options, grant)
}

/**
 * Server-only endpoints that mint and check the browser extension's review session tokens through the OAuth provider:
 * a short JWT for the extension's own client, with the review resource as its only audience and no scopes, carrying
 * the review it opens.
 */
export const reviewTokens = () =>
  ({
    id: "drop-review-tokens",
    endpoints: {
      issueReviewToken: createAuthEndpoint.serverOnly({ method: "POST", body: Issue }, async (ctx) => {
        const { clientId, userId, resource, review } = ctx.body
        const provider = providerOf(ctx, REVIEW_GRANT)
        const [client, user] = await Promise.all([
          provider.getClient(clientId),
          ctx.context.internalAdapter.findUserById(userId),
        ])
        if (!client || !user) throw new APIError("UNAUTHORIZED")
        return provider.issueTokens({
          client,
          user,
          scopes: [],
          resources: [resource],
          accessTokenClaims: { [CLAIM]: review },
        })
      }),
      verifyReviewToken: createAuthEndpoint.serverOnly({ method: "POST", body: Verify }, async (ctx) => {
        const { token, resource } = ctx.body
        const active = await Promise.resolve(providerOf(ctx).requireActiveAccessToken(token)).catch(() => null)
        const payload = v.safeParse(Verified, active)
        if (!payload.success) return null
        const audience = [payload.output.aud].flat()
        return audience.length === 1 && audience[0] === resource ? payload.output : null
      }),
    },
  }) satisfies BetterAuthPlugin

export async function issueReviewToken(event: H3Event, input: Omit<v.InferInput<typeof Issue>, "resource">) {
  const body = { ...input, resource: reviewResource(event.url.origin) }
  const { access_token, expires_at } = await authFor(event).api.issueReviewToken({ body })
  return { token: access_token, expiresAt: expires_at * 1000 }
}

export async function verifyReviewToken(event: H3Event, token: string) {
  const payload = await authFor(event).api.verifyReviewToken({
    body: { token, resource: reviewResource(event.url.origin) },
  })
  return payload && { ...payload[CLAIM], u: payload.sub, e: payload.exp * 1000, x: 1 as const }
}
