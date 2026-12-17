const VIEWER_ONLY = new Set(["host", "page", "frame-request"])

type Ends = { viewer: unknown; viewerOrigin: string; app: unknown; appOrigin: string }
type Message = { __drop: true; type: string; [key: string]: unknown }
export type Relayed = { to: "app" | "viewer"; message: Message } | { open: string } | null

export function relay(
  { source, origin, data }: { source: unknown; origin: string; data: unknown },
  ends: Ends,
): Relayed {
  // SAFETY: each field is checked before it is used.
  const message = data as Partial<Message> | null
  if (!source || typeof message !== "object" || message?.__drop !== true || typeof message.type !== "string")
    return null
  // SAFETY: the guard above checked the marker and a string type, the two fields every branch below reads.
  const typed = message as Message
  if (source === ends.app && origin === ends.appOrigin)
    return VIEWER_ONLY.has(typed.type) ? null : { to: "viewer", message: typed }
  if (source !== ends.viewer || origin !== ends.viewerOrigin || "grant" in typed) return null
  if (typed.type !== "open") return { to: "app", message: typed }
  return typeof typed.path === "string" && typed.path.startsWith("/") ? { open: typed.path } : null
}

export function appUrl(path: string, preview: string): string | null {
  const base = new URL("./", preview)
  const url = new URL(path.replace(/^\/+/, ""), base)
  return url.origin === base.origin && url.pathname.startsWith(base.pathname) ? url.href : null
}
