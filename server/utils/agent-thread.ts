import { type H3Event, HTTPError } from "vite-hub/server"
import type { CommentThread } from "vite-hub/comments"
import { listCommentThreads } from "vite-hub/comments/server"
import * as v from "valibot"
import { requireRateLimit } from "vite-hub/rate-limit"
import type { AgentMetadata } from "#shared/agent"
import {
  type AgentConversation,
  type AgentMessage,
  AgentMessageSchema,
  StoredCommentNumbers,
} from "#shared/agent-thread"
import comments, { AGENT_THREAD } from "../comments"
import {
  addAgentFeedEvent,
  agentMachine,
  cancelAgentMessage,
  claimAgentMessage,
  messageReplied,
  messageStatuses,
} from "./agent-feed"
import { agentSessions, responsibleSession } from "./agent-sessions"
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
import { type DropRow, permissions } from "./drops"
import type { Identity } from "./identity"
import { logDrop } from "./logs"

const subjectOf = (drop: Pick<DropRow, "id">) => ({ kind: AGENT_THREAD, id: drop.id })
const attachedComments = (thread: CommentThread) => v.parse(StoredCommentNumbers, thread.metadata?.comments)

export function requireAgentOwner(drop: DropRow | null, who: Identity): DropRow {
  if (who.role !== "admin") throw authError("ADMIN_REQUIRED")
  if (!drop || !permissions(drop, who).owner) throw new HTTPError({ status: 404, statusText: "No drop of yours here." })
  return drop
}

async function toMessages(threads: CommentThread[], who: Identity): Promise<AgentMessage[]> {
  const all = threads.flatMap((thread) => thread.messages)
  const [files, sessions] = await Promise.all([
    attachmentsById(all.flatMap((message) => message.attachments)),
    commentSessionsFor(threads, who.userId),
  ])
  return threads
    .flatMap((thread) => {
      const attached = attachedComments(thread)
      return thread.messages.map((message, index) => ({
        ...toReply(message, who.userId, files, sessions.messages.get(message.id)),
        ...(index === 0 && attached.length ? { comments: attached } : {}),
      }))
    })
    .sort((a, b) => a.createdAt - b.createdAt)
}

export async function agentConversation(drop: DropRow, who: Identity): Promise<AgentConversation> {
  const [[error, listed], statuses, responsible, sessions, machine] = await Promise.all([
    listCommentThreads(comments, { subject: subjectOf(drop) }, 10_000),
    messageStatuses(drop.id),
    responsibleSession(drop),
    agentSessions(drop),
    agentMachine(drop.ownerId),
  ])
  if (error) throw commentsFailure(error)
  const threads = listed.threads.toSorted((a, b) => a.n - b.n)
  return {
    thread: await toMessages(threads, who),
    statuses: Object.fromEntries(
      threads.flatMap(({ messages: [first] }) => {
        const status = first && statuses.get(first.id)
        return status ? [[first.id, status]] : []
      }),
    ),
    responsible,
    sessions,
    machine,
    pageActions: [],
  }
}

export async function sendToAgent(event: H3Event, drop: DropRow, who: Identity) {
  await requireRateLimit(event, "comment", { key: who.userId, limit: 20, window: "1m", message: TOO_MANY_COMMENTS })
  const { input, images } = await readCommentBody(event, AgentMessageSchema)
  if (!input.body && !images.length) throw new HTTPError({ status: 400, statusText: "Write a message." })
  const subject = subjectOf(drop)
  const [failed, earlier] = await comments.findThread({ subject, requestId: input.requestId })
  if (failed) throw commentsFailure(failed)
  const thread = earlier ?? (await storeMessage())
  const { id: messageId } = thread.messages[0]!
  await addAgentFeedEvent({
    ownerId: drop.ownerId,
    kind: "private-message",
    dropId: drop.id,
    version: drop.version,
    messageId,
    session: (await responsibleSession(drop))?.session ?? null,
  })
  const [[message], statuses] = await Promise.all([toMessages([thread], who), messageStatuses(drop.id, messageId)])
  return { message: message!, status: statuses.get(messageId)! }

  async function storeMessage() {
    const numbers = [...new Set(input.comments)]
    const found = await Promise.all(numbers.map((n) => findCommentByNumber(drop, n)))
    const missing = numbers.find((_, index) => !found[index])
    if (missing) throw new HTTPError({ status: 400, statusText: `No comment #${missing} on this drop.` })
    const { row } = await withImages(
      images.length ? await imageParent(drop) : null,
      images,
      who.name,
      async (attachments) => {
        const [error, created] = await comments.create({
          subject,
          body: input.body,
          author: authorOf(who, who.name),
          metadata: { comments: JSON.stringify(numbers) },
          revision: drop.version,
          requestId: input.requestId,
          attachments,
        })
        if (error) throw commentsFailure(error)
        return created
      },
      ({ messages: [first] }, ids) => (lists(first, ids) ? { commentId: first!.id, replyId: null } : null),
      "agent-image",
    )
    logDrop(event, drop, { change: "agent-message" })
    return row
  }
}

async function findAgentMessage(drop: DropRow, messageId: string) {
  const [error, thread] = await comments.getByMessage(messageId)
  if (error && error.code !== "COMMENTS_NOT_FOUND") throw commentsFailure(error)
  const own = thread?.subject.kind === AGENT_THREAD && thread.subject.id === drop.id
  if (!own || thread.messages[0]?.id !== messageId)
    throw new HTTPError({ status: 404, message: "No private message with that id on this drop." })
  return thread
}

export async function cancelMessage(drop: DropRow, messageId: string) {
  await findAgentMessage(drop, messageId)
  if (!(await cancelAgentMessage(messageId)))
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
  await messageReplied(messageId)
  return replyWithSession(reply, who.userId, new Map())
}
