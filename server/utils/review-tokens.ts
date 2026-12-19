import {
  extendOAuthProvider,
  getOAuthProviderApi,
  type OAuthOptions,
  type OAuthProviderApi,
  type OAuthProviderExtension,
  type Scope,
} from "@better-auth/oauth-provider"
import type { BetterAuthPlugin } from "better-auth"
import { APIError, createAuthEndpoint } from "better-auth/api"
import * as v from "valibot"
import type { H3Event } from "vite-hub/server"
import { REVIEW_TOKEN_HOURS } from "#shared/review"
import { authFor } from "./identity"
import { reviewPageResource, reviewResource } from "./oauth-resources"

/** The grant Drop names on review access tokens it mints for a notes token, so logs tell them apart. */
const REVIEW_GRANT = "urn:drop:grant-type:review-session"
/** The grant, and the first-party client, of the review tokens a reviewed page gets from Drop's connect popup. */
const PAGE_GRANT = "urn:drop:grant-type:review-page"
const PAGE_CLIENT = "drop-review-page"
const PAGE_TOKEN_SECONDS = REVIEW_TOKEN_HOURS * 3600
const CLAIM = "drop_review"

const Binding = v.object({
  d: v.string(),
  n: v.string(),
  o: v.string(),
  grant: v.optional(v.string()),
  a: v.optional(v.literal(1)),
  g: v.optional(v.literal(1)),
})
const Issue = v.object({ clientId: v.string(), userId: v.string(), resource: v.string(), review: Binding })
const Verify = v.object({ token: v.string(), resources: v.array(v.string()) })
const Verified = v.object({
  sub: v.string(),
  exp: v.number(),
  azp: v.string(),
  aud: v.union([v.string(), v.array(v.string())]),
  [CLAIM]: Binding,
})

/**
 * The page client exists only so its tokens have an `azp` the provider resolves. It has no redirect URI and only a
 * grant no token endpoint handler serves, so nobody can sign in through it.
 */
const pageClient: OAuthProviderExtension = {
  clientDiscovery: {
    id: PAGE_CLIENT,
    matches: (clientId) => clientId === PAGE_CLIENT,
    resolve: () => ({
      clientId: PAGE_CLIENT,
      name: "Drop site review",
      disabled: false,
      tokenEndpointAuthMethod: "none",
      grantTypes: [PAGE_GRANT],
      redirectUris: [],
    }),
  },
}

function providerOf(
  ctx: Parameters<typeof getOAuthProviderApi>[0],
  grant?: string,
  expiresIn?: number,
): OAuthProviderApi {
  // SAFETY: Better Auth returns the registered plugin object, and oauthProvider() keeps its options on `options`.
  const plugin = ctx.context.getPlugin("oauth-provider") as { options: OAuthOptions<Scope[]> } | null
  if (!plugin) throw new APIError("INTERNAL_SERVER_ERROR", { message: "Review tokens need the OAuth provider." })
  // The provider caps a user's token at `accessTokenExpiresIn` even when its resource allows longer.
  const options = expiresIn ? { ...plugin.options, accessTokenExpiresIn: expiresIn } : plugin.options
  return getOAuthProviderApi(ctx, options, grant)
}

/**
 * Server-only endpoints that mint and check review session tokens through the OAuth provider: a JWT with one review
 * resource as its only audience and no scopes, carrying the review it opens. The extension's are short and for its own
 * client; a page's last REVIEW_TOKEN_HOURS and are for Drop's page client, for a person or an anonymous guest.
 */
export const reviewTokens = () =>
  ({
    id: "drop-review-tokens",
    init(ctx) {
      extendOAuthProvider(ctx, pageClient)
    },
    endpoints: {
      issueReviewToken: createAuthEndpoint.serverOnly({ method: "POST", body: Issue }, async (ctx) => {
        const { clientId, userId, resource, review } = ctx.body
        const page = clientId === PAGE_CLIENT
        const provider = page ? providerOf(ctx, PAGE_GRANT, PAGE_TOKEN_SECONDS) : providerOf(ctx, REVIEW_GRANT)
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
        const { token, resources } = ctx.body
        const active = await Promise.resolve(providerOf(ctx).requireActiveAccessToken(token)).catch(() => null)
        const payload = v.safeParse(Verified, active)
        if (!payload.success) return null
        const audience = [payload.output.aud].flat()
        const [only] = audience
        return audience.length === 1 && only && resources.includes(only) ? { ...payload.output, aud: only } : null
      }),
    },
  }) satisfies BetterAuthPlugin

type Review = v.InferInput<typeof Binding>

export async function issueReviewToken(event: H3Event, input: { clientId: string; userId: string; review: Review }) {
  const body = { ...input, resource: reviewResource(event.url.origin) }
  const { access_token, expires_at } = await authFor(event).api.issueReviewToken({ body })
  return { token: access_token, expiresAt: expires_at * 1000 }
}

export async function issuePageReviewToken(event: H3Event, input: { userId: string; review: Review }) {
  const resource = reviewPageResource(event.url.origin)
  const body = { ...input, clientId: PAGE_CLIENT, resource }
  const { access_token, expires_at } = await authFor(event).api.issueReviewToken({ body })
  return { token: access_token, expiresAt: expires_at * 1000 }
}

/** The review a token opens, whose it is, and whether the extension holds it, or null when Drop didn't mint it. */
export async function verifyReviewToken(event: H3Event, token: string) {
  const extension = reviewResource(event.url.origin)
  const page = reviewPageResource(event.url.origin)
  const payload = await authFor(event).api.verifyReviewToken({ body: { token, resources: [extension, page] } })
  if (!payload || (payload.aud === page) !== (payload.azp === PAGE_CLIENT)) return null
  return { review: payload[CLAIM], sub: payload.sub, e: payload.exp * 1000, extension: payload.aud === extension }
}
