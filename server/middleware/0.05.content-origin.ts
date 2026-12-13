import { defineHandler } from "vite-hub/server"

export default defineHandler(async (event) => {
  const { APP_LAUNCH_HTML, FRAME_HOST_HTML, contentHost } = await import("../utils/content-origin")
  const host = contentHost(event)
  if (!host) return
  if (host === "stray" || /^\/(?:api\/)?_vitehub(?:\/|$)/.test(event.url.pathname))
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    })
  const destination = event.req.headers.get("sec-fetch-dest")
  const read = ["GET", "HEAD"].includes(event.req.method)
  if (
    host !== "content" &&
    event.req.method === "GET" &&
    event.url.pathname === "/" &&
    event.url.search === "?__drop_open"
  )
    return new Response(APP_LAUNCH_HTML, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    })
  const page =
    host === "content" &&
    read &&
    !event.req.headers.has("x-drop-read") &&
    (!destination || destination === "iframe" || destination === "document")
  if (read && !page) {
    const { serveAppFile } = await import("../utils/app-files")
    const file = await serveAppFile(event, Date.now(), host === "content" ? undefined : host)
    if (file) {
      if (host === "isolated") {
        file.headers.set("Cross-Origin-Opener-Policy", "same-origin")
        file.headers.set("Cross-Origin-Embedder-Policy", "require-corp")
        file.headers.set("Cross-Origin-Resource-Policy", "same-origin")
      }
      return file
    }
  }
  return new Response(page && event.req.method === "GET" ? FRAME_HOST_HTML : page ? null : "Not found", {
    status: page ? 200 : 404,
    headers: {
      "Content-Type": page ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
      "Cache-Control": page ? "public, max-age=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  })
})
