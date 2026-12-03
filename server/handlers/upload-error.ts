import type { H3Event, HTTPError } from "h3"

export const UNFINISHED_UPLOAD = "Drop couldn't finish this upload. Run the same command again."

export default function uploadError(error: HTTPError, event: H3Event) {
  if (!event.url.pathname.startsWith("/api/uploads/")) return
  const status = error.status >= 400 && error.status <= 599 ? error.status : 500
  const message = error.unhandled || !error.message ? UNFINISHED_UPLOAD : error.message
  return new Response(`${JSON.stringify({ error: message })}\n`, {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  })
}
