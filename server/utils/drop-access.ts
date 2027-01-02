import { type H3Event, HTTPError, HTTPResponse, redirect } from "vite-hub/server"
import { AI_FETCHER } from "./ai-fetcher"
import { identify } from "./identity"

const notFound = () => new HTTPError({ status: 404, statusText: "Not found" })

function decoded(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    throw notFound()
  }
}

const NON_SANDBOXED_BLOB =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:md|markdown|pdf)$/i

export async function checkDropAccess(event: H3Event) {
  if (event.url.pathname.startsWith("/f/")) {
    const key = decoded(event.url.pathname.slice(3))
    if (event.url.searchParams.has("raw") || !NON_SANDBOXED_BLOB.test(key))
      event.res.headers.set("Content-Security-Policy", "sandbox")
    return
  }
  const markdown = /^\/d\/[^/]+(?:\/[^/]+)?\.md$/.test(event.url.pathname)
  const path = markdown ? event.url.pathname.slice(0, -".md".length) : event.url.pathname
  const page = path.match(/^\/d\/([^/]+)(?:\/[^/]*(\/.*)?)?$/)
  if (!page) return
  const { headers, method } = event.req
  const accept = headers.get("accept")
  const agent = AI_FETCHER.test(headers.get("user-agent") ?? "")
  const read = method === "GET" || method === "HEAD"
  const fetchReview = !markdown && !page[2] && read && (agent || accept === "*/*")
  const { expiredLink, findDropAt, permissions, waitingForReview } = await import("./drops")
  const [drop, who] = await Promise.all([
    findDropAt(
      decoded(page[1]!),
      fetchReview ? Number(event.url.searchParams.get("v")) || undefined : undefined,
      event,
    ),
    identify(event),
  ])
  if (waitingForReview(drop, who))
    throw new HTTPError({ status: 403, statusText: "Waiting for review", data: { shareReview: "pending" } })
  if (expiredLink(drop, who)) throw new HTTPError({ status: 410, statusText: "Expired" })
  if (!drop || !permissions(drop, who).view) {
    if (read && (agent || !/\btext\/html\b/i.test(accept ?? "")))
      return new Response(
        method === "HEAD"
          ? null
          : `Not found or sign-in required. If needed, follow ${event.url.origin}/agents.md to connect to ${event.url.origin}/mcp. Let the user sign in with the account the link was shared with, then retry the read_drop MCP tool with the full link. If it still fails, check the URL or ask the owner for access.\n`,
        {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "private, no-store",
            Vary: "Accept, User-Agent",
            "X-Content-Type-Options": "nosniff",
            "X-Robots-Tag": "noindex, nofollow",
          },
        },
      )
    throw notFound()
  }
  event.res.headers.set("Cache-Control", "private, no-store")
  if (markdown) return
  if (fetchReview || (drop.kind === "site" && !page[2] && read && accept === "text/markdown")) {
    const { reviewMarkdown } = await import("./drop-markdown")
    return reviewMarkdown(event, drop, who)
  }
  const { dropPath, slugify } = await import("../../shared/links")
  const to = dropPath({ link: drop.id, slug: drop.slug ?? slugify(drop.title) })
  if (page[2]) {
    if (!read) throw notFound()
    const { DROP_PAGE_PARAMS } = await import("../../shared/links")
    const ours = new URLSearchParams()
    const app = new URLSearchParams()
    for (const [key, value] of event.url.searchParams)
      if (key !== "path" && key !== "file") (DROP_PAGE_PARAMS.includes(key) ? ours : app).append(key, value)
    if (drop.kind === "app") ours.set("path", `${page[2]}${app.size ? `?${app}` : ""}`)
    return redirect(`${to}${ours.size ? `?${ours}` : ""}`)
  }
  if (!read || event.url.searchParams.has("v")) return
  if (drop.kind === "markdown" || drop.kind === "html") {
    const { acceptsMarkdown } = await import("vite-hub/content/markdown")
    if (acceptsMarkdown(accept)) return
  }
  if (event.url.pathname !== to) return redirect(to + event.url.search)
  if (method === "HEAD") return new HTTPResponse(null, { headers: { "content-type": "text/html;charset=utf-8" } })
}
