import type { H3Event, HTTPError } from "vite-hub/server"

export const UNFINISHED_UPLOAD =
  "Drop couldn't finish this upload. Try again; if the upload URL no longer works, call publish for a new one."

export default function uploadError(error: HTTPError, event: H3Event) {
  if (!event.url.pathname.startsWith("/api/uploads/")) return
  const status = error.status >= 400 && error.status <= 599 ? error.status : 500
  const message = error.unhandled || !error.message ? UNFINISHED_UPLOAD : error.message
  return new Response(`${JSON.stringify({ error: message })}\n`, {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  })
}
