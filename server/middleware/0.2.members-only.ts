import { defineHandler, type H3Event } from "vite-hub/server"
import { HUB_SKILLS_PATH } from "#shared/links"
import { requireIdentity } from "../utils/identity"
import { membersOnly } from "../utils/members"

const PUBLIC_LINK =
  /^\/(?:d\/[^/]+(?:\/[^/]*)?|f\/[^/]+|api\/me|api\/links\/[^/]+|api\/drops\/(?!peeks$|tree$)[^/]+(?:\/(?:comments|visit))?|api\/comments\/[^/]+\/replies|_vitehub\/realtime\/latest\/[^/]+|(?:api\/)?_vitehub\/comments\/attachments\/[^/]+)$/

const REVIEW_SCRIPT =
  /^\/api\/review\/(?:comments(?:\/[^/]+(?:\/replies)?)?|images\/[^/]+|presence|prompt|link|fields|tour|folder(?:\/refresh)?|approval|seen|notes\/(?:hello|index|targets|session))$/

const SELF_CHECKED_ROOM = /^\/(?:api\/)?_vitehub\/realtime\/(?:presence|agent)\/[^/]+$/

const VITEHUB_DATA = /^\/_vitehub\/(?:comments(?!\/assets\/)|realtime|console\/(?:status|logs|usage))(?:\/|$)/

const SEND_PAIR = /^\/(?:api\/)?_vitehub\/comments\/send\/pair$/

function isInternalNotice(event: H3Event) {
  const context = event.runtime?.cloudflare?.context
  return (
    context &&
    "storage" in context &&
    event.req.method === "POST" &&
    event.url.origin === "https://vitehub.internal" &&
    /^\/_vitehub\/realtime\/(?:inbox\/items|conversation\/[^/]+)$/.test(event.url.pathname) &&
    event.url.searchParams.get("notice") === "1" &&
    event.req.headers.get("x-vitehub-realtime-request") === "1"
  )
}

export default defineHandler(async (event) => {
  if (!membersOnly()) return
  const path = event.url.pathname
  if (path.startsWith("/api/auth/") && !path.startsWith("/api/auth/admin/")) return
  if (/^\/api\/(?:health|mcp|sign-in|client-events)$/.test(path)) return
  if (path.startsWith("/api/favicons/")) return
  if (path === "/_vitehub/browser-errors") return
  if (/^\/api\/agent\/feed(?:\/(?:ack|bye))?$/.test(path)) return
  if (REVIEW_SCRIPT.test(path) || SELF_CHECKED_ROOM.test(path) || SEND_PAIR.test(path)) return
  if (/^\/api\/(?:uploads\/(?:images\/)?|review-images\/)[^/]+$/.test(path)) return
  if (/^\/(?:api|[dfi])(?:\/|$)/.test(path) || VITEHUB_DATA.test(path)) {
    event.res.headers.set("Cache-Control", "private, no-store")
    if (event.req.method === "GET" && /^\/api\/drops\/[^/]+\/open$/.test(path)) return
    if (event.req.method === "GET" && event.url.searchParams.has("raw") && /^\/api\/drops\/[^/]+\/board$/.test(path))
      return
    if (PUBLIC_LINK.test(path) || HUB_SKILLS_PATH.test(path)) return
    if (isInternalNotice(event)) return
    await requireIdentity(event)
  }
})
