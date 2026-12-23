import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware, isAPIError } from "better-auth/api"

/** A failed GitHub callback returns to Drop's sign-in page, where the person can try again. */
export const signInErrors = () =>
  ({
    id: "drop-sign-in-errors",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === "/callback/:id",
          handler: createAuthMiddleware(async (ctx) => {
            const { returned, baseURL } = ctx.context
            const location = isAPIError(returned) && new Headers(returned.headers).get("location")
            if (!location || !location.startsWith(`${baseURL}/error?`)) return
            throw ctx.redirect(`/signin${new URL(location).search}`)
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
