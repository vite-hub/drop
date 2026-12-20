import { APIError } from "better-auth/api"
import { applySetCookies, getSessionCookie } from "better-auth/cookies"
import { defineHandler, type H3Event, HTTPError } from "vite-hub/server"
import { PROXY_SIGN_OUT_HANDOFF_HEADER } from "../../shared/sign-in"
import { authError } from "../utils/auth-errors"
import { adoptGuest, legacyGuest } from "../utils/guests"
import { authFor, sessionOf } from "../utils/identity"
import { requestLog } from "../utils/logs"
import { oneSignInAtATime, oneSignInPerIdentity, PROXY_TOKEN_HEADER } from "../utils/proxy-auth"
import { DROP_SECURE_COOKIE_PREFIX, isProxyMember, readAuthProxyConfig } from "../utils/proxy-auth-config"

export default defineHandler(async (event) => {
  const proxy = readAuthProxyConfig()
  if (!proxy.enabled) return
  const path = event.url.pathname
  const proxyWillSignOut = event.req.headers.get(PROXY_SIGN_OUT_HANDOFF_HEADER) === "1"
  if (path === "/api/auth/sign-out" && event.req.method === "POST" && proxy.cookie && !proxyWillSignOut)
    event.res.headers.append("Set-Cookie", `${proxy.cookie}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`)
  const token = event.req.headers.get(PROXY_TOKEN_HEADER)
  if (!token) return
  if (path !== "/signin/start" || sentPath(event) !== path) return withoutToken(event)
  if (!(await isProxyMember(token))) throw authError("GITHUB_MEMBERSHIP_REQUIRED")
  const guest = await priorGuest(event)
  const session = await proxySignIn(event, token).catch((error: unknown) => {
    if (!(error instanceof APIError)) throw error
    const code = typeof error.body?.code === "string" ? error.body.code : undefined
    throw new HTTPError({ status: error.statusCode, statusText: error.message, ...(code ? { data: { code } } : {}) })
  })
  if (!session || session.user.isAnonymous) {
    requestLog(event)?.set({ auth: { signIn: "proxy failed", cause: "Better Auth refused the forwarded identity" } })
    throw authError("PROXY_SIGN_IN_FAILED")
  }

  if (guest) await adoptGuest(guest, session.user)
  withoutToken(event, event.context.dropSessionCookies)
})

async function priorGuest(event: H3Event) {
  const headers = new Headers(event.req.headers)
  headers.delete(PROXY_TOKEN_HEADER)
  if (getSessionCookie(headers, { cookiePrefix: DROP_SECURE_COOKIE_PREFIX }) || getSessionCookie(headers)) {
    const previous = await authFor(event).api.getSession({ headers, query: { disableRefresh: true } })
    if (previous?.user.isAnonymous) return previous.user.id
    if (previous) return null
  }
  return legacyGuest(headers.get("cookie"), event.url.protocol === "https:")
}

async function proxySignIn(event: H3Event, token: string) {
  const { headers } = event.req
  if (getSessionCookie(headers, { cookiePrefix: DROP_SECURE_COOKIE_PREFIX }) || getSessionCookie(headers))
    return oneSignInPerIdentity(token, () => sessionOf(event))

  let ranHere = false
  const { outcome, refusal } = await oneSignInAtATime(token, async () => {
    ranHere = true
    const before = event.context.dropSessionCookies?.length ?? 0
    const sessionResult = await sessionOf(event).then(
      (session) => ({ session, cookies: event.context.dropSessionCookies?.slice(before) ?? [] }),
      (error: unknown) => ({ error }),
    )
    return { outcome: sessionResult, refusal: event.context.dropProxyRefusal }
  })
  if (!ranHere && refusal) requestLog(event)?.set({ auth: { proxy: refusal } })
  if ("error" in outcome) throw outcome.error
  if (!ranHere) (event.context.dropSessionCookies ??= []).push(...outcome.cookies)
  return outcome.session
}

function sentPath(event: H3Event) {
  return event.runtime?.node?.req.url?.split("?")[0] ?? event.url.pathname
}

function withoutToken(event: H3Event, cookies?: string[]) {
  const headers = new Headers(event.req.headers)
  if (cookies?.length) applySetCookies(headers, cookies)
  headers.delete(PROXY_TOKEN_HEADER)
  Object.defineProperty(event.req, "headers", { value: headers, configurable: true })
}
