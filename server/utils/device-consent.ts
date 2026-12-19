import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware, isAPIError } from "better-auth/api"

const userCodeOf = (body: unknown) => {
  const code = body && typeof body === "object" && "userCode" in body ? body.userCode : undefined
  return typeof code === "string" ? code.replaceAll(/[^A-Za-z0-9]/g, "").toUpperCase() : ""
}

/**
 * A device sign-in has no consent screen, so approving the code is the consent: the same grant a person gives on
 * /oauth, kept in `oauth_consent` so the token passes `verifyMcpRequest()` and Agents can disconnect it.
 */
export function deviceConsent() {
  return {
    id: "drop-device-consent",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === "/device/approve",
          handler: createAuthMiddleware(async (ctx) => {
            if (isAPIError(ctx.context.returned)) return
            const { adapter } = ctx.context
            const code = await adapter.findOne<{
              userId: string | null
              oauthClientId: string | null
              scope: string | null
              resources: string[] | null
            }>({ model: "deviceCode", where: [{ field: "userCode", value: userCodeOf(ctx.body) }] })
            if (!code?.userId || !code.oauthClientId) return
            const where = [
              { field: "clientId", value: code.oauthClientId },
              { field: "userId", value: code.userId },
            ]
            const now = new Date()
            const consent = {
              scopes: code.scope?.split(" ").filter(Boolean) ?? [],
              resources: code.resources ?? undefined,
              updatedAt: now,
            }
            if (await adapter.findOne({ model: "oauthConsent", where }))
              await adapter.update({ model: "oauthConsent", where, update: consent })
            else
              await adapter.create({
                model: "oauthConsent",
                data: { clientId: code.oauthClientId, userId: code.userId, ...consent, createdAt: now },
              })
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
