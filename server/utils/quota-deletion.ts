import { and, eq, like, sql, type SQL } from "drizzle-orm"
import { chunkParameters, db } from "vite-hub/database"
import { draftPath } from "#shared/draft-paths"
import { blobCleanup, commentCleanup, dropFiles, drops, dropVersions } from "../databases/default/index"
import type { DropRow } from "./drops"

export async function deleteRetainedDrop(
  row: DropRow,
  deleteKeys: (keys: string[]) => Promise<void>,
  comments: Pick<typeof commentCleanup.$inferInsert, "scope" | "shot">,
  deferred?: { eligible: SQL; drafts: boolean },
) {
  const token = crypto.randomUUID()
  const match = and(eq(drops.id, row.id), deferred?.eligible)
  const retained = sql`(${db.select({ id: drops.id }).from(drops).where(match)})`
  const draftKeys =
    deferred?.drafts && row.kind === "markdown"
      ? sql`UNION SELECT ${draftPath(row.id, 0).slice(0, -4)} || ${drops.version} || '.md' FROM ${drops} WHERE ${match}
      UNION SELECT ${draftPath(row.id, 0).slice(0, -4)} || ${dropVersions.version} || '.md'
      FROM ${dropVersions} WHERE ${dropVersions.dropId} IN ${retained}`
      : sql.empty()
  const keys = sql`(
    SELECT ${drops.blobKey} AS blob_key FROM ${drops} WHERE ${match} AND ${drops.blobKey} IS NOT NULL
    UNION SELECT ${dropVersions.blobKey} AS blob_key FROM ${dropVersions} WHERE ${dropVersions.dropId} IN ${retained} AND ${dropVersions.blobKey} IS NOT NULL
    UNION SELECT ${dropFiles.blobKey} AS blob_key FROM ${dropFiles} WHERE ${dropFiles.dropId} IN ${retained}
    ${draftKeys}
  ) AS quota_keys`
  const queue = db
    .insert(blobCleanup)
    .select((qb) =>
      qb
        .select({
          id: sql<string>`${token} || ':' || quota_keys.blob_key`.as("id"),
          blobKey: sql<string>`quota_keys.blob_key`.as("blob_key"),
          createdAt: sql<number>`${Date.now()}`.as("created_at"),
        })
        .from(keys)
        .where(sql`1`),
    )
    .onConflictDoNothing()
  const remove = db.delete(drops).where(match).returning({ id: drops.id })
  const queueComments = db
    .insert(commentCleanup)
    .select((qb) =>
      qb
        .select({
          dropId: sql<string>`${drops.id}`.as("drop_id"),
          scope: sql<string>`${comments.scope}`.as("scope"),
          shot: sql<number>`${Number(comments.shot)}`.as("shot"),
          createdAt: sql<number>`${Date.now()}`.as("created_at"),
        })
        .from(drops)
        .where(match),
    )
    .onConflictDoNothing()
  if (deferred) {
    const [, , removed] = await db.batch([queue, queueComments, remove])
    return removed.length
  }
  const pending = db
    .select({ key: blobCleanup.blobKey })
    .from(blobCleanup)
    .where(like(blobCleanup.id, `${token}:%`))
  const [, , removed, rows] = await db.batch([queue, queueComments, remove, pending])
  for (const chunk of chunkParameters(rows, { per: 3 })) await deleteKeys(chunk.map((item) => item.key))
  return removed.length
}
