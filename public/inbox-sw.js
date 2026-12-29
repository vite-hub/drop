const asset = new URL(self.location.href).searchParams.get("reader")
const version = "inbox-reader:" + asset
const reader = "/inbox-offline-reader.js"
const SLOW = 3000
const late = new Set()

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      if (!/^\/_drop-ui\/[\w.-]+\.js$/.test(asset)) throw new Error("Invalid Inbox reader")
      const response = await fetch(asset, { credentials: "omit", redirect: "error" })
      if (!response.ok || !response.headers.get("content-type")?.includes("javascript"))
        throw new Error("Missing Inbox reader")
      const cache = await caches.open(version)
      await cache.put(reader, response)
    })(),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("inbox-reader:") && key !== version) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  if (url.pathname === reader && request.destination === "script") {
    event.respondWith(caches.match(reader, { cacheName: version }))
    return
  }
  if (request.mode !== "navigate" || url.pathname !== "/inbox") return
  for (const reply of late) {
    if (reply.url !== request.url) continue
    // A navigation without a client ID needs its own answer. Don't start another slow retry.
    if (!event.clientId) return event.respondWith(fetch(request).catch(offlinePage))
    if (reply.id !== event.clientId) continue
    late.delete(reply)
    event.respondWith(reply.response)
    return
  }
  let offline = false
  const response = fetch(request)
  const slow = new Promise((_, reject) => setTimeout(reject, SLOW))
  event.respondWith(
    Promise.race([response, slow]).catch(() => {
      offline = true
      return offlinePage()
    }),
  )
  const openLate = async () => {
    let reply
    try {
      const answer = await response
      const client = offline && (await self.clients.get(event.resultingClientId))
      if (!client) return
      reply = { id: client.id, url: request.url, response: answer }
      late.add(reply)
      await client.navigate(request.url)
    } catch {
      // The offline page stays open with its own link to try again.
    } finally {
      late.delete(reply)
    }
  }
  event.waitUntil(openLate())
})

function offlinePage() {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Inbox · Offline</title>
    <style>body{color-scheme:light dark;background:Canvas;color:CanvasText;font:1rem/1.5 system-ui;margin:auto;max-width:42rem;padding:1rem}summary{cursor:pointer;font-weight:600;padding-block:1rem}details{border-bottom:1px solid GrayText}details[open]{content-visibility:auto;contain-intrinsic-block-size:auto 14rem}p{white-space:pre-wrap;overflow-wrap:anywhere}</style>
    <h1>Inbox</h1><p id="status">Offline. Reconnect to load Inbox.</p><main></main><a href="/inbox">Try again</a>
    <script src="/inbox-offline-reader.js"></script></html>`,
    {
      headers: {
        "Content-Type": "text/html;charset=UTF-8",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "Cache-Control": "no-store",
      },
    },
  )
}
