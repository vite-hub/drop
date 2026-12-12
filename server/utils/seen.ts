import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm"
import { assertBodySize, readValidatedBody, type H3Event } from "vite-hub/server"
import * as v from "valibot"
import { commentsSchema } from "vite-hub/comments/database"
import { chunkParameters, db } from "vite-hub/database"
import type { DropUnseen } from "#shared/types"
import { dropSeen } from "../databases/default/index"
import type { Identity } from "./identity"

const threads = commentsSchema.vitehubCommentThreads
const messages = commentsSchema.vitehubCommentMessages
const SeenBody = v.object({ messages: v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(128))) })

export function readSeenBody(event: H3Event) {
  assertBodySize(event, 1024 * 1024)
  return readValidatedBody(event, SeenBody)
}

function fromOthers(who: Identity) {
  const other = ne(messages.authorId, who.userId)
  return who.actorKind === "browser" ? or(other, isNotNull(messages.actor)) : other
}

export async function markSeen(dropId: string, who: Identity, ids: string[]) {
  for (const chunk of chunkParameters([...new Set(ids)], { reserved: 6 })) {
    await db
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
  }
}

export async function unseenOn(
  ids: string[],
  who: Identity | null,
  includeMessages = false,
): Promise<Map<string, DropUnseen>> {
  const found = new Map<string, DropUnseen>()
  if (!who || !ids.length) return found
  for (const chunk of chunkParameters([...new Set(ids)], { reserved: 10 })) {
    const rows = await db
      .select({ id: threads.subjectId, message: messages.id, at: messages.createdAt, by: messages.authorName })
      .from(messages)
      .innerJoin(threads, eq(threads.id, messages.threadId))
      .leftJoin(dropSeen, and(eq(dropSeen.messageId, messages.id), eq(dropSeen.userId, who.userId)))
      .where(
        and(
          inArray(threads.subjectKind, ["drop", "site"]),
          inArray(threads.subjectId, chunk),
          fromOthers(who),
          isNull(dropSeen.messageId),
        ),
      )
    for (const row of rows) {
      const known = found.get(row.id)
      const latest = !known || row.at > known.at
      const unread = known?.messages ?? []
      if (includeMessages) unread.push(row.message)
      found.set(row.id, {
        ...(includeMessages ? { messages: unread } : {}),
        count: (known?.count ?? 0) + 1,
        at: latest ? row.at : known.at,
        by: latest ? (row.by ?? "Guest") : known.by,
      })
    }
  }
  return found
}
