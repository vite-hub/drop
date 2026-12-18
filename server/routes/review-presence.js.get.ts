import { defineHandler } from "vite-hub/server"
import { default as PRESENCE_CLIENT } from "@vite-hub/realtime/client/browser.js?raw"
import { cachedTextResponse, contentEtag } from "../utils/http-cache"

let etag: string | undefined

export default defineHandler((event) =>
  cachedTextResponse(event, PRESENCE_CLIENT, (etag ??= contentEtag(PRESENCE_CLIENT)), {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
  }),
)
