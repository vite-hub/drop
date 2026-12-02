import { and, eq, gt, inArray, ne, or, sql } from "drizzle-orm"
import { commentsSchema } from "vite-hub/comments/database"
import { chunkParameters, db } from "vite-hub/database"
import type { DropUnseen } from "#shared/types"
import { dropSeen } from "../databases/default/index"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"

export async function markSeen(drop: Pick<DropRow, "id" | "version">, who: Identity) {
  const values = { userId: who.userId, dropId: drop.id, at: Date.now(), version: drop.version }
  await db
    .insert(dropSeen)
    .values(values)
    .onConflictDoUpdate({ target: [dropSeen.userId, dropSeen.dropId], set: { at: values.at, version: values.version } })
}

export async function unseenOn(ids: string[], who: Identity | null): Promise<Map<string, DropUnseen>> {
  const found = new Map<string, DropUnseen>()
  if (!who || !ids.length) return found
  const threads = commentsSchema.vitehubCommentThreads
  const messages = commentsSchema.vitehubCommentMessages
  for (const chunk of chunkParameters([...new Set(ids)], { reserved: 10 })) {
    const rows = await db
      .select({ id: threads.subjectId, at: messages.createdAt, by: messages.authorName })
      .from(messages)
      .innerJoin(threads, eq(threads.id, messages.threadId))
      .leftJoin(dropSeen, and(eq(dropSeen.dropId, threads.subjectId), eq(dropSeen.userId, who.userId)))
      .where(
        and(
          inArray(threads.subjectKind, ["drop", "site"]),
          inArray(threads.subjectId, chunk),
          ne(messages.authorId, who.userId),
          or(sql`${dropSeen.at} IS NULL`, gt(messages.createdAt, dropSeen.at)),
        ),
      )
    for (const row of rows) {
      const known = found.get(row.id)
      const latest = !known || row.at > known.at
      found.set(row.id, {
        count: (known?.count ?? 0) + 1,
        at: latest ? row.at : known.at,
        by: latest ? (row.by ?? "Guest") : known.by,
      })
    }
  }
  return found
}
