import { and, eq } from "drizzle-orm"
import { defineConsoleAuthorize } from "vite-hub/console/auth"
import { db } from "vite-hub/database"
import { H3Event } from "vite-hub/server"
import { user as users } from "./databases/default/index"
import { contentHost } from "./utils/content-origin"
import { roleOf, syncRole } from "./utils/identity"

type ConsoleAccount = { email?: string; emailVerified?: boolean }

export function consoleAdmin(user: ConsoleAccount) {
  return Boolean(
    user.emailVerified && user.email && roleOf({ email: user.email, emailVerified: user.emailVerified }) === "admin",
  )
}

export async function consoleAccountId(user: ConsoleAccount) {
  if (!user.emailVerified || !user.email) return
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, user.email.toLowerCase()), eq(users.emailVerified, true)))
    .limit(1)
  return person?.id
}

export default defineConsoleAuthorize(async (context) => {
  if (contentHost(new H3Event(context.request))) return new Response(null, { status: 404 })
  switch (context.via) {
    case "console": {
      if (!consoleAdmin(context.user)) {
        return {
          sections: ["site", context.surface ? "comments:read" : "comments"],
          grants: ["comments-read", "comments-write"],
        }
      }
      const id = await consoleAccountId(context.user)
      if (id) await syncRole(id)
      return true
    }
    case "cli":
      return true
    case "agent":
      return false
    default:
      return true
  }
})
