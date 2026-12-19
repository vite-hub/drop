import { defineHandler, HTTPError } from "vite-hub/server"
import DROP_MARK from "../../../shared/drop-mark.svg?raw"
import { FAVICON_HOST, siteIcon } from "../../utils/favicons"

export default defineHandler(async (event) => {
  const host = decodeURIComponent(event.context.params?.host ?? "")
    .toLowerCase()
    .replace(/:\d{1,5}$/, "")
  if (!FAVICON_HOST.test(host)) throw new HTTPError({ status: 400, statusText: "Not a host name." })
  // The favicon services hand back Drop's opaque home-screen tile, a dark square inside a link's round white chip.
  const own = host === event.url.hostname
  const icon = own ? null : await siteIcon(host)
  const bytes = icon ? Uint8Array.from(atob(icon.body), (char) => char.charCodeAt(0)) : DROP_MARK
  return new Response(bytes, {
    headers: {
      "Content-Type": icon?.type ?? "image/svg+xml",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  })
})
