import { createAuthMiddleware } from "better-auth/api"
import { anonymous } from "better-auth/plugins"
import { parseCookies } from "better-auth/cookies"
import type { GenericEndpointContext, User } from "better-auth"
import { eq } from "drizzle-orm"
import { commentsSchema } from "vite-hub/comments/database"
import { db } from "vite-hub/database"
import type { H3Event } from "vite-hub/server"
import { hex, sha256 } from "#shared/utils/bytes"
import { user as users } from "../databases/default/index"
import { authFor, sessionOf } from "./identity"

declare module "h3" {
  interface H3EventContext {
    dropGuest?: string | null
  }
}

const LEGACY_COOKIE_LAST_ALIVE = Date.UTC(2028, 0, 23)
const KEY = /^[\da-f]{32}$/
const legacyCookie = (https: boolean) => (https ? "__Host-drop_guest" : "drop_guest")

export const guestIdOf = async (key: string) => `guest:${hex(await sha256(new TextEncoder().encode(key))).slice(0, 32)}`

export async function legacyGuest(cookies: string | null | undefined, https: boolean) {
  if (Date.now() > LEGACY_COOKIE_LAST_ALIVE) return null
  const key = parseCookies(cookies ?? "").get(legacyCookie(https))
  return key && KEY.test(key) ? guestIdOf(key) : null
}
async function guestUserId(context: GenericEndpointContext | null) {
  const https = context?.context.baseURL.startsWith("https:") ?? false
  return (
    (await legacyGuest(context?.headers?.get("cookie"), https)) ??
    `guest:${hex(crypto.getRandomValues(new Uint8Array(16)))}`
  )
}
export async function adoptGuest(guest: string, person: User) {
  const threads = commentsSchema.vitehubCommentThreads
  const messages = commentsSchema.vitehubCommentMessages
  const author = { authorId: person.id, authorName: person.name, authorImage: person.image ?? null }
  await db.batch([
    db.update(threads).set(author).where(eq(threads.authorId, guest)),
    db.update(messages).set(author).where(eq(messages.authorId, guest)),
  ])
}

export const guestAccounts = anonymous({
  generateName: () => "Guest",
  onLinkAccount: ({ anonymousUser, newUser }) => adoptGuest(anonymousUser.user.id, newUser.user),
})

guestAccounts.hooks.after.push({
  matcher: (ctx) => guestAccounts.hooks.after[0]?.matcher(ctx) ?? false,
  handler: createAuthMiddleware(async (ctx) => {
    const person = ctx.context.newSession?.user
    if (!person || person.isAnonymous) return
    const guest = await legacyGuest(ctx.headers?.get("cookie"), ctx.context.baseURL.startsWith("https:"))
    if (!guest || guest === ctx.context.session?.user.id) return
    await adoptGuest(guest, person)
    const previous = await ctx.context.internalAdapter.findUserById(guest)
    if (previous && Reflect.get(previous, "isAnonymous")) await ctx.context.internalAdapter.deleteUser(guest)
  }),
})

export const guestUserHook = async (
  user: User & { isAnonymous?: boolean | null },
  context: GenericEndpointContext | null,
) => (user.isAnonymous ? { data: { ...user, id: await guestUserId(context) } } : undefined)

const guestExists = async (id: string) =>
  Boolean((await db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1)).length)

export function guestOf(event: H3Event, options: { mint: true }): Promise<string>
export function guestOf(event: H3Event, options?: { mint?: boolean }): Promise<string | null>
export async function guestOf(event: H3Event, { mint = false } = {}): Promise<string | null> {
  const page = event.context.dropPage ?? event
  if (page.context.dropGuest || (page.context.dropGuest === null && !mint)) return page.context.dropGuest
  const session = await sessionOf(event)
  if (session?.user.isAnonymous) return (page.context.dropGuest = session.user.id)
  const legacy = await legacyGuest(event.req.headers.get("cookie"), event.url.protocol === "https:")
  if (!mint || (legacy && (await guestExists(legacy)))) return (page.context.dropGuest = legacy)
  const { headers, response } = await authFor(event).api.signInAnonymous({
    headers: event.req.headers,
    returnHeaders: true,
  })
  ;(page.context.dropSessionCookies ??= []).push(...headers.getSetCookie())
  return (page.context.dropGuest = response!.user.id)
}
