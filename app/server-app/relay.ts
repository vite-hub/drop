// What the runner passes between the viewer that frames it and the app's frame, so a server app's pages take comments
// as an app's pages do. The app's code runs on the runner's origin and is not trusted: the viewer accepts from it only
// what it accepts from an app's page, and nothing that carries the grant reaches it.

/** What an app's own Drop page asks the viewer for, with the grant. A server app's pages have no business asking. */
const VIEWER_ONLY = new Set(["host", "page", "frame-request"])

type Ends = { viewer: unknown; viewerOrigin: string; app: unknown; appOrigin: string }
type Message = { __drop: true; type: string; [key: string]: unknown }
export type Relayed = { to: "app" | "viewer"; message: Message } | { open: string } | null

/** Where a message that reached the runner goes: to the app, to the viewer, an `open` of a page, or nowhere. */
export function relay(
  { source, origin, data }: { source: unknown; origin: string; data: unknown },
  ends: Ends,
): Relayed {
  const message = data as Partial<Message> | null
  if (!source || typeof message !== "object" || message?.__drop !== true || typeof message.type !== "string")
    return null
  const typed = message as Message
  if (source === ends.app && origin === ends.appOrigin)
    return VIEWER_ONLY.has(typed.type) ? null : { to: "viewer", message: typed }
  if (source !== ends.viewer || origin !== ends.viewerOrigin || "grant" in typed) return null
  if (typed.type !== "open") return { to: "app", message: typed }
  return typeof typed.path === "string" && typed.path.startsWith("/") ? { open: typed.path } : null
}

/** The address of `path`, a path inside the app, under the preview's address, or null if it would leave it. */
export function appUrl(path: string, preview: string): string | null {
  const base = new URL("./", preview)
  const url = new URL(path.replace(/^\/+/, ""), base)
  return url.origin === base.origin && url.pathname.startsWith(base.pathname) ? url.href : null
}
