import type { H3Event } from "vite-hub/server"

const stripWeak = (tag: string) => (tag.startsWith("W/") ? tag.slice(2) : tag)

export function contentEtag(body: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < body.length; i++) {
    const code = body.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193)
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b)
  }
  return `"${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}-${body.length.toString(16)}"`
}

export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false
  const trimmed = ifNoneMatch.trim()
  if (trimmed === "*") return true
  const target = stripWeak(etag)
  return trimmed.split(",").some((part) => stripWeak(part.trim()) === target)
}

export function cachedTextResponse(
  event: H3Event,
  body: string,
  etag: string,
  headers: Record<string, string>,
): Response {
  const responseHeaders = { ...headers, ETag: etag }
  if (etagMatches(event.req.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers: responseHeaders })
  }
  return new Response(event.req.method === "HEAD" ? null : body, { status: 200, headers: responseHeaders })
}
