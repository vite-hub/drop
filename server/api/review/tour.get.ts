import { type H3Event, HTTPError } from "vite-hub/server"
import type { Identity } from "../../utils/identity"
import * as v from "valibot"
import { findDropByBlob, permissions, readBytes, readText } from "../../utils/drops"
import { relatedDrops } from "../../utils/related"
import { reviewApi, reviewSession, seal, unseal } from "../../utils/review"

const Tour = v.object({ key: v.string(), origin: v.string() })
const missing = () => new HTTPError({ status: 404, statusText: "Tour unavailable for this preview." })

async function findTourKey(event: H3Event, origin: string, who: Identity | null) {
  const { renderMarkdownCached } = await import("../../utils/markdown-document")
  for (const { drop } of await relatedDrops([{ origin }], who, event)) {
    const key = drop.kind === "markdown" ? drop.blobKey : null
    if (!key) continue
    const { tour } = await renderMarkdownCached(key, () => readText(key), event)
    if (tour?.some((step) => new URL(step.after).origin === origin)) return seal(event, "tour", { key, origin })
  }
  return null
}

export default reviewApi(async (event) => {
  const { claims, who } = await reviewSession(event)
  if (!event.url.searchParams.has("key")) return { key: await findTourKey(event, claims.o, who) }
  const ticket = await unseal(event, "tour", Tour, event.url.searchParams.get("key") ?? "")
  if (!ticket || ticket.origin !== claims.o) throw missing()
  const { key } = ticket
  const doc = await findDropByBlob(key, event)
  if (doc?.kind !== "markdown" || !permissions(doc, who).view) throw missing()

  const { renderMarkdownCached } = await import("../../utils/markdown-document")
  const { tour } = await renderMarkdownCached(key, () => readText(key), event)
  const steps = tour?.filter((step) => new URL(step.after).origin === claims.o)
  if (!steps?.length) throw missing()
  const index = event.url.searchParams.get("image")
  if (index === null)
    return { steps: steps.map(({ after, before, target, title, alt }) => ({ after, before, target, title, alt })) }

  const step = steps[Number(index)]
  const url = step && URL.parse(step.image, event.url)
  if (!url || url.origin !== event.url.origin || !url.pathname.startsWith("/f/")) throw missing()
  const image = await findDropByBlob(url.pathname.slice(3), event)
  if (image?.kind !== "image" || image.parentId !== doc.id || !image.blobKey || !permissions(image, who).view)
    throw missing()
  return new Response(await readBytes(image.blobKey), { headers: { "Content-Type": image.contentType! } })
})
