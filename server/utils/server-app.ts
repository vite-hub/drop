import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { H3Event } from "vite-hub/server"
import { blob } from "vite-hub/blob"
import { runtimeDir } from "#drop/server-app-runtime"
import { SERVER_APP_BASE } from "#shared/server-app"
import { APP_ARCHIVE_PATH } from "#shared/types"
import { grantedServerApp } from "./app-files"

const noindex = { "X-Robots-Tag": "noindex, nofollow" }
const notFound = () =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...noindex },
  })

/**
 * Answers a request on a server app's own origin (`server-<label>`). Any page there is the runner, which boots the app
 * in the reader's browser; its script, Vivari's files and the app itself are under `/__drop/`. The archive and start
 * command answer only to the grant that the viewer or the launch link put in the runner's address.
 */
export async function serveServerAppHost(event: H3Event): Promise<Response> {
  const { pathname } = event.url
  if (event.req.method !== "GET" && event.req.method !== "HEAD") return notFound()
  if (pathname === `/${APP_ARCHIVE_PATH}` || pathname === `${SERVER_APP_BASE}server.json`) {
    const app = await grantedServerApp(event)
    if (!app) return notFound()
    if (pathname.endsWith(".json"))
      return Response.json(app.server, { headers: { "Cache-Control": "private, no-store", ...noindex } })
    return blob.serve(event.req, app.blobKey, { cacheControl: "private, no-store", headers: noindex })
  }
  if (pathname.startsWith(SERVER_APP_BASE)) return (await runtimeFile(event, pathname)) ?? notFound()
  const destination = event.req.headers.get("sec-fetch-dest")
  if (destination && destination !== "document" && destination !== "iframe") return notFound()
  return new Response(event.req.method === "GET" ? (runtimeDir ? RUNNER_HTML : UNAVAILABLE_HTML) : null, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // Top level in every browser, and framed in Firefox and Safari, whose viewer is isolated itself.
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "cross-origin",
      // Framed in Chromium, whose viewer stays as it is.
      "Document-Isolation-Policy": "isolate-and-require-corp",
      "Referrer-Policy": "no-referrer",
      ...noindex,
    },
  })
}

type RuntimeHeaders = Record<string, Record<string, string>>
let headersRead: Promise<RuntimeHeaders | null> | undefined

/** The runner's script and Vivari's files, written at build time beside the public files with their headers. */
async function runtimeFile(event: H3Event, pathname: string): Promise<Response | null> {
  const dir = runtimeDir
  if (!dir) return null
  const read = (path: string) => {
    const assets = event.req.runtime?.cloudflare?.env?.ASSETS as { fetch: typeof fetch } | undefined
    if (!assets) return readFile(join(dir(), path)).catch(() => null)
    return assets
      .fetch(new URL(path, event.url))
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .then((body) => body && new Uint8Array(body))
  }
  headersRead ??= read(`${SERVER_APP_BASE}headers.json`).then((body) =>
    body ? (JSON.parse(new TextDecoder().decode(body)) as RuntimeHeaders) : null,
  )
  const headers = (await headersRead)?.[pathname]
  const body = headers && (await read(pathname))
  return body ? new Response(event.req.method === "GET" ? body : null, { headers: { ...headers, ...noindex } }) : null
}

const PAGE_HEAD = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>App</title><style>
:root { color-scheme: light dark; font: 14px/1.5 system-ui, sans-serif; color: CanvasText; background: Canvas }
html, body { height: 100%; margin: 0 }
#app { display: block; width: 100%; height: 100%; border: 0 }
#status { box-sizing: border-box; display: grid; place-content: center; justify-items: center; gap: 12px; height: 100%; padding: 24px; text-align: center }
#status p { margin: 0; max-width: 36em; color: color-mix(in oklab, CanvasText 70%, Canvas) }
#status pre { box-sizing: border-box; width: min(100%, 720px); max-height: 50vh; overflow: auto; margin: 0; padding: 12px; border-radius: 8px; text-align: start; font: 12px/1.5 ui-monospace, monospace; white-space: pre-wrap; background: color-mix(in oklab, CanvasText 6%, Canvas) }
#status button { font: inherit; font-weight: 500; padding: 6px 12px; border-radius: 6px; border: 1px solid color-mix(in oklab, CanvasText 20%, Canvas); background: Canvas; color: CanvasText; cursor: pointer }
#status button:hover { background: color-mix(in oklab, CanvasText 6%, Canvas) }
@media (pointer: coarse) { #status button { min-height: 44px; padding-inline: 20px } }
.spinner { width: 20px; height: 20px; border-radius: 50%; border: 2px solid color-mix(in oklab, CanvasText 15%, Canvas); border-top-color: CanvasText; animation: spin 0.8s linear infinite }
@keyframes spin { to { transform: rotate(1turn) } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s } }
[hidden] { display: none !important }
</style></head><body>`
const RUNNER_HTML = `${PAGE_HEAD}<main id="status" data-state="starting" aria-live="polite"><div class="spinner"></div><p>Starting the app's server…</p></main><iframe id="app" title="App" hidden></iframe><script type="module" src="${SERVER_APP_BASE}runner.js"></script></body></html>`
const UNAVAILABLE_HTML = `${PAGE_HEAD}<main id="status" data-state="unavailable"><p>This Drop can't run server apps on the host it's deployed to.</p></main></body></html>`
