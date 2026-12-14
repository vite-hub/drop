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

async function isSiteAccessHandoff(request: Request) {
  if (request.method !== "POST" || !new URL(request.url).pathname.endsWith("/_vitehub/rpc") || !request.body) {
    return false
  }
  const limit = 4096
  if (Number(request.headers.get("content-length")) > limit) return false
  const reader = request.clone().body?.getReader()
  if (!reader) return false
  try {
    const bytes = new Uint8Array(limit)
    let length = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (length + value.byteLength > limit) return false
      bytes.set(value, length)
      length += value.byteLength
    }
    const call: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
    return (
      typeof call === "object" &&
      call !== null &&
      "t" in call &&
      call.t === "q" &&
      "m" in call &&
      call.m === "site.access"
    )
  } catch {
    return false
  } finally {
    void reader.cancel().catch(() => {})
  }
}

export default defineConsoleAuthorize(async (context) => {
  if (contentHost(new H3Event(context.request))) return new Response(null, { status: 404 })
  switch (context.via) {
    case "console": {
      if (!consoleAdmin(context.user)) {
        // Workaround: vite-hub/vitehub#7022
        if (!context.surface && (await isSiteAccessHandoff(context.request))) {
          return { sections: ["site", "comments"], grants: ["comments-read", "comments-write"] }
        }
        return { sections: ["site", "comments:read"] }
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
