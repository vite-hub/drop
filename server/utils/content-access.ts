import { eq } from "drizzle-orm"
import { HTTPError, type H3Event } from "vite-hub/server"
import { db } from "vite-hub/database"
import { codeImages, user } from "../databases/default/index"
import { findDropByBlob, permissions } from "./drops"
import { identify } from "./identity"
import { afterResponse } from "./logs"
import { isExpiredCodeImage } from "./code-image"
import { recordVisit } from "./expiry"
import { rawFileQuarantine } from "./trust"
import { countView } from "./views"

const notFound = () => new HTTPError({ status: 404, statusText: "Not found" })
const IMMUTABLE_BLOB_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.[a-z0-9]{1,16})?$/i
const IMAGE_VARIANT_PARAMS = ["w", "h", "fit", "fmt", "q", "crop"]

function matchesIfNoneMatch(header: string | null, etag: string) {
  if (!header) return false
  for (const candidate of header.split(",")) {
    const value = candidate.trim()
    if (value === "*" || value === etag || value === `W/${etag}`) return true
  }
  return false
}

function immutableEtag(event: H3Event, key: string, drop: { kind: string; contentType: string | null }) {
  if (drop.kind === "board" || /\.excalidraw$/i.test(key) || !IMMUTABLE_BLOB_KEY.test(key)) return null
  if ((drop.kind === "markdown" || drop.kind === "html") && !event.url.searchParams.has("raw")) return null
  if (drop.contentType?.startsWith("video/") || drop.contentType?.startsWith("audio/")) return null
  if (event.req.headers.has("range") || event.req.headers.has("if-range")) return null
  if (IMAGE_VARIANT_PARAMS.some((param) => event.url.searchParams.has(param))) return null
  return `"drop:${key}"`
}

export async function requireBlobAccess(event: H3Event, key: string): Promise<Response | undefined> {
  event.res.headers.set("Cache-Control", "private, no-store")
  if (key.startsWith("apps/") || key.startsWith("drafts/") || key.startsWith("previews/")) throw notFound()
  if (key.startsWith("code-images/")) {
    if (isExpiredCodeImage(key, new Date())) throw notFound()
    const [image] = await db
      .select({ ownerId: user.id, banned: user.banned, quarantined: rawFileQuarantine(key).mapWith(Boolean) })
      .from(codeImages)
      .leftJoin(user, eq(user.id, codeImages.ownerId))
      .where(eq(codeImages.blobKey, key))
      .limit(1)
    if (!image?.ownerId || image.banned || image.quarantined) throw notFound()
    return
  }

  const [drop, caller] = await Promise.all([findDropByBlob(key, event), identify(event)])
  if (!drop || drop.ownerBanned || drop.quarantinedAt) throw notFound()
  const publicView = permissions(drop, null).view
  const who = publicView && caller?.userId !== drop.ownerId ? null : caller
  if (!publicView && !permissions(drop, who).view) throw notFound()
  await afterResponse(
    event,
    Promise.all([recordVisit(event, drop, caller, "document"), countView(event, drop, who, "document")]),
    "drop-visit",
  )
  const etag = immutableEtag(event, key, drop)
  if (!etag) return
  event.res.headers.set("ETag", etag)
  event.res.headers.set("Cache-Control", "private, no-cache")
  if (
    (event.req.method === "GET" || event.req.method === "HEAD") &&
    matchesIfNoneMatch(event.req.headers.get("if-none-match"), etag)
  ) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, no-cache" } })
  }
}
