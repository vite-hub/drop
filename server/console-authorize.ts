import { H3Event } from "vite-hub/server"
import { defineConsoleAuthorize } from "vite-hub/console/auth"
import { contentHost } from "./utils/content-origin"
import { db } from "vite-hub/database"
import { and, eq } from "drizzle-orm"
import { user as users } from "./databases/default/index"
import { roleOf, syncRole } from "./utils/identity"

const MEMBER = { sections: ["site", "comments:read"], grants: ["comments-read", "comments-write"] } as const

export const consoleReaders = new WeakMap<Request, { id: string; name: string; authorIds?: string[] }>()

export default defineConsoleAuthorize(async (context) => {
  if (contentHost(new H3Event(context.request))) return new Response(null, { status: 404 })
  switch (context.via) {
    case "console": {
      const email = context.user.email
      if (!email || roleOf({ email, emailVerified: true }) !== "admin") {
        const id = `site-access:${context.user.id}`
        const [person] =
          email && context.user.emailVerified
            ? await db
                .select({ id: users.id })
                .from(users)
                .where(and(eq(users.email, email.toLowerCase()), eq(users.emailVerified, true)))
                .limit(1)
            : []
        consoleReaders.set(context.request, {
          id,
          name: context.user.name || "Member",
          ...(person ? { authorIds: [id, person.id] } : {}),
        })
        return MEMBER
      }
      const [person] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
      if (person) await syncRole(person.id)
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
