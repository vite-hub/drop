import { browser } from "wxt/browser"
import {
  REVIEW_HOST_VERSION,
  type HostFile,
  type ReviewHostReply,
  type ReviewHostRequest,
  type ReviewDestination,
} from "../../../shared/review-host"
import { siteAddress } from "../../../shared/review"
import { fromBase64 } from "../../../shared/utils/bytes"
import { dropFor } from "./destinations"
import { blocked, type Policy } from "./injection"
import {
  ENDED,
  forgetSession,
  indexed,
  lastIndex,
  NOTES_TARGET,
  reviewFetch,
  reviewSession,
  sessionEnded,
  siteIndex,
  siteTargets,
  type HostReply,
} from "./notes"
import { linked, requireLink } from "./oauth"
import { local } from "./storage"

export interface HostSender {
  url: URL
  origin: string
  tabId: number
  windowId: number
}

export type PillStart =
  | (ReviewDestination & { collapsed?: true; commentError?: string; pages?: { only: boolean; paths: string[] } })
  | { blocked: true }
export type Binding = Pick<ReviewDestination, "drop" | "connection">
const HTTP_COMMENT_ERROR = "Comments need HTTPS, or HTTP on localhost. You can still measure and highlight here."

const METHODS = new Set(["GET", "POST", "PATCH"])

const answer = (status: number, body: unknown): HostReply => ({
  status,
  type: "application/json",
  text: JSON.stringify(body),
})

async function reviewIndex(drop: string, connection: string) {
  try {
    return await siteIndex({ expected: connection })
  } catch {
    return lastIndex(drop, connection)
  }
}

async function reachable(origin: string, drop: string, connection: string) {
  return indexed(await reviewIndex(drop, connection), origin)
}

export async function start(
  origin: string,
  policy: Policy,
  { collapsed = false, drop = policy.drop } = {},
): Promise<PillStart> {
  if (blocked(origin, policy)) return { blocked: true }
  const folded = collapsed ? { collapsed: true as const } : {}
  return { ...(await destination(origin, drop)), ...folded }
}

async function destination(origin: string, drop: string): Promise<ReviewDestination & { commentError?: string }> {
  const link = await linked(drop)
  const connection = link?.id ?? null
  if (!siteAddress(origin)) return { drop, connection, targets: [], commentError: HTTP_COMMENT_ERROR }
  if (!connection) return { drop, connection, targets: [NOTES_TARGET] }
  const index = await reviewIndex(drop, connection)
  const capabilities = index?.wholePageComments ? { wholePageComments: true as const } : {}
  if (!indexed(index, origin)) return { drop, connection, targets: [NOTES_TARGET], ...capabilities }
  const targets = await siteTargets(origin, connection).catch(() => [NOTES_TARGET])
  const target = (await local.get("picked"))?.[origin]
  return {
    drop,
    connection,
    targets,
    ...capabilities,
    ...(target && targets.some((item) => item.id === target) ? { target } : {}),
  }
}

function form(data: unknown, files: HostFile[]) {
  const body = new FormData()
  body.append("data", JSON.stringify(data))
  for (const file of files) body.append(file.field, new Blob([fromBase64(file.base64)], { type: file.type }), file.name)
  return body
}

async function capture({ tabId, windowId }: HostSender) {
  const tab = await browser.tabs.get(tabId)
  if (!tab.active) throw new Error("Show this tab to take its screenshot.")
  return { dataUrl: await browser.tabs.captureVisibleTab(windowId, { format: "png" }) }
}

const DROP_WINDOW = { "copy-link": "copy", "copy-prompt": "prompt" } as const

async function openInDrop(
  origin: string,
  { target, what, path, comment, reply }: Extract<ReviewHostRequest, { type: "open" }>,
  expected: string,
) {
  const held = await reviewSession(origin, target, { expected })
  const link = await requireLink(expected)
  if (!held) throw new Error("Connect to Drop first.")
  const url = new URL("/review/open", link.drop)
  url.hash = encodeURIComponent(held.token)
  if (what === "share") url.search = "share=1"
  if (what === "copy-link" || what === "copy-prompt") url.search = DROP_WINDOW[what]
  if (what !== "copy-prompt" && path && path !== "/") url.searchParams.set("path", path)
  if (comment) {
    url.searchParams.set("comment", String(comment))
    if (reply) url.searchParams.set("reply", reply)
  }
  if (what === "review" || what === "share") await browser.tabs.create({ url: url.href })
  else await browser.windows.create({ url: url.href, type: "popup", width: 420, height: 360 })
  return { opened: true }
}

type Reply = ReviewHostReply[keyof ReviewHostReply]

export async function host(request: ReviewHostRequest, from: HostSender, binding: Binding): Promise<Reply> {
  if (
    request?.v !== REVIEW_HOST_VERSION ||
    typeof request.target !== "string" ||
    !binding ||
    typeof binding.drop !== "string" ||
    (binding.connection !== null && typeof binding.connection !== "string")
  )
    throw new Error("Drop's toolbar and the extension don't match. Reload the page.")
  const { origin } = from
  const { target } = request
  if (request.type === "capture") return capture(from)
  if (!siteAddress(origin)) throw new Error(HTTP_COMMENT_ERROR)
  const link = await linked(await dropFor(from.url))
  const matches = link && link.id === binding.connection && link.drop === binding.drop
  if (request.type === "connect") {
    if (!link) {
      await browser.tabs.create({ url: `${browser.runtime.getURL("/welcome.html")}?back=${from.tabId}` })
      throw new Error("Connect to Drop in the tab that opened, then press Send again.")
    }
    const firstLink = binding.connection === null && binding.drop === link.drop && target === NOTES_TARGET.id
    if (!matches && !firstLink) {
      if (!request.changeDestination)
        throw new Error("Your Drop connection changed. Start a new comment to connect again.")
      return { destination: await destination(origin, link.drop) }
    }
    const held = await reviewSession(origin, target, { create: target === NOTES_TARGET.id, expected: link.id })
    if (!held) throw new Error("Drop didn't connect.")
    if (matches) return held.reply
    const index = await reviewIndex(link.drop, link.id)
    return {
      destination: {
        drop: link.drop,
        connection: link.id,
        targets: [NOTES_TARGET],
        ...(index?.wholePageComments ? { wholePageComments: true } : {}),
      },
      session: held.reply,
    }
  }
  if (!matches) {
    if (request.type === "session") return null
    if (request.type === "open") return { opened: false }
    return ENDED
  }
  try {
    return await boundHost(request, origin, link.drop, link.id)
  } catch (error) {
    if (!sessionEnded(error)) throw error
    if (request.type === "session") return null
    if (request.type === "open") return { opened: false }
    return ENDED
  }
}

async function boundHost(
  request: Exclude<ReviewHostRequest, { type: "capture" | "connect" }>,
  origin: string,
  drop: string,
  expected: string,
): Promise<Reply> {
  const { target } = request
  switch (request.type) {
    case "session": {
      if (request.clear) {
        await forgetSession(origin, target, undefined, expected)
        return null
      }
      if (!(await reachable(origin, drop, expected))) return null
      return (await reviewSession(origin, target, { expected }))?.reply ?? null
    }
    case "list":
      return reviewFetch(
        origin,
        target,
        `/api/review/comments${request.refresh ? "/refresh" : ""}?page=${encodeURIComponent(request.page)}`,
        { method: request.refresh ? "POST" : "GET" },
        expected,
      )
    case "call": {
      if (!METHODS.has(request.method)) throw new Error("That request isn't part of the review API.")
      const { json } = request
      return reviewFetch(
        origin,
        target,
        request.path,
        {
          method: request.method,
          mutation: request.method !== "GET" && !request.path.startsWith("/api/review/prompt/refresh?"),
          ...(json === undefined ? {} : { body: () => JSON.stringify(json), type: "application/json" }),
        },
        expected,
      )
    }
    case "upload": {
      const { data, files } = request
      return reviewFetch(
        origin,
        target,
        request.path,
        { method: "POST", mutation: true, body: () => form(data, files) },
        expected,
      )
    }
    case "presence":
      if (target === NOTES_TARGET.id) return answer(404, { message: "Notes are private: nobody else is here." })
      return reviewFetch(origin, target, "/api/review/presence", { method: "POST" }, expected)
    case "open":
      return openInDrop(origin, request, expected)
  }
}
