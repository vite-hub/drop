import { defineHandler } from "vite-hub/server"

export default defineHandler(async (event) => {
  const { appLaunchPage, FRAME_HOST_HTML, SERVER_APP_BASE, contentHost } = await import("../utils/content-origin")
  const host = contentHost(event)
  if (!host) {
    // The runner and Vivari's files are built beside the public files but belong to server apps' origins.
    if (event.url.pathname.startsWith(SERVER_APP_BASE)) return new Response("Not found", { status: 404 })
    return
  }
  if (host === "server") {
    const { serveServerAppHost } = await import("../utils/server-app")
    return serveServerAppHost(event)
  }
  if (host === "stray" || /^\/(?:api\/)?_vitehub(?:\/|$)/.test(event.url.pathname))
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    })
  const destination = event.req.headers.get("sec-fetch-dest")
  const read = ["GET", "HEAD"].includes(event.req.method)
  if (host === "launch") {
    const mode = event.url.pathname.slice(1)
    if (event.req.method !== "GET" || (mode !== "app" && mode !== "isolated"))
      return new Response("Not found", { status: 404 })
    return new Response(appLaunchPage(event, mode), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "frame-ancestors 'none'",
      },
    })
  }
  if (
    host !== "content" &&
    event.req.method === "POST" &&
    event.url.pathname === "/" &&
    event.url.search === "?__drop_open"
  ) {
    const { redeemAppGrant } = await import("../utils/app-files")
    return (await redeemAppGrant(event, host)) ?? new Response("Not found", { status: 404 })
  }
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
