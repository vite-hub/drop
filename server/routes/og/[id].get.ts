import { useLogger } from "evlog/nitro/v3"
import { defineHandler, getValidatedRouterParams, type H3Event, redirect } from "vite-hub/server"
import { useStorage } from "nitro/storage"
import * as v from "valibot"
import { isBrowserAvailable } from "vite-hub/browser"
import { requireRateLimit } from "vite-hub/rate-limit"
import { clientAddress } from "../../utils/client-address"
import { renderOgPng } from "../../utils/code-image-png"

const CARD_TTL = 60 * 60 * 24 * 30
const renders = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>()
const generic = () => redirect("/og.png", 302)
const Params = v.object({ id: v.pipe(v.string(), v.regex(/^[\w-]{1,64}\.png$/)) })

export default defineHandler(async (event) => {
  const params = await getValidatedRouterParams(event, Params).catch(() => null)
  if (!params) return generic()
  const [{ findDrop, permissions, readText }, { docLead, dropExcerpt, OG_HEIGHT, OG_WIDTH, ogCardHtml, ogCardKey }] =
    await Promise.all([import("../../utils/drops"), import("../../utils/og")])
  const id = params.id.slice(0, -".png".length)
  const drop = await findDrop(id, event)
  if (!drop || drop.id !== id || !permissions(drop, null).view) return generic()

  const doc = drop.kind === "markdown" || drop.kind === "html" ? drop.kind : undefined
  const blobKey = doc ? (drop.blobKey ?? undefined) : undefined
  const card = {
    title: drop.title,
    excerpt: blobKey ? undefined : await dropExcerpt(drop),
    kind: drop.kind,
    version: drop.version,
    date: drop.createdAt,
  }
  const key = await ogCardKey(drop.id, { ...card, blobKey, origin: event.url.origin })
  const storage = useStorage("cache")
  const cached = await storage.getItemRaw<Uint8Array<ArrayBuffer>>(key).catch((error: unknown) => {
    useLogger(event).warn("OG card cache read failed", {
      ogImage: { cache: "read", failure: error instanceof Error ? error.message : String(error) },
    })
    return null
  })
  if (cached) return png(event, cached)

  if (!(await rendersAllowed(event)) || !isBrowserAvailable()) return generic()
  const render = async () => {
    const source = blobKey
      ? await readText(blobKey).catch((error: unknown) => {
          useLogger(event).warn("OG card source read failed", {
            ogImage: { source: "read", failure: error instanceof Error ? error.message : String(error) },
          })
          return undefined
        })
      : undefined
    const lead = doc && source !== undefined ? docLead(doc, source) : undefined
    const missingSource = blobKey && !lead
    if (missingSource) card.excerpt = await dropExcerpt(drop)
    const image = await renderOgPng(event, {
      html: ogCardHtml({ ...card, ...lead }, event.url.origin),
      width: OG_WIDTH,
      height: OG_HEIGHT,
    })
    if (!image) return null
    const bytes = new Uint8Array(await image.arrayBuffer())
    if (missingSource) return bytes
    await storage.setItemRaw(key, bytes, { ttl: CARD_TTL }).catch((error: unknown) =>
      useLogger(event).error(error instanceof Error ? error : new Error(String(error)), {
        ogImage: { cache: "write" },
      }),
    )
    return bytes
  }

  let pending = renders.get(key)
  if (!pending) {
    pending = render().finally(() => renders.delete(key))
    renders.set(key, pending)
    event.waitUntil(pending)
  }
  const bytes = await pending
  return bytes ? png(event, bytes) : generic()
})

async function rendersAllowed(event: H3Event) {
  try {
    await requireRateLimit(event, "og-image", { key: clientAddress(event), limit: 20, window: "1m" })
    return true
  } catch (error) {
    if (!(error instanceof Error && "status" in error && error.status === 429))
      useLogger(event).warn("OG card rate limit unavailable", {
        ogImage: { rateLimit: error instanceof Error ? error.message : String(error) },
      })
    else useLogger(event).set({ ogImage: { rateLimited: true } })
    return false
  }
}

const png = (event: H3Event, bytes: Uint8Array<ArrayBuffer>) =>
  // doctor-disable-next-line nitro/request/prefer-route-method-suffix -- crawlers check a card with HEAD; it shares the GET's cache and rendering, so answer it here without the body.
  new Response(event.req.method === "HEAD" ? null : bytes, {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" },
  })
