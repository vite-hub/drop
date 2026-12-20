import { useLogger } from "evlog/nitro/v3"
import { defineHandler, HTTPError } from "vite-hub/server"
import { blob } from "vite-hub/blob"

const DOCUMENT_PATH =
  /^\/f\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(md|markdown|html|htm))$/i
const markdownContentSecurityPolicy = (scriptHashes: string[]) =>
  `default-src 'none'; img-src https: data:; media-src https:; script-src 'self' ${scriptHashes.map((hash) => `'sha256-${hash}'`).join(" ")}; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`

let markdownPolicy: string | undefined

export default defineHandler(async (event) => {
  if (!["GET", "HEAD"].includes(event.req.method) || event.url.searchParams.has("raw")) return

  const match = event.url.pathname.match(DOCUMENT_PATH)
  const key = match?.[1]
  const extension = match?.[2]
  if (!key || !extension) return
  const isHtml = /html?$/i.test(extension)

  const { requireBlobAccess } = await import("../utils/content-access")
  await requireBlobAccess(event, key)
  const head = event.req.method === "HEAD"
  const readSource = async () => {
    const [error, source] = isHtml && head ? await blob.head(key) : await blob.get(key)
    if (error?.code === "BLOB_NOT_FOUND") throw new HTTPError({ status: 404, statusText: "Not found" })
    if (error) {
      useLogger(event).error(error, { action: "storage" })
      throw new HTTPError({ status: 503, statusText: "File storage is temporarily unavailable." })
    }
    if (!source) throw new HTTPError({ status: 404, statusText: "Not found" })
    return "text" in source ? source.text() : ""
  }

  event.res.headers.set("Cache-Control", "private, no-store")
  event.res.headers.set("Content-Type", "text/html; charset=utf-8")
  event.res.headers.set("Referrer-Policy", "no-referrer")
  event.res.headers.set("X-Content-Type-Options", "nosniff")
  if (isHtml) {
    const { htmlLanding, HTML_CONTENT_SECURITY_POLICY } = await import("#shared/html-landing")
    event.res.headers.set("Content-Security-Policy", HTML_CONTENT_SECURITY_POLICY)
    const text = await readSource()
    return head ? "" : htmlLanding(text, event.url.pathname)
  }
  const { renderMarkdownCached, renderMarkdownDocument, rendererScripts } = await import("../utils/markdown-document")
  if (!markdownPolicy) {
    const { base64, sha256 } = await import("#shared/utils/bytes")
    const scriptHashes = await Promise.all(
      (await rendererScripts()).map(async (script) => base64(await sha256(new TextEncoder().encode(script)))),
    )
    markdownPolicy = markdownContentSecurityPolicy(scriptHashes)
  }
  event.res.headers.set("Content-Security-Policy", markdownPolicy)
  if (head) {
    await renderMarkdownCached(key, readSource, event)
    return ""
  }
  return renderMarkdownDocument(readSource, event.url.pathname, key, event)
})
