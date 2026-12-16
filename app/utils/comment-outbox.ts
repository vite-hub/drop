import { highlightedScreenshot } from "#shared/review-image"
import { MAX_FILE_BYTES } from "#shared/schemas"
import type { FieldValues } from "#shared/comment-fields"
import { indexCommentsOutbox } from "vite-hub/comments/client"
import type { CommentDelivery, CommentsOutboxEntry, CommentsTransport, CommentThread } from "vite-hub/comments/client"
import type { CommentInput } from "#shared/schemas"
import type { CommentAttachment, CommentReply, DropComment } from "#shared/types"
import * as v from "valibot"

export type CommentPlace = Omit<CommentInput, "body" | "mentions">

export interface SiteCommentPlace {
  page: string
  build?: DropComment["build"]
  ox: number
  oy: number
  ow: number
  oh: number
  viewport: { width: number; height: number }
  selector?: string
  label?: string
  imageKey?: string
  spot?: { x: number; y: number }
  fields?: FieldValues
  environment?: {
    viewport: { width: number; height: number }
    devicePixelRatio: number
    userAgent: string
    buildMeta?: string
  }
}

type Target =
  | { route: "comment"; drop: string; v?: number; version: number; place: CommentPlace }
  | { route: "review"; drop: string; version: number; origin: string; place: SiteCommentPlace }

export function targetMetadata(target: Target) {
  const { route, drop, version } = target
  return {
    route,
    drop,
    version,
    ...(target.route === "comment" && target.v ? { v: target.v } : {}),
    ...(target.route === "review" ? { origin: target.origin } : {}),
    place: JSON.stringify(target.place),
  }
}

const TargetMetadataSchema = v.object({
  route: v.optional(v.string()),
  drop: v.string(),
  version: v.optional(v.number(), 0),
  v: v.optional(v.number()),
  origin: v.optional(v.string()),
  place: v.string(),
})

function targetOf(metadata: Record<string, unknown> | undefined): Target | undefined {
  const parsed = v.safeParse(TargetMetadataSchema, metadata)
  if (!parsed.success) return undefined
  const { route, drop, version, v: at, origin } = parsed.output
  // doctor-disable-next-line typescript/boundaries/no-unvalidated-deserialization -- the JSON targetMetadata wrote in this browser's own outbox
  // SAFETY: `place` is the JSON targetMetadata wrote from a CommentPlace or a SiteCommentPlace, by `route`.
  const place = JSON.parse(parsed.output.place) as CommentPlace & SiteCommentPlace
  if (route === "review" && origin !== undefined) return { route: "review", drop, version, origin, place }
  return { route: "comment", drop, version, ...(at ? { v: at } : {}), place }
}

export const dropOf = (entry: CommentsOutboxEntry) =>
  entry.kind === "create" ? targetOf(entry.input.metadata)?.drop : entry.subject?.id

function withImages(data: Record<string, unknown>, files: readonly Blob[]) {
  if (!files.length) return data
  const form = new FormData()
  form.append("data", JSON.stringify(data))
  for (const file of files) form.append("image", file, file instanceof File && file.name ? file.name : "image")
  return form
}

const field = (error: unknown, name: string): unknown =>
  error instanceof Object ? Reflect.get(error, name) : undefined
const answerOf = (error: unknown) => {
  const response = field(error, "response")
  return response instanceof Response ? response : undefined
}

const StatusSchema = v.pipe(v.number(), v.integer(), v.minValue(1))

export function statusOf(error: unknown) {
  const status = field(error, "status") ?? field(error, "statusCode") ?? answerOf(error)?.status
  return v.is(StatusSchema, status) ? status : undefined
}

function refusal(error: unknown) {
  const status = statusOf(error)
  const seconds = Number(answerOf(error)?.headers.get("retry-after") ?? Number.NaN)
  return Object.assign(new Error(errorText(error, "Couldn't send it. It waits and tries again.")), {
    ...(status ? { status } : {}),
    ...(Number.isFinite(seconds) && seconds >= 0 ? { retryAfter: seconds * 1000 } : {}),
    cause: error,
  })
}

export const GUEST_ACCOUNT = "guest"

interface DropTransportHost {
  fetch: typeof $fetch
  as?: string
  created: (requestId: string, drop: string, comment: DropComment | null, threadId: string) => void | Promise<void>
  replied: (requestId: string, drop: string | undefined, threadId: string, reply: CommentReply) => void
  refused: (error: unknown) => void
  held?: boolean
}

const unused = () => Promise.reject(new Error("Drop's outbox only sends new comments and replies."))

export function dropTransport(host: DropTransportHost): CommentsTransport {
  const as = host.as ? { as: host.as } : {}
  const send = async <T>(request: () => Promise<T>) => {
    if (host.held) throw Object.assign(new Error("Sign in again to send it."), { status: 401 })
    try {
      return await request()
    } catch (error) {
      host.refused(error)
      throw refusal(error)
    }
  }
  return {
    supportsAttachments: false,
    list: async () => [],
    get: async () => null,
    async create(input) {
      const target = targetOf(input.metadata)
      const requestId = input.requestId
      if (!target || !requestId)
        throw Object.assign(new Error("This comment lost where it goes. Copy its words and write it again."), {
          status: 400,
        })
      const files = input.files ?? []
      if (target.route === "review") {
        const [screenshot, ...images] = files
        const form = new FormData()
        form.append("data", JSON.stringify({ ...target.place, body: input.body, requestId, ...as }))
        if (screenshot) {
          form.append("screenshot", screenshot, "screenshot")
          const marked = await markedScreenshot(screenshot, target.place)
          if (marked) form.append("marked", marked, "screenshot-marked")
        }
        for (const file of images) form.append("image", file, file instanceof File && file.name ? file.name : "image")
        const { n, id } = await send(() =>
          host.fetch<{ n: number; id: string }>(`/api/drops/${target.drop}/review`, {
            method: "POST",
            query: { origin: target.origin },
            body: form,
          }),
        )
        await host.created(requestId, target.drop, null, id)
        return {
          id,
          scope: "",
          n,
          subject: input.subject,
          anchor: input.anchor,
          status: "open",
          author: { id: "" },
          messages: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          requestId,
        } satisfies CommentThread
      }
      const comment = await send(() =>
        host.fetch<DropComment>(`/api/drops/${target.drop}/comments`, {
          method: "POST",
          query: target.v ? { v: target.v } : {},
          body: withImages(
            { ...target.place, body: input.body, mentions: input.mentions ?? [], requestId, ...as },
            files,
          ),
        }),
      )
      const landed = { ...comment, requestId }
      await host.created(requestId, target.drop, landed, landed.id)
      return { ...toThread(landed, input.subject), requestId }
    },
    async reply(input) {
      const requestId = input.requestId ?? ""
      const reply = await send(() =>
        host.fetch<CommentReply>(`/api/comments/${input.threadId}/replies`, {
          method: "POST",
          body: withImages({ body: input.body, mentions: input.mentions ?? [], requestId, ...as }, input.files ?? []),
        }),
      )
      host.replied(requestId, input.subject?.id, input.threadId, { ...reply, requestId })
      return toThread(
        { ...emptyComment(input.threadId), replies: [{ ...reply, requestId }] },
        input.subject ?? { kind: "drop", id: "" },
      )
    },
    edit: unused,
    delete: unused,
    resolve: unused,
    reopen: unused,
    users: async () => [],
  }
}

async function markedScreenshot(screenshot: Blob, box: SiteCommentPlace) {
  try {
    const marked = await highlightedScreenshot(await createImageBitmap(screenshot), box, {
      type: "image/webp",
      quality: 0.85,
    })
    return marked.size <= MAX_FILE_BYTES ? marked : null
  } catch {
    return null
  }
}

function emptyComment(id: string): DropComment {
  return {
    id,
    messageId: id,
    updatedAt: 0,
    n: 0,
    kind: "page",
    selector: "",
    ox: 0,
    oy: 0,
    ow: 0,
    oh: 0,
    quote: null,
    suggestion: null,
    at: null,
    pdfPage: null,
    ink: null,
    label: null,
    page: null,
    body: "",
    authorId: "",
    authorName: "",
    authorImage: null,
    agent: null,
    mentions: [],
    resolved: false,
    resolvedAt: null,
    resolvedBy: null,
    createdAt: 0,
    editedAt: null,
    version: 0,
    mine: false,
    replies: [],
    attachments: [],
    people: [],
  }
}

export const entryDelivery = (entry: CommentsOutboxEntry): CommentDelivery => ({
  status: entry.status === "failed" ? "failed" : "pending",
  requestId: entry.requestId,
  files: entry.files,
  ...(entry.error ? { error: entry.error } : {}),
})

interface OutboxView {
  drop: string
  author: (account: string) => { name?: string | null; image?: string | null } | undefined
  accepted: ReadonlyMap<string, string>
  replyIds?: ReadonlyMap<string, string>
  fileUrl?: (key: string, file: Blob) => string
}

export const LOCAL_ATTACHMENT = "local:"

function localAttachments(entry: CommentsOutboxEntry, view: OutboxView, screenshotFirst = false): CommentAttachment[] {
  const { fileUrl } = view
  if (!fileUrl) return []
  return entry.files.map((file, index) => ({
    id: `${LOCAL_ATTACHMENT}${fileKey(entry, index)}`,
    filename:
      file instanceof File && file.name ? file.name : screenshotFirst && index === 0 ? "screenshot.png" : "image",
    contentType: file.type,
    size: file.size,
    url: fileUrl(fileKey(entry, index), file),
  }))
}

const fileKey = (entry: CommentsOutboxEntry, index: number) => `${entry.id}:${index}`

export const fileKeys = (entries: readonly CommentsOutboxEntry[]) =>
  entries.flatMap((entry) => entry.files.map((_, index) => fileKey(entry, index)))

export function fileUrls() {
  const urls = new Map<string, string>()
  const keep = (keys: Iterable<string>) => {
    const kept = new Set(keys)
    for (const [key, url] of urls)
      if (!kept.has(key)) {
        URL.revokeObjectURL(url)
        urls.delete(key)
      }
  }
  return {
    urlOf(key: string, file: Blob) {
      let url = urls.get(key)
      if (!url) urls.set(key, (url = URL.createObjectURL(file)))
      return url
    },
    keep,
    clear: () => keep([]),
  }
}

function outboxOf(server: readonly DropComment[], entries: readonly CommentsOutboxEntry[], view: OutboxView) {
  const mine = entries.filter((entry) => dropOf(entry) === view.drop)
  const landed = new Map(view.accepted)
  for (const comment of server) {
    if (comment.requestId) landed.set(comment.requestId, comment.id)
    for (const reply of comment.replies) if (reply.requestId) landed.set(reply.requestId, comment.id)
  }
  return indexCommentsOutbox(mine, { accepted: (entry) => landed.get(entry.requestId), replyIds: view.replyIds })
}

export function waitingReplies(
  server: readonly DropComment[],
  entries: readonly CommentsOutboxEntry[],
  view: OutboxView,
) {
  const { replies } = outboxOf(server, entries, view)
  return [...replies].flatMap(([thread, waiting]) => waiting.map(({ entry }) => [thread, entry.requestId] as const))
}

export function landedId(id: string, requestId: string | undefined, listed: readonly DropComment[]) {
  if (!requestId || listed.some((comment) => comment.id === id)) return undefined
  return listed.find((comment) => comment.requestId === requestId)?.id
}

export function withOutbox(server: DropComment[], entries: readonly CommentsOutboxEntry[], view: OutboxView) {
  const { creates, replies } = outboxOf(server, entries, view)
  if (!creates.length && !replies.size) return server
  const withReplies = (comment: DropComment) => {
    const waiting = replies.get(comment.id)
    if (!waiting) return comment
    const stored = new Set(comment.replies.map((reply) => reply.id))
    const added = waiting.flatMap(({ entry, messageId }) =>
      messageId && stored.has(messageId) ? [] : [pendingReply(entry, view, messageId)],
    )
    return added.length ? { ...comment, replies: [...comment.replies, ...added] } : comment
  }
  const pending = creates.flatMap((entry) => {
    const target = targetOf(entry.input.metadata)
    return target ? [withReplies(pendingComment(entry, target, view))] : []
  })
  return [...server.map(withReplies), ...pending]
}

function pendingReply(entry: CommentsOutboxEntry, view: OutboxView, id = entry.id): CommentReply {
  const author = view.author(entry.account)
  return {
    id,
    body: entry.input.body,
    authorId: entry.account,
    authorName: author?.name ?? "Guest",
    authorImage: author?.image ?? null,
    agent: null,
    mentions: entry.input.mentions ?? [],
    createdAt: entry.createdAt,
    editedAt: null,
    mine: true,
    attachments: localAttachments(entry, view),
    requestId: entry.requestId,
    delivery: entryDelivery(entry),
  }
}

function pendingComment(entry: CommentsOutboxEntry, target: Target, view: OutboxView): DropComment {
  const base = { ...emptyComment(entry.id), version: target.version, createdAt: entry.createdAt }
  const author = view.author(entry.account)
  const words = {
    body: entry.input.body,
    authorId: entry.account,
    authorName: author?.name ?? "Guest",
    authorImage: author?.image ?? null,
    mentions: entry.input.mentions ?? [],
    mine: true,
    attachments: localAttachments(entry, view, target.route === "review"),
    requestId: entry.requestId,
    delivery: entryDelivery(entry),
  }
  if (target.route === "review") {
    const { page, ox, oy, ow, oh, selector, label, imageKey } = target.place
    return {
      ...base,
      ...words,
      kind: "area",
      ox,
      oy,
      ow,
      oh,
      page: target.origin + page,
      build: target.place.build,
      imageKey,
      selector: selector ?? base.selector,
      label: selector || null,
      quote: label || null,
    }
  }
  const { place } = target
  return {
    ...base,
    ...words,
    kind: place.kind,
    areaLayout: place.areaLayout,
    imageKey: place.imageKey,
    selector: place.selector,
    ox: place.ox,
    oy: place.oy,
    ow: place.ow,
    oh: place.oh,
    quote: place.quote ?? null,
    quoteContext: place.quoteContext,
    suggestion: place.suggestion ?? null,
    at: place.at ?? null,
    pdfPage: place.pdfPage ?? null,
    ink: place.ink ?? null,
    label: place.label ?? null,
    page: place.page ?? null,
    build: place.build,
  }
}

export function randomId() {
  if (globalThis.isSecureContext) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
