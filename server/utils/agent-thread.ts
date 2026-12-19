import { type H3Event, HTTPError, readValidatedBody } from "vite-hub/server"
import type { CommentThread } from "vite-hub/comments"
import { listCommentThreads } from "vite-hub/comments/server"
import * as v from "valibot"
import { requireRateLimit } from "vite-hub/rate-limit"
import type { AgentMetadata } from "#shared/agent"
import {
  AgentActionSchema,
  type AgentConversation,
  type AgentMessage,
  type AgentMessageStatus,
  AgentMessageSchema,
  StoredMessageContext,
} from "#shared/agent-thread"
import comments, { AGENT_THREAD } from "../comments"
import { agentComputers, claimAgentMessage, connect, dropStatuses, messageStatuses, toStatus } from "./agent-feed"
import { notifyAgent } from "./agent-notices"
import { agentSessions, responsibleSession } from "./agent-sessions"
import { agentStart, startAllowed } from "./agent-start"
import { authError } from "./auth-errors"
import { attachmentsById, imageParent, lists, readCommentBody, withImages } from "./comment-images"
import {
  authorOf,
  commentAttribution,
  commentsFailure,
  commentSessionsFor,
  findCommentByNumber,
  replyTo,
  replyWithSession,
  toReply,
  TOO_MANY_COMMENTS,
} from "./comments"
import { type DropRow, findDrop, permissions } from "./drops"
import { type Identity, requireAdmin } from "./identity"
import { logDrop } from "./logs"
import { routeId } from "./params"

type NewMessage = Parameters<typeof comments.create>[0]

const subjectOf = (drop: Pick<DropRow, "id">) => ({ kind: AGENT_THREAD, id: drop.id })

export function requireAgentOwner(drop: DropRow | null, who: Identity): DropRow {
  if (who.role !== "admin") throw authError("ADMIN_REQUIRED")
  if (!drop || !permissions(drop, who).owner) throw new HTTPError({ status: 404, statusText: "No drop of yours here." })
  return drop
}

export function requireAgentView(drop: DropRow | null, who: Identity): DropRow {
  if (who.role !== "admin") throw authError("ADMIN_REQUIRED")
  if (drop && !permissions(drop, who).owner && permissions(drop, who).comment)
    return { ...drop, ownerId: who.userId, pageActions: null }
  return requireAgentOwner(drop, who)
}

export async function requireAgentDrop(event: H3Event) {
  const who = await requireAdmin(event)
  const drop = requireAgentView(await findDrop(await routeId(event), event), who)
  if (!permissions(drop, who).comment)
    throw new HTTPError({ status: 409, statusText: "This drop is in the Trash. Restore it first." })
  return { drop, who }
}

async function toMessages(threads: CommentThread[], who: Identity): Promise<AgentMessage[]> {
  const all = threads.flatMap((thread) => thread.messages)
  const [files, sessions] = await Promise.all([
    attachmentsById(all.flatMap((message) => message.attachments)),
    commentSessionsFor(threads, who.userId),
  ])
  return threads
    .flatMap((thread) => {
      const { comments: attached, action } = v.parse(StoredMessageContext, thread.metadata)
      return thread.messages.map((message, index) => ({
        ...toReply(message, who.userId, files, sessions.messages.get(message.id)),
        ...(index === 0 && attached.length ? { comments: attached } : {}),
        ...(index === 0 && action ? { action } : {}),
      }))
    })
    .sort((a, b) => a.createdAt - b.createdAt)
}

async function agentThreads(drop: DropRow) {
  const [error, listed] = await listCommentThreads(comments, { subject: subjectOf(drop) }, 10_000)
  if (error) throw commentsFailure(error)
  return listed.threads
    .filter(({ messages: [first] }) => first?.author.id === drop.ownerId)
    .toSorted((a, b) => a.n - b.n)
}

export async function waitingMessages(drop: DropRow) {
  const [threads, statuses] = await Promise.all([agentThreads(drop), messageStatuses(drop.id)])
  return threads.flatMap(({ messages: [first, ...replies] }) =>
    first && !replies.length && statuses.get(first.id)?.status !== "cancelled"
      ? [{ messageId: first.id, sentAt: new Date(first.createdAt).toISOString() }]
      : [],
  )
}

export async function agentConversation(drop: DropRow, who: Identity): Promise<AgentConversation> {
  const [threads, { messages: statuses, answers }, responsible, sessions, machine, start] = await Promise.all([
    agentThreads(drop),
    dropStatuses(drop),
    responsibleSession(drop),
    agentSessions(drop),
    agentComputers(drop.ownerId),
    agentStart(drop),
  ])
  return {
    thread: await toMessages(threads, who),
    statuses: Object.fromEntries(
      threads.flatMap(({ messages: [first] }) => {
        const status = first && statuses.get(first.id)
        return status ? [[first.id, status]] : []
      }),
    ),
    answers,
    notice: [...statuses.values()].reduce<AgentMessageStatus | null>(
      (last, status) => (last && last.at >= status.at ? last : status),
      null,
    ),
    responsible,
    sessions,
    machine,
    version: drop.version,
    pageActions: drop.pageActions ?? [],
    start: { ...start, allowed: await startAllowed(drop, responsible) },
  }
}

const limitMessages = (event: H3Event, who: Identity) =>
  requireRateLimit(event, "comment", { key: who.userId, limit: 20, window: "1m", message: TOO_MANY_COMMENTS })

export async function sendToAgent(event: H3Event, drop: DropRow, who: Identity) {
  await limitMessages(event, who)
  const { input, images } = await readCommentBody(event, AgentMessageSchema)
  if (!input.body && !images.length) throw new HTTPError({ status: 400, statusText: "Write a message." })
  return deliver(event, drop, who, input.requestId, async (message) => {
    const numbers = [...new Set(input.comments)]
    const found = await Promise.all(numbers.map((n) => findCommentByNumber(drop, n)))
    const missing = numbers.find((_, index) => !found[index])
    if (missing) throw new HTTPError({ status: 400, statusText: `No comment #${missing} on this drop.` })
    const { row } = await withImages(
      images.length ? await imageParent(drop) : null,
      images,
      who.name,
      (attachments) =>
        createMessage({
          ...message,
          body: input.body,
          metadata: { comments: JSON.stringify(numbers) },
          attachments,
        }),
      ({ messages: [first] }, ids) => (lists(first, ids) ? { commentId: first!.id, replyId: null } : null),
      "agent-image",
    )
    return row
  })
}

export async function pressAction(event: H3Event, drop: DropRow, who: Identity, actionId: string) {
  await limitMessages(event, who)
  const { requestId, version } = await readValidatedBody(event, AgentActionSchema)
  if (version !== drop.version)
    throw new HTTPError({ status: 409, statusText: "The page changed. Review the button again." })
  const action = drop.pageActions?.find(({ id }) => id === actionId)
  if (!action) throw new HTTPError({ status: 404, statusText: "This version of the drop has no button with that id." })
  const { id, label, prompt } = action
  return deliver(
    event,
    drop,
    who,
    requestId,
    (message) =>
      createMessage({ ...message, body: prompt, metadata: { comments: "[]", action: JSON.stringify({ id, label }) } }),
    id,
  )
}

async function createMessage(message: NewMessage) {
  const [error, created] = await comments.create(message)
  if (error) throw commentsFailure(error)
  return created
}

async function deliver(
  event: H3Event,
  drop: DropRow,
  who: Identity,
  requestId: string,
  store: (message: Pick<NewMessage, "subject" | "author" | "revision" | "requestId">) => Promise<CommentThread>,
  actionId?: string,
) {
  const subject = subjectOf(drop)
  const [[failed, earlier], responsible] = await Promise.all([
    comments.findThread({ subject, requestId }),
    responsibleSession(drop),
  ])
  if (failed) throw commentsFailure(failed)
  if (earlier && earlier.messages[0]?.author.id !== drop.ownerId)
    throw new HTTPError({ status: 409, statusText: "Send the message again." })
  const thread =
    earlier ?? (await store({ subject, author: authorOf(who, who.name), revision: drop.version, requestId }))
  if (!earlier) logDrop(event, drop, { change: "agent-message" })
  const { id: messageId } = thread.messages[0]!
  const [[message], added] = await Promise.all([
    toMessages([thread], who),
    connect.add({
      owner: drop.ownerId,
      kind: actionId ? "action" : "private-message",
      dropId: drop.id,
      version: drop.version,
      messageId,
      actionId,
      session: responsible?.session ?? null,
    }),
  ])
  await notifyAgent(drop, event, messageId)
  const status = added ? toStatus(added) : (await messageStatuses(drop.id, messageId)).get(messageId)!
  return { message: message!, status }
}

async function findAgentMessage(drop: DropRow, messageId: string) {
  const [error, thread] = await comments.getByMessage(messageId)
  if (error && error.code !== "COMMENTS_NOT_FOUND") throw commentsFailure(error)
  const own =
    thread?.subject.kind === AGENT_THREAD &&
    thread.subject.id === drop.id &&
    thread.messages[0]?.author.id === drop.ownerId
  if (!own || thread.messages[0]?.id !== messageId)
    throw new HTTPError({ status: 404, message: "No private message with that id on this drop." })
  return thread
}

export async function cancelMessage(drop: DropRow, messageId: string) {
  await findAgentMessage(drop, messageId)
  if (!(await connect.cancel(messageId)))
    throw new HTTPError({ status: 409, statusText: "The message is no longer waiting, so it can't be cancelled." })
}

async function openMessage(drop: DropRow, messageId: string) {
  const [thread, statuses] = await Promise.all([findAgentMessage(drop, messageId), messageStatuses(drop.id, messageId)])
  const status = statuses.get(messageId)!
  if (status.status === "cancelled")
    throw new HTTPError({ status: 409, message: "The owner cancelled this message. There is nothing to do." })
  return { thread, status }
}

export async function readAgentMessage(drop: DropRow, who: Identity, messageId: string) {
  const { thread, status } = await openMessage(drop, messageId)
  const [message, ...replies] = await toMessages([thread], who)
  return { message: message!, replies, status }
}

export async function answerAgentMessage(
  drop: DropRow,
  who: Identity,
  messageId: string,
  body: string,
  declared?: AgentMetadata,
) {
  const thread = await findAgentMessage(drop, messageId)
  if (!(await claimAgentMessage(messageId)))
    throw new HTTPError({ status: 409, message: "The owner cancelled this message. There is nothing to do." })
  const reply = await replyTo(thread, authorOf(who, who.name), body, commentAttribution(who, declared))
  await connect.replied(messageId)
  return replyWithSession(reply, who.userId, new Map())
}
