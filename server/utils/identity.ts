import { eq } from "drizzle-orm"
import type { H3Event } from "vite-hub/server"
import { checkCaller, useAuth } from "vite-hub/auth/server"
import { db } from "vite-hub/database"
import { user as users } from "../databases/default/index"
import { authError } from "./auth-errors"
import { logActor, logDenied, logError, requestLog } from "./logs"
import { isMember, rethrowMembershipOutage } from "./members"
import { type TeamRole, teamsOf } from "./teams"
import { appRole, type Role } from "#shared/roles"
import type { ActorKind } from "#shared/types"

declare module "h3" {
  interface H3EventContext {
    dropIdentity?: Promise<Identity | null>
    dropPage?: H3Event
    dropSessionCookies?: string[]
  }
}

export interface Identity {
  userId: string
  name: string
  username?: string | null
  email: string
  emailVerified?: boolean
  image: string | null
  role: Role
  actorKind: ActorKind
  actorName: string
  agentTarget?: string
  agentKeyHash?: string
  clientId?: string
  teams?: Record<string, TeamRole>
}

export const authFor = (event: H3Event) => useAuth(event)

export async function sessionOf(event: H3Event) {
  const { headers, response } = await authFor(event).api.getSession({
    headers: event.req.headers,
    returnHeaders: true,
  })
  const cookies = headers.getSetCookie()
  if (cookies.length) (event.context.dropSessionCookies ??= []).push(...cookies)
  return response
}

export const bearerFrom = (headers: Headers) => headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null

export function identify(event: H3Event): Promise<Identity | null> {
  return (event.context.dropIdentity ??= (
    event.context.dropPage ? identify(event.context.dropPage) : verify(event)
  ).then((who) => {
    if (who) logActor(event, who)
    return who
  }))
}

async function verify(event: H3Event): Promise<Identity | null> {
  const who = await resolveIdentity(event)
  if (!who) return null
  const [member, teams] = await Promise.all([isMember(who.userId, event), teamsOf(who.userId, event)])
  if (!member) {
    logDenied(event, "not-member")
    return null
  }
  who.teams = teams
  return who
}

async function resolveIdentity(event: H3Event): Promise<Identity | null> {
  const headers = event.res.headers
  const previousCookies = headers.getSetCookie()
  const result = await checkCaller(event)
    .catch((error: unknown) => {
      rethrowMembershipOutage(error)
      logError(event, error, { identity: { session: "failed" } })
      return null
    })
    .finally(() => {
      const cookies = headers.getSetCookie().filter((cookie) => !previousCookies.includes(cookie))
      if (!cookies.length) return
      headers.delete("Set-Cookie")
      for (const cookie of previousCookies) headers.append("Set-Cookie", cookie)
      const sessionCookies = (event.context.dropSessionCookies ??= [])
      sessionCookies.push(...cookies)
    })
  if (!result) return null
  const [error, caller] = result
  if (error) {
    if (error.code === "AUTH_MCP_TOKEN_INVALID") {
      const { reason, clientId } = error.data
      requestLog(event)?.set({
        mcp: { auth: { presented: true, result: "rejected", reason, ...(clientId ? { clientId } : {}) } },
      })
    }
    if (error.code === "AUTH_SIGNED_OUT")
      requestLog(event)?.set({
        identity: { cookie: SESSION_COOKIE.test(event.req.headers.get("cookie") ?? "") ? "stale" : "absent" },
      })
    return null
  }
  const { user } = caller
  if (user.isAnonymous) return null
  if (caller.kind === "browser" && user.banned) {
    logDenied(event, "banned")
    return null
  }
  return {
    userId: user.id,
    name: user.name,
    username: typeof user.username === "string" ? user.username : null,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image ?? null,
    role: appRole(user.role),
    actorKind: caller.kind,
    actorName: caller.kind === "agent" ? (caller.client.name ?? "MCP client") : user.name,
    ...(caller.kind === "agent" ? { clientId: caller.client.id } : {}),
  }
}

const SESSION_COOKIE = /(?:^|;)\s*[^=;\s]+\.session_token=[^;\s]/

export async function identityOf(userId: string): Promise<Identity | null> {
  const [person] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!person || person.banned || person.isAnonymous) return null
  const [member, teams] = await Promise.all([isMember(person.id), teamsOf(person.id)])
  if (!member) return null
  return {
    userId: person.id,
    name: person.name,
    username: person.username,
    email: person.email,
    emailVerified: person.emailVerified,
    image: person.image ?? null,
    role: appRole(person.role),
    actorKind: "browser",
    actorName: person.name,
    teams,
  }
}

export async function requireIdentity(event: H3Event): Promise<Identity> {
  const who = await identify(event)
  if (who) return who
  event.res.headers.set("WWW-Authenticate", 'Bearer realm="drop"')
  throw authError("SIGN_IN_REQUIRED")
}

export async function requireAdmin(event: H3Event): Promise<Identity> {
  const who = await requireIdentity(event)
  if (who.role !== "admin" || who.actorKind !== "browser") throw authError("ADMIN_REQUIRED")
  return who
}
