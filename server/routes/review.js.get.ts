import { defineHandler } from "vite-hub/server"
import { REVIEW_SCRIPT } from "#shared/review-script"
import { cachedTextResponse, contentEtag } from "../utils/http-cache"

let etag: string | undefined

export default defineHandler((event) =>
  cachedTextResponse(event, REVIEW_SCRIPT, (etag ??= contentEtag(REVIEW_SCRIPT)), {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
  }),
)
