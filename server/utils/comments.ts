import { commentPosition } from "./drops/comment-anchors"
import { commentAnchor } from "#shared/comment-anchor"
import { and, count, desc, eq, gt, inArray, like, lte, max, or, type SQL, sql } from "drizzle-orm"
import { HTTPError } from "vite-hub/server"
import * as v from "valibot"
import type {
  CommentActor,
  CommentContext,
  CommentMessage,
  CommentSubject,
  CommentThread,
  CommentUser,
  CommentWriter,
} from "vite-hub/comments"
import { declaredAgent, knownAgent } from "#shared/agents"
import type { AgentMetadata } from "#shared/agent"
import type { EmbedPin } from "#shared/frame-messages"
import type { FieldValues } from "#shared/comment-fields"
import { storedChanges } from "#shared/move-changes"
import { hasMention } from "vite-hub/comments/client"
import { decodeInk } from "vite-hub/comments/anchor"
import { countCommentThreads, listCommentThreads, resolveCommentThreads } from "vite-hub/comments/server"
import { ImageKeySchema, ReviewBuildSchema } from "#shared/schemas"
import { commentsSchema } from "vite-hub/comments/database"
import { chunkParameters, db } from "vite-hub/database"
import type { CommentAgent, CommentAttachment, CommentReply, DropComment } from "#shared/types"
import comments, { editing, peopleByIds } from "../comments"
import {
  commentCleanup,
  commentReplySessions,
  commentReplyTargets,
  commentResolutionSessions,
  drops,
  inboxDeliveries,
  member,
  user,
} from "../databases/default/index"
import { nameAgents } from "./agent-mentions"
import { attachmentsUnder, deleteImages, toAttachment } from "./comment-images"
import type { DropRow } from "./drops"
import { teamOf } from "./teams"
import type { Identity } from "./identity"
import { notifyInbox } from "./inbox-notices"
import { afterSave, background } from "./logs"

type Commented = Pick<DropRow, "id" | "kind" | "parentId" | "version"> & {
  ancestors?: Pick<DropRow, "id" | "kind">[]
}

interface CommentList {
  subject: CommentSubject
  shot: boolean
  parents: SQL
}

const scopeOf = (subject: CommentSubject) => `${subject.kind}:${subject.id}`

export const siteCommentList = (site: Pick<DropRow, "id">, shot = false): CommentList => ({
  subject: { kind: "site", id: site.id },
  shot,
  parents: sql`${site.id}`,
})

const ownList = (row: Commented): CommentList =>
  row.kind === "site"
    ? siteCommentList(row)
    : { subject: { kind: "drop", id: row.id }, shot: false, parents: sql`${row.id}` }

async function parentKind(row: Commented & { parentId: string }) {
  const known = row.ancestors?.find((node) => node.id === row.parentId)
  if (known) return known.kind
  const [parent] = await db.select({ kind: drops.kind }).from(drops).where(eq(drops.id, row.parentId)).limit(1)
  return parent?.kind
}

async function commentList(row: Commented): Promise<CommentList> {
  if (row.kind === "image" && row.parentId && (await parentKind({ ...row, parentId: row.parentId })) === "site")
    return siteCommentList({ id: row.parentId }, true)
  return ownList(row)
}

export async function mentionTargets(row: Commented, who: Identity, query: string) {
  const viewer = { ...authorOf(who, who.name), identity: who }
  const [error, people] = await comments.people({ query, user: viewer, subject: (await commentList(row)).subject })
  if (error) throw commentsFailure(error)
  if (query || people.some((person) => person.id === who.userId)) return people
  return [...(await peopleByIds([who.userId])), ...people].slice(0, 20)
}

export async function checkQuestionMentions(
  row: Commented,
  who: Identity,
  body: string,
  ids: string[],
  previous?: Record<string, string> | null,
) {
  const subject = (await commentList(row)).subject
  const viewer = { ...authorOf(who, who.name), identity: who }
  const people = await peopleByIds(ids)
  const names = new Map<string, string>()
  for (const person of people) {
    const old = previous?.[person.id]
    const shared = people.some(
      (other) => other.id !== person.id && other.name?.toLowerCase() === person.name?.toLowerCase(),
    )
    const aliases = shared ? [person.username, old, person.name] : [old, person.name, person.username]
    const name = aliases.find((one) => one && hasMention(body, one))
    if (!name || !(await comments.options.canMention!({ user: viewer, person: { ...person }, subject }))) break
    names.set(person.id, name)
  }
  if (new Set([...names.values()].map((name) => name.toLowerCase())).size !== ids.length)
    throw new HTTPError({ status: 400, message: "Check who you mentioned and include each @name in the message." })
  return Object.fromEntries(names)
}

const CommentMeta = v.object({
  dropId: v.string(),
  kind: v.picklist(["text", "image", "area", "page"]),
  areaLayout: v.optional(v.literal("plain")),
  selector: v.string(),
  ox: v.number(),
  oy: v.number(),
  ow: v.number(),
  oh: v.number(),
  quote: v.nullable(v.string()),
  suggestion: v.optional(v.nullable(v.string()), null),
  at: v.optional(v.nullable(v.number()), null),
  pdfPage: v.optional(v.nullable(v.number()), null),
  ink: v.optional(v.nullable(v.string()), null),
  changes: v.optional(v.nullable(v.string()), null),
  label: v.nullable(v.string()),
  page: v.nullable(v.string()),
  ...ReviewBuildSchema.entries,
  elementImageKey: ImageKeySchema,
  elementX: v.nullable(v.number()),
  elementY: v.nullable(v.number()),
  requestId: v.optional(v.string()),
  requestPending: v.optional(v.boolean()),
  quickReplies: v.optional(v.string()),
  threadedAt: v.optional(v.number()),
})
type CommentMeta = v.InferOutput<typeof CommentMeta>
export type DropThread = CommentThread & { meta: CommentMeta; fields: FieldValues; version: number }

function fieldsOf(metadata: CommentThread["metadata"]): FieldValues {
  const fields: FieldValues = {}
  for (const [key, value] of Object.entries(metadata ?? {}))
    if (
      key.startsWith("field.") &&
      (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    )
      fields[key.slice("field.".length)] = value
  return fields
}

export function dropThread(thread: CommentThread): DropThread | null {
  if (thread.subject.kind !== "drop" && thread.subject.kind !== "site") return null
  const parsed = v.safeParse(CommentMeta, thread.metadata)
  return parsed.success
    ? { ...thread, meta: parsed.output, fields: fieldsOf(thread.metadata), version: thread.revision ?? 1 }
    : null
}

function commentsFailure(error: Error & { code: string }) {
  if (error.code === "COMMENTS_INVALID_INPUT")
    return new HTTPError({ status: 400, statusText: error.message, cause: error })
  return new HTTPError({ status: 503, statusText: "Comments are temporarily unavailable.", cause: error })
}

async function done(pending: Promise<[error: (Error & { code: string }) | undefined, ...unknown[]]>) {
  const [error] = await pending
  if (error) throw commentsFailure(error)
}

export function authorOf(who: Identity | null, name: string, guest: string | null = null): CommentUser {
  const shown = name.trim() || "Guest"
  if (!who) return { id: guest ?? `guest:${crypto.randomUUID()}`, name: shown, guest: true }
  return { id: who.userId, name: shown, ...(who.image && who.image.length <= 2048 ? { image: who.image } : {}) }
}

export const TOO_MANY_COMMENTS = "Too many comments in a minute. Wait a moment and send again."

export function sessionThreadOf(declared?: AgentMetadata) {
  return declared?.session?.thread
}

export function actorOf(who: Identity | null, declared?: AgentMetadata): CommentActor | undefined {
  if (who?.actorKind !== "agent") return undefined
  const client = knownAgent(who.actorName)
  const signedIn = client?.label ?? (who.actorName.trim().slice(0, 80) || "Agent")
  const { label, via } = declaredAgent(signedIn, declared?.harness, declared?.through)
  return {
    id: who.agentTarget ?? client?.key ?? (/^agent:/i.test(signedIn) ? "agent" : signedIn.toLowerCase()),
    name: label,
    ...(via ? { via } : {}),
    ...(declared?.model ? { model: declared.model } : {}),
  }
}

export function agentOf(actor: CommentActor | undefined, thread?: string): CommentAgent | null {
  if (!actor) return null
  const name = actor.name ?? actor.id
  const image = (knownAgent(name) ?? (actor.via ? null : knownAgent(actor.id)))?.logo ?? null
  return {
    name,
    image,
    ...(actor.via ? { via: actor.via } : {}),
    ...(actor.model ? { model: actor.model } : {}),
    ...(thread ? { thread } : {}),
  }
}

export function resolverOf(thread: CommentThread, session?: string): DropComment["resolvedBy"] {
  const by = thread.resolvedBy
  return by ? { id: by.id, name: by.name ?? "Guest", agent: agentOf(thread.resolvedActor, session) } : null
}

export type Reader = string | null
export const readerOf = (who: Identity | null, guest: string | null = null): Reader => who?.userId ?? guest

const isMine = (author: CommentUser, reader: Reader) => reader !== null && author.id === reader
export const wroteThread = (thread: CommentThread, reader: Reader) => isMine(thread.author, reader)
export const wroteMessage = (message: CommentMessage, reader: Reader) => isMine(message.author, reader)

type Attachments = Map<string, CommentAttachment>
const filesOf = (message: CommentMessage | undefined, attachments: Attachments) =>
  (message?.attachments ?? []).flatMap((id) => attachments.get(id) ?? [])

export function commentAttribution(who: Identity | null, declared?: AgentMetadata) {
  const actor = actorOf(who, declared)
  const thread = actor && declared?.session?.thread
  return { actor, ...(thread ? { session: { thread } } : {}) }
}

export function commentWriter(who: Identity | null, declared?: AgentMetadata): CommentWriter {
  return { by: authorOf(who, who?.name ?? "Guest"), ...commentAttribution(who, declared) }
}

export async function commentSessionsFor(threads: CommentThread[], reader: Reader) {
  const resolutions = new Map<string, string>()
  if (reader === null) return { messages: new Map<string, string>(), resolutions }
  const owned = threads.filter((t) => t.resolvedActor && t.resolvedBy?.id === reader)
  const [messages] = await Promise.all([
    messageSessionsFor(
      threads.flatMap((t) => t.messages),
      reader,
    ),
    ...chunkParameters(
      owned.map((t) => t.id),
      { reserved: 1 },
    ).map(async (ids) => {
      const rows = await db
        .select()
        .from(commentResolutionSessions)
        .where(and(eq(commentResolutionSessions.userId, reader), inArray(commentResolutionSessions.threadId, ids)))
      for (const row of rows) resolutions.set(row.threadId + ":" + row.resolvedAt, row.url)
    }),
  ])
  return { messages, resolutions }
}

async function messageSessionsFor(messages: CommentMessage[], reader: Reader) {
  const sessions = new Map<string, string>()
  if (reader === null) return sessions
  const owned = messages.filter((message) => message.actor && !message.author.guest && wroteMessage(message, reader))
  await Promise.all(
    chunkParameters(
      owned.map((message) => message.id),
      { reserved: 1 },
    ).map(async (ids) => {
      const rows = await db
        .select({ id: commentReplySessions.messageId, url: commentReplySessions.url })
        .from(commentReplySessions)
        .where(and(eq(commentReplySessions.userId, reader), inArray(commentReplySessions.messageId, ids)))
      for (const { id, url } of rows) sessions.set(id, url)
    }),
  )
  return sessions
}

export async function savedReplyTarget(messageId: string) {
  const [row] = await db.select().from(commentReplyTargets).where(eq(commentReplyTargets.messageId, messageId))
  return row?.replyTo
}

export async function keepReplyTarget(messageId: string, target: string | undefined) {
  if (target) await db.insert(commentReplyTargets).values({ messageId, replyTo: target }).onConflictDoNothing()
}

export async function startThread(thread: DropThread, createdAt: number) {
  if (thread.meta.threadedAt !== undefined && thread.meta.threadedAt <= createdAt) return
  const threads = commentsSchema.vitehubCommentThreads
  await db
    .update(threads)
    .set({
      metadata: sql`json_set(${threads.metadata}, '$.threadedAt', min(coalesce(json_extract(${threads.metadata}, '$.threadedAt'), ${createdAt}), ${createdAt}))`,
    })
    .where(eq(threads.id, thread.id))
}

async function replyTargetsFor(threads: CommentThread[]) {
  const answered = threads.flatMap((thread) => thread.messages.slice(2).map((message) => message.id))
  const rows = await Promise.all(
    chunkParameters(answered).map((ids) =>
      db.select().from(commentReplyTargets).where(inArray(commentReplyTargets.messageId, ids)),
    ),
  )
  return new Map(rows.flat().map((row) => [row.messageId, row.replyTo]))
}

const toReply = (
  message: CommentMessage,
  reader: Reader,
  attachments: Attachments,
  thread?: string,
  target?: string,
): CommentReply => ({
  id: message.id,
  body: message.body,
  authorId: message.author.id,
  authorName: message.author.name ?? "Guest",
  authorImage: message.author.image ?? null,
  agent: agentOf(message.actor, wroteMessage(message, reader) ? thread : undefined),
  createdAt: message.createdAt,
  editedAt: message.editedAt ?? null,
  mentions: message.mentions,
  ...(message.mentionNames ? { mentionNames: message.mentionNames } : {}),
  mine: isMine(message.author, reader),
  attachments: filesOf(message, attachments),
  ...(target ? { replyTo: target } : {}),
})

export async function replyWithSession(
  message: CommentMessage,
  reader: Reader,
  attachments: Attachments,
  target?: string,
) {
  const sessions = await messageSessionsFor([message], reader)
  return toReply(message, reader, attachments, sessions.get(message.id), target)
}

type Named = Map<string, CommentUser>

export async function mentionedIn(threads: CommentThread[]): Promise<Named> {
  const ids = [...new Set(threads.flatMap((thread) => thread.messages.flatMap((message) => message.mentions)))]
  return new Map((await peopleByIds(ids)).map((person) => [person.id, person]))
}

function commentBox({ anchor, meta }: DropThread) {
  const box = "x" in anchor ? anchor : undefined
  const area = anchor.kind === "area" || anchor.kind === "image" ? anchor : undefined
  return {
    ox: box?.x ?? meta.ox,
    oy: box?.y ?? meta.oy,
    ow: area?.width ?? meta.ow,
    oh: area?.height ?? meta.oh,
  }
}

export async function pdfPins(row: Commented) {
  const threads = await threadsOf(ownList(row), row.version, "recent")
  const pages: Record<number, EmbedPin[]> = {}
  for (const thread of threads.sort((a, b) => a.n - b.n)) {
    const page = thread.meta.pdfPage
    if (page === null) continue
    const { ox, oy, ow, oh } = commentBox(thread)
    const pins = (pages[page] ??= [])
    pins.push({
      n: thread.n,
      x: ox,
      y: oy,
      ...(ow > 0 && oh > 0 ? { w: ow, h: oh } : {}),
      ...(thread.status === "resolved" ? { resolved: true } : {}),
    })
  }
  return pages
}

export function toComment(
  thread: DropThread,
  reader: Reader,
  attachments: Attachments,
  named: Named = new Map(),
  sessions?: Awaited<ReturnType<typeof commentSessionsFor>>,
  targets?: Map<string, string>,
): DropComment {
  const [first, ...replies] = thread.messages
  const { meta, anchor } = thread
  const mine = isMine(thread.author, reader)
  const requestId = mine ? (thread.requestId ?? meta.requestId) : undefined
  return {
    id: thread.id,
    messageId: first?.id ?? thread.id,
    updatedAt: thread.updatedAt,
    n: thread.n,
    kind: meta.kind,
    areaLayout: meta.areaLayout,
    imageKey: anchor.kind === "image" ? anchor.imageKey : undefined,
    selector: anchor.kind === "page" ? meta.selector : anchor.selector,
    ...commentBox(thread),
    quote: anchor.kind === "text" ? anchor.exact : meta.quote,
    ...(anchor.kind === "text" && (anchor.prefix || anchor.suffix)
      ? { quoteContext: { prefix: anchor.prefix, suffix: anchor.suffix } }
      : {}),
    suggestion: meta.suggestion,
    at: meta.at,
    pdfPage: meta.pdfPage,
    ink: decodeInk(meta.ink),
    changes: storedChanges(meta.changes),
    label: meta.label,
    page: meta.page,
    build: meta.pr || meta.commit ? { pr: meta.pr, commit: meta.commit } : undefined,
    ...(Object.keys(thread.fields).length ? { fields: thread.fields } : {}),
    body: first?.body ?? "",
    authorId: thread.author.id,
    authorName: thread.author.name ?? "Guest",
    authorImage: thread.author.image ?? null,
    agent: agentOf(first?.actor ?? thread.actor, mine && first ? sessions?.messages.get(first.id) : undefined),
    mentions: first?.mentions ?? [],
    ...(first?.mentionNames ? { mentionNames: first.mentionNames } : {}),
    resolved: thread.status === "resolved",
    resolvedAt: thread.resolvedAt ?? null,
    resolvedBy: resolverOf(thread, sessions?.resolutions.get(thread.id + ":" + thread.resolvedAt)),
    createdAt: thread.createdAt,
    editedAt: first?.editedAt ?? null,
    version: thread.version,
    mine,
    ...(requestId ? { requestId } : {}),
    ...(meta.quickReplies ? { quickReplies: meta.quickReplies.split(" ") } : {}),
    ...(meta.threadedAt ? { threadedAt: meta.threadedAt } : {}),
    replies: replies.map((reply) =>
      toReply(
        reply,
        reader,
        attachments,
        sessions?.messages.get(reply.id),
        targets?.get(reply.id) === thread.id ? undefined : targets?.get(reply.id),
      ),
    ),
    attachments: filesOf(first, attachments),
    people: [...new Set(thread.messages.flatMap((message) => message.mentions))].flatMap((id) => {
      const person = named.get(id)
      return person
        ? [{ id, name: person.name ?? id, username: person.username, kind: person.kind, image: person.image ?? null }]
        : []
    }),
  }
}

type OneThread = number | { id: string }
export type ThreadSelection = "recent" | "open" | "all" | { onTruncated: () => void } | OneThread

const THREAD_LIMIT = 10_000

async function threadsOf(
  list: CommentList,
  version: number | undefined,
  selection: Exclude<ThreadSelection, OneThread>,
) {
  const query = {
    subject: list.subject,
    ...(selection === "open" ? { status: selection } : {}),
    ...(version === undefined ? {} : { revision: { lte: version } }),
  } as const
  if (selection === "recent") {
    const [error, threads] = await comments.list({ ...query, limit: 500 })
    if (error) throw commentsFailure(error)
    return threads.flatMap((thread) => dropThread(thread) ?? [])
  }
  const [error, result] = await listCommentThreads(comments, query, THREAD_LIMIT)
  if (error) throw commentsFailure(error)
  if (result.more) {
    if (typeof selection === "string")
      throw new HTTPError({ status: 503, statusText: "More than 10,000 comments match; not all could be read" })
    selection.onTruncated()
  }
  return result.threads.flatMap((thread) => dropThread(thread) ?? [])
}

async function imagesOf(list: CommentList): Promise<Attachments> {
  return new Map((await attachmentsUnder(list.parents)).map((file) => [file.id, toAttachment(file)]))
}

async function populatedSubjects(ids: string[]) {
  if (ids.length < 2) return new Set(ids)
  const threads = commentsSchema.vitehubCommentThreads
  const found = await db
    .selectDistinct({ id: threads.subjectId })
    .from(threads)
    .where(
      and(
        inArray(threads.subjectKind, ["drop", "site"]),
        inArray(threads.subjectId, sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`),
      ),
    )
  return new Set(found.map((row) => row.id))
}

export async function visibleThreads(row: Commented, list: CommentList, selection: ThreadSelection) {
  const threads = await storedThreads(row, list, selection)
  const messages = await nameAgents(threads.flatMap((thread) => thread.messages))
  const byId = new Map(messages.map((message) => [message.id, message]))
  return threads.map((thread) => ({
    ...thread,
    messages: thread.messages.map((message) => byId.get(message.id) ?? message),
  }))
}

async function storedThreads(row: Commented, list: CommentList, selection: ThreadSelection) {
  const version = list.subject.kind === "drop" ? row.version : undefined
  if (typeof selection === "number" || (typeof selection === "object" && "id" in selection)) {
    const thread =
      typeof selection === "number"
        ? await findCommentByNumber(row, selection, list)
        : await findCommentById(row, selection.id, list)
    return thread && (version === undefined || (thread.revision != null && thread.revision <= version)) ? [thread] : []
  }
  const threads = await threadsOf(list, version, selection)
  return list.shot ? threads.filter((thread) => thread.meta.dropId === row.id) : threads
}

export async function recentThreadsForDrops(rows: Commented[]) {
  const lists = await Promise.all(rows.map(commentList))
  const populated = await populatedSubjects(lists.map((list) => list.subject.id))
  return Promise.all(
    lists.map(async (list, i) => (populated.has(list.subject.id) ? visibleThreads(rows[i]!, list, "recent") : [])),
  )
}

export async function threadsFor(row: Commented, selection: ThreadSelection = "recent") {
  const list = await commentList(row)
  const [threads, attachments] = await Promise.all([visibleThreads(row, list, selection), imagesOf(list)])
  return { threads, attachments }
}

export function appendToGroup<T>(groups: Map<string, T[]>, key: string, value: T) {
  const group = groups.get(key)
  if (group) group.push(value)
  else groups.set(key, [value])
}

export async function openByPage(row: Commented, within?: string) {
  const list = await commentList(row)
  const threads = await threadsOf(list, list.subject.kind === "drop" ? row.version : undefined, "open")
  const pages = new Map<string, { n: number; answered: boolean }[]>()
  for (const thread of threads.sort((a, b) => a.n - b.n)) {
    if (list.shot && thread.meta.dropId !== row.id) continue
    if (within && !thread.meta.page?.startsWith(within)) continue
    const page = (thread.meta.page ?? "").replace(/[?#].*$/, "")
    appendToGroup(pages, page, { n: thread.n, answered: answeredByAgent(thread) })
  }
  return pages
}

const answeredByAgent = (thread: { messages: { actor?: CommentActor }[] }) =>
  thread.messages.length > 1 && Boolean(thread.messages.at(-1)?.actor)

const storedPosition = v.pipe(v.string(), v.parseJson(), commentPosition)

export function mappedAnchor(thread: DropThread, version: number) {
  let latest = 0
  let position: v.InferOutput<typeof commentPosition> | null | undefined
  for (const [key, value] of Object.entries(thread.metadata ?? {})) {
    if (!key.startsWith("anchor:") || (value !== null && typeof value !== "string")) continue
    const at = Number(key.slice(7))
    if (!Number.isInteger(at) || at <= latest || at > version) continue
    if (value?.startsWith("{")) {
      const parsed = v.safeParse(storedPosition, value)
      if (!parsed.success) continue
      position = parsed.output
    } else position = value === null ? null : { selector: value }
    latest = at
  }
  return position ? { ...position, inheritedFrom: latest < version ? latest : undefined } : position
}

export async function chatComments(row: Commented, reader: Reader, since: number) {
  if (!since) return listComments(row, reader, "all")
  const { subject } = await commentList(row)
  const threads = commentsSchema.vitehubCommentThreads
  const messages = commentsSchema.vitehubCommentMessages
  const [activity] = await db
    .select({
      total: count(),
      latest: max(threads.createdAt),
      hasReplies: sql`max(exists (select 1 from ${messages}
        where ${messages.threadId} = ${threads.id} and ${messages.createdAt} > ${since}))`.mapWith(Boolean),
    })
    .from(threads)
    .where(
      and(
        eq(threads.subjectKind, subject.kind),
        eq(threads.subjectId, subject.id),
        subject.kind === "drop" ? lte(threads.revision, row.version) : undefined,
      ),
    )
  if (activity && !activity.hasReplies && (activity.latest ?? 0) <= since && activity.total <= THREAD_LIMIT) return null
  return listComments(row, reader, "all")
}

export async function listComments(row: Commented, reader: Reader, selection: ThreadSelection = "recent") {
  const { threads, attachments } = await threadsFor(row, selection)
  const [named, sessions, targets] = await Promise.all([
    mentionedIn(threads),
    commentSessionsFor(threads, reader),
    replyTargetsFor(threads),
  ])
  return threads
    .sort((a, b) => a.n - b.n)
    .map((thread) => {
      const comment = toComment(thread, reader, attachments, named, sessions, targets)
      const position = mappedAnchor(thread, row.version)
      if (position === null) comment.detached = true
      else if (position) {
        if (position.inheritedFrom) comment.inheritedAnchor = true
        comment.selector = position.inheritedFrom ? "article" : position.selector
        if (position.quoteContext) comment.quoteContext = position.quoteContext
      }
      return comment
    })
}

export async function withAuthorEmails(list: DropComment[], row: DropRow, who: Identity | null) {
  if (!who?.teams || !list.length) return list
  const team = teamOf(row)
  const teams = team && who.teams[team] ? [team] : who.userId === row.ownerId ? Object.keys(who.teams) : []
  if (!teams.length) return list
  const authors = JSON.stringify([
    ...new Set(list.flatMap((thread) => [thread.authorId, ...thread.replies.map((reply) => reply.authorId)])),
  ])
  const teammates = await db
    .selectDistinct({ id: user.id, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(
      and(
        inArray(member.organizationId, teams),
        inArray(member.userId, sql`(SELECT value FROM json_each(${authors}))`),
      ),
    )
  const emails = new Map(teammates.map(({ id, email }) => [id, email]))
  const named = <T extends DropComment | CommentReply>(message: T): T => {
    const authorEmail = emails.get(message.authorId)
    return authorEmail ? { ...message, authorEmail } : message
  }
  return list.map((thread) => ({ ...named(thread), replies: thread.replies.map(named) }))
}

export async function toolbarThreadsOn(dropId: string): Promise<{ page: string; open: number }[]> {
  const threads = commentsSchema.vitehubCommentThreads
  const open = count()
  return db
    .select({ page: threads.subjectId, open })
    .from(threads)
    .where(
      and(
        eq(threads.subjectKind, "page"),
        or(
          eq(threads.subjectId, `/d/${dropId}`),
          like(threads.subjectId, `/d/${dropId}/%`),
          eq(threads.subjectId, `/drops/${dropId}`),
        ),
        eq(threads.status, "open"),
      ),
    )
    .groupBy(threads.subjectId)
    .orderBy(desc(open), threads.subjectId)
}

export async function addThread(
  row: Commented,
  input: {
    fields: Omit<v.InferInput<typeof CommentMeta>, "dropId"> & {
      imageKey?: string
      quoteContext?: DropComment["quoteContext"]
    }
    values?: Record<`field.${string}`, FieldValues[string]>
    context?: CommentContext
    body: string
    author: CommentUser
    actor?: CommentActor
    session?: CommentWriter["session"]
    mentions?: string[]
    attachments?: string[]
    requestId?: string
  },
  list?: CommentList,
): Promise<DropThread> {
  const { imageKey, quoteContext, ...fields } = input.fields
  const meta: CommentMeta = {
    suggestion: null,
    at: null,
    pdfPage: null,
    ink: null,
    changes: null,
    dropId: row.id,
    ...fields,
  }
  const [error, thread] = await comments.create({
    subject: (list ?? (await commentList(row))).subject,
    anchor: commentAnchor({ ...meta, imageKey, quoteContext }),
    metadata: { ...meta, ...input.values },
    revision: row.version,
    ...(input.context ? { context: input.context } : {}),
    body: input.body,
    author: input.author,
    actor: input.actor,
    session: input.session,
    ...(input.mentions?.length ? { mentions: input.mentions } : {}),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    ...(input.requestId ? { requestId: input.requestId } : {}),
  })
  if (error) throw commentsFailure(error)
  return { ...thread, meta, fields: fieldsOf(input.values), version: row.version }
}

const takenKey = () =>
  new HTTPError({ status: 409, statusText: "Another comment was sent with this request id. Send a new one." })

const sameSender = (first: CommentUser, author: CommentUser, guest: string | null) =>
  first.id === author.id || (guest !== null && first.id === guest)

export async function earlierThread(
  row: Commented,
  requestId: string,
  author: CommentUser,
  guest: string | null = null,
) {
  const [error, found] = await comments.findThread({ subject: (await commentList(row)).subject, requestId })
  if (error) throw commentsFailure(error)
  const thread = found ? dropThread(found) : null
  if (thread && !sameSender(thread.author, author, guest)) throw takenKey()
  return thread
}

export async function earlierReply(
  thread: CommentThread,
  requestId: string,
  author: CommentUser,
  guest: string | null = null,
) {
  const [error, found] = await comments.findReply(thread.id, requestId)
  if (error) throw commentsFailure(error)
  if (found && !sameSender(found.author, author, guest)) throw takenKey()
  return found
}

export async function findThread(id: string) {
  const [error, thread] = await comments.get(id)
  if (error && error.code !== "COMMENTS_NOT_FOUND") throw commentsFailure(error)
  return thread ? dropThread(thread) : null
}

export async function findMessage(id: string) {
  const [error, found] = await comments.getByMessage(id)
  if (error && error.code !== "COMMENTS_NOT_FOUND") throw commentsFailure(error)
  const thread = found ? dropThread(found) : null
  const message = thread?.messages.find((item) => item.id === id)
  return thread && message ? { thread, message, first: thread.messages[0]?.id === id } : null
}

export async function findReply(id: string) {
  const found = await findMessage(id)
  return found && !found.first ? { thread: found.thread, reply: found.message } : null
}

export async function findCommentByNumber(row: Commented, n: number, list?: CommentList) {
  const where = list ?? (await commentList(row))
  const [error, thread] = await comments.getByNumber(scopeOf(where.subject), n)
  if (error && error.code !== "COMMENTS_NOT_FOUND") throw commentsFailure(error)
  const own = thread ? dropThread(thread) : null
  return own && (!where.shot || own.meta.dropId === row.id) ? own : null
}

async function findCommentById(row: Commented, id: string, list: CommentList) {
  const thread = await findThread(id)
  return thread && scopeOf(thread.subject) === scopeOf(list.subject) && (!list.shot || thread.meta.dropId === row.id)
    ? thread
    : null
}

const positiveInteger = v.pipe(v.number(), v.integer(), v.minValue(1))
export const Resolves = v.pipe(
  v.union([
    v.pipe(v.array(v.object({ n: positiveInteger, updatedAt: positiveInteger })), v.maxLength(90)),
    v.pipe(v.array(v.pipe(v.number(), v.integer())), v.maxLength(90)),
  ]),
  v.description(
    "Close addressed comments with { n, updatedAt } from read_drop. Threads changed since that read stay open and appear in changed. Bare numbers skip the timestamp check.",
  ),
)

export async function resolveComments(
  row: Commented,
  items: v.InferOutput<typeof Resolves>,
  who: Identity,
  declared?: AgentMetadata,
) {
  const list = await commentList(row)
  return resolveCommentThreads(items, {
    get: (n) => findCommentByNumber(row, n, list),
    resolve: async (thread, ifUpdatedAt) => Boolean(await setResolved(thread, true, who, declared, ifUpdatedAt)),
  })
}

export function changedNotice(changed: number[]) {
  return changed.length
    ? "\nSkipped " +
        changed.map((n) => "#" + n).join(", ") +
        ". Read the changed threads again with resolved: true before resolving them."
    : ""
}

export async function setResolved(
  thread: CommentThread,
  resolved: boolean,
  who: Identity | null,
  declared?: AgentMetadata,
  ifUpdatedAt?: number,
) {
  const writer = commentWriter(who, declared)
  if (!resolved) {
    await done(comments.reopen(thread.id, writer))
    return
  }
  const [error, updated] = await comments.resolve(thread.id, { ...writer, ifUpdatedAt })
  if (error?.code === "COMMENTS_THREAD_CHANGED" || (ifUpdatedAt !== undefined && error?.code === "COMMENTS_NOT_FOUND"))
    return
  if (error) throw commentsFailure(error)
  await afterSave(finishDeliveries(thread, updated.resolvedAt, writer.actor?.name ?? who?.name), "resolve-inbox")
  return updated
}

async function finishDeliveries(thread: CommentThread, resolvedAt: number | null | undefined, doneBy?: string) {
  const messages = commentsSchema.vitehubCommentMessages
  const affected = await db
    .update(inboxDeliveries)
    .set({ done: true, doneBy, snoozedUntil: null })
    .where(
      and(
        inArray(
          inboxDeliveries.messageId,
          db.select({ id: messages.id }).from(messages).where(eq(messages.threadId, thread.id)),
        ),
        sql`${inboxDeliveries.at} <= ${resolvedAt}`,
      ),
    )
    .returning({ userId: inboxDeliveries.userId })
  await notifyInbox(affected.map(({ userId }) => userId))
}

export async function replyTo(
  thread: CommentThread,
  author: CommentUser,
  body: string,
  extra: Pick<CommentWriter, "actor" | "session"> & {
    mentions?: string[]
    attachments?: string[]
    requestId?: string
  } = {},
) {
  const [error, message] = await comments.reply(
    thread.id,
    {
      body,
      author,
      actor: extra.actor,
      session: extra.session,
      ...(extra.mentions?.length ? { mentions: extra.mentions } : {}),
      ...(extra.attachments?.length ? { attachments: extra.attachments } : {}),
      ...(extra.requestId ? { requestId: extra.requestId } : {}),
    },
    { allowResolved: true },
  )
  if (error) throw commentsFailure(error)
  return message
}

export async function addReply(
  thread: CommentThread,
  who: Identity,
  body: string,
  declared?: AgentMetadata,
  options: { mentions?: string[]; requestId?: string } = {},
) {
  const message = await replyTo(thread, authorOf(who, who.name), body, {
    ...commentAttribution(who, declared),
    ...options,
  })
  return toReply(message, who.userId, new Map(), sessionThreadOf(declared))
}

export async function editMessage(
  message: CommentMessage,
  body: string,
  mentions: string[] = [],
  writer?: CommentWriter,
) {
  const [error, edited] = await editing.run(message.id, () => comments.edit(message.id, { body, mentions }, writer))
  if (error) throw commentsFailure(error)
  return edited
}

export async function removeThread(thread: CommentThread, who?: Identity | null) {
  await deleteImages(thread.messages.flatMap((message) => message.attachments))
  await done(comments.remove(thread.id, who ? commentWriter(who) : undefined))
}

export async function removeReply(reply: CommentMessage, who?: Identity | null) {
  await deleteImages(reply.attachments)
  await done(comments.removeMessage(reply.id, who ? commentWriter(who) : undefined))
}

export async function commentCleanupFor(row: Commented) {
  const { subject, shot } = await commentList(row)
  return { scope: scopeOf(subject), shot }
}

async function removeQueuedComments(pending: typeof commentCleanup.$inferSelect) {
  if (!pending.shot) {
    await done(comments.removeScope(pending.scope))
    return
  }
  const threads = commentsSchema.vitehubCommentThreads
  while (true) {
    const batch = await db
      .select({ id: threads.id })
      .from(threads)
      .where(
        and(eq(threads.scope, pending.scope), sql`json_extract(${threads.metadata}, '$.dropId') = ${pending.dropId}`),
      )
      .limit(50)
    if (!batch.length) return
    for (const thread of batch) {
      const [error] = await comments.remove(thread.id)
      if (error && error.code !== "COMMENTS_NOT_FOUND") throw commentsFailure(error)
    }
  }
}

const COMMENT_DRAIN_PAGE = 20

export async function drainCommentCleanup(pages = 1) {
  let after = ""
  for (let page = 0; page < pages; page++) {
    const pending = await db
      .select()
      .from(commentCleanup)
      .where(gt(commentCleanup.dropId, after))
      .orderBy(commentCleanup.dropId)
      .limit(COMMENT_DRAIN_PAGE)
    await removeComments(pending)
    if (pending.length < COMMENT_DRAIN_PAGE) return
    after = pending.at(-1)!.dropId
  }
}

const COMMENT_CLEANUP_WORKERS = 8

export async function removeComments(pending: (typeof commentCleanup.$inferSelect)[]) {
  const queue = [...pending]
  const work = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      try {
        await removeQueuedComments(item)
        await db.delete(commentCleanup).where(eq(commentCleanup.dropId, item.dropId))
      } catch (error) {
        background.error({ action: "comment-cleanup", drop: item.dropId, error: String(error) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(COMMENT_CLEANUP_WORKERS, queue.length) }, work))
}

export function openCounts(ids: string[]) {
  return countCommentThreads(db, { ids, kinds: ["drop", "site"], status: "open" })
}

const CommentActorSchema = v.object({
  id: v.string(),
  name: v.optional(v.string()),
  via: v.optional(v.string()),
  model: v.optional(v.string()),
})

function parseActor(raw: string | null): CommentActor | undefined {
  if (!raw) return undefined
  try {
    const parsed = v.safeParse(CommentActorSchema, JSON.parse(raw))
    return parsed.success ? parsed.output : undefined
  } catch {
    return undefined
  }
}

function hasDropMeta(metadata: string | null) {
  if (!metadata) return false
  try {
    return v.safeParse(CommentMeta, JSON.parse(metadata)).success
  } catch {
    return false
  }
}

export interface OpenFolderThread {
  id: string
  n: number
  dropId: string
  author: { name: string | null; image: string | null }
  actor: CommentActor | undefined
  body: string
  createdAt: number
}

export async function openThreadsForDrops(
  items: readonly { row: Pick<DropRow, "id" | "kind">; version?: number }[],
  limit = 50,
): Promise<OpenFolderThread[]> {
  if (!items.length || limit <= 0) return []
  const targets = new Map<string, { id: string; version?: number }>()
  for (const item of items) {
    const kind = item.row.kind === "site" ? "site" : "drop"
    targets.set(`${kind}:${item.row.id}`, { id: item.row.id, version: item.version })
  }
  const ids = [...new Set(items.map((item) => item.row.id))]
  const threads = commentsSchema.vitehubCommentThreads
  const messages = commentsSchema.vitehubCommentMessages
  const rows = await db
    .select({
      id: threads.id,
      n: threads.n,
      subjectKind: threads.subjectKind,
      subjectId: threads.subjectId,
      metadata: threads.metadata,
      revision: threads.revision,
      authorName: threads.authorName,
      authorImage: threads.authorImage,
      actor: threads.actor,
      createdAt: threads.createdAt,
    })
    .from(threads)
    .where(
      and(
        inArray(threads.subjectKind, ["drop", "site"]),
        inArray(threads.subjectId, sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`),
        eq(threads.status, "open"),
      ),
    )
    .orderBy(desc(threads.createdAt), desc(threads.id))
  const matched: typeof rows = []
  for (const row of rows) {
    const target = targets.get(`${row.subjectKind}:${row.subjectId}`)
    if (!target) continue
    if (target.version !== undefined && (row.revision === null || row.revision > target.version)) continue
    if (!hasDropMeta(row.metadata)) continue
    matched.push(row)
    if (matched.length >= limit) break
  }
  if (!matched.length) return []
  const firstMessages = new Map<string, { body: string; actor: string | null }>()
  const batches = await Promise.all(
    chunkParameters(
      matched.map((row) => row.id),
      { reserved: 10 },
    ).map((chunk) => {
      const ranked = db
        .select({
          threadId: messages.threadId,
          body: messages.body,
          actor: messages.actor,
          rank: sql<number>`row_number() over (partition by ${messages.threadId} order by ${messages.createdAt} asc, ${messages.id} asc)`
            .mapWith(Number)
            .as("rank"),
        })
        .from(messages)
        .where(inArray(messages.threadId, chunk))
        .as("ranked")
      return db
        .select({ threadId: ranked.threadId, body: ranked.body, actor: ranked.actor })
        .from(ranked)
        .where(eq(ranked.rank, 1))
    }),
  )
  for (const batch of batches) {
    for (const message of batch) firstMessages.set(message.threadId, message)
  }
  return matched.map((row) => {
    const first = firstMessages.get(row.id)
    return {
      id: row.id,
      n: row.n,
      dropId: row.subjectId,
      author: { name: row.authorName, image: row.authorImage },
      actor: parseActor(first?.actor ?? row.actor),
      body: first?.body ?? "",
      createdAt: row.createdAt,
    }
  })
}
