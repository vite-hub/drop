import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm"
import { assertBodySize, readValidatedBody, type H3Event } from "vite-hub/server"
import * as v from "valibot"
import { commentsSchema } from "vite-hub/comments/database"
import { chunkParameters, db } from "vite-hub/database"
import type { DropUnseen } from "#shared/types"
import { dropSeen } from "../databases/default/index"
import type { Identity } from "./identity"
import { notifyInbox } from "./inbox-notices"

const threads = commentsSchema.vitehubCommentThreads
const messages = commentsSchema.vitehubCommentMessages
const SeenBody = v.object({ messages: v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(128))) })

function fromOthers(who: Identity) {
  const other = ne(messages.authorId, who.userId)
  return who.actorKind === "browser" ? or(other, isNotNull(messages.actor)) : other
}

export async function markSeen(event: H3Event, dropId: string, who: Identity) {
  assertBodySize(event, 1024 * 1024)
  const { messages: ids } = await readValidatedBody(event, SeenBody)
  let changed = false
  for (const chunk of chunkParameters([...new Set(ids)], { reserved: 6 })) {
    const inserted = await db
      .insert(dropSeen)
      .select(
        db
          .select({ userId: sql<string>`${who.userId}`.as("user_id"), messageId: messages.id })
          .from(messages)
          .innerJoin(threads, eq(threads.id, messages.threadId))
          .where(
            and(
              inArray(threads.subjectKind, ["drop", "site"]),
              eq(threads.subjectId, dropId),
              fromOthers(who),
              inArray(messages.id, chunk),
            ),
          ),
      )
      .onConflictDoNothing()
      .returning({ id: dropSeen.messageId })
    if (inserted.length) changed = true
  }
  if (changed) await notifyInbox([who.userId], event)
}

function unreadWhere(chunk: string[], who: Identity) {
  return and(
    inArray(threads.subjectKind, ["drop", "site"]),
    inArray(threads.subjectId, chunk),
    fromOthers(who),
    isNull(dropSeen.messageId),
  )
}

export async function unseenOn(
  ids: string[],
  who: Identity | null,
  includeMessages = false,
): Promise<Map<string, DropUnseen>> {
  const found = new Map<string, DropUnseen>()
  if (!who || !ids.length) return found
  const chunks = chunkParameters([...new Set(ids)], { reserved: 10 })
  if (!includeMessages) {
    const batches = await Promise.all(
      chunks.map((chunk) =>
        db
          .select({
            id: threads.subjectId,
            count: sql<number>`count(*)`.mapWith(Number),
            at: sql<number>`max(${messages.createdAt})`.mapWith(Number),
            by: messages.authorName,
          })
          .from(messages)
          .innerJoin(threads, eq(threads.id, messages.threadId))
          .leftJoin(dropSeen, and(eq(dropSeen.messageId, messages.id), eq(dropSeen.userId, who.userId)))
          .where(unreadWhere(chunk, who))
          .groupBy(threads.subjectId),
      ),
    )
    for (const rows of batches) {
      for (const row of rows) found.set(row.id, { count: row.count, at: row.at, by: row.by ?? "Guest" })
    }
    return found
  }
  const batches = await Promise.all(
    chunks.map((chunk) =>
      db
        .select({ id: threads.subjectId, message: messages.id, at: messages.createdAt, by: messages.authorName })
        .from(messages)
        .innerJoin(threads, eq(threads.id, messages.threadId))
        .leftJoin(dropSeen, and(eq(dropSeen.messageId, messages.id), eq(dropSeen.userId, who.userId)))
        .where(unreadWhere(chunk, who)),
    ),
  )
  for (const rows of batches) {
    for (const row of rows) {
      const known = found.get(row.id)
      const latest = !known || row.at > known.at
      const unread = known?.messages ?? []
      unread.push(row.message)
      found.set(row.id, {
        messages: unread,
        count: (known?.count ?? 0) + 1,
        at: latest ? row.at : known.at,
        by: latest ? (row.by ?? "Guest") : known.by,
      })
    }
  }
  return found
}
