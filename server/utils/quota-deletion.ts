import { and, eq, like, sql, type SQL } from "drizzle-orm"
import { commentsSchema } from "vite-hub/comments/database"
import { chunkParameters, db } from "vite-hub/database"
import { draftPath } from "#shared/draft-paths"
import { blobCleanup, commentCleanup, dropFiles, drops, dropVersions } from "../databases/default/index"
import type { DropRow } from "./drops"

export async function deleteRetainedDrop(
  row: DropRow,
  comments: Pick<typeof commentCleanup.$inferInsert, "scope" | "shot">,
  deferred: { eligible: SQL; drafts: boolean },
) {
  const token = crypto.randomUUID()
  const match = and(eq(drops.id, row.id), deferred.eligible)
  const retained = sql`(${db.select({ id: drops.id }).from(drops).where(match)})`
  const draftKeys =
    deferred.drafts && row.kind === "markdown"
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
  const [, , removed] = await db.batch([queue, queueComments, remove])
  return removed.length
}

const PARALLEL_KEY_CHUNKS = 8

type Doomed = Pick<DropRow, "id"> & Pick<typeof commentCleanup.$inferInsert, "scope" | "shot">

export async function deleteRetainedDrops(
  rows: Doomed[],
  deleteKeys: (keys: string[]) => Promise<void>,
  drafts: boolean,
) {
  const token = crypto.randomUUID()
  const now = Date.now()
  const ids = sql`(SELECT value FROM json_each(${JSON.stringify(rows.map((row) => row.id))}))`
  const draft = (id: SQL, version: SQL) =>
    sql`replace(${draftPath("?", 0).slice(0, -4)}, '?', ${id}) || ${version} || '.md'`
  const markdown = sql`(SELECT id FROM drops WHERE id IN ${ids} AND kind = 'markdown')`
  const draftKeys = drafts
    ? sql`UNION SELECT ${draft(sql`id`, sql`version`)} FROM drops WHERE id IN ${markdown}
      UNION SELECT ${draft(sql`drop_id`, sql`version`)} FROM drop_versions WHERE drop_id IN ${markdown}`
    : sql.empty()
  const queue = db
    .insert(blobCleanup)
    .select(
      sql`SELECT ${token} || ':' || blob_key, blob_key, ${now} FROM (
        SELECT blob_key FROM drops WHERE id IN ${ids} AND blob_key IS NOT NULL
        UNION SELECT blob_key FROM drop_versions WHERE drop_id IN ${ids} AND blob_key IS NOT NULL
        UNION SELECT blob_key FROM drop_files WHERE drop_id IN ${ids}
        ${draftKeys}
      ) WHERE 1`,
    )
    .onConflictDoNothing()
  const threads = commentsSchema.vitehubCommentThreads
  const queueComments = db
    .insert(commentCleanup)
    .select(
      sql`SELECT doomed.value ->> 'id', doomed.value ->> 'scope', doomed.value ->> 'shot', ${now}
      FROM json_each(${JSON.stringify(rows.map(({ id, scope, shot }) => ({ id, scope, shot: Number(shot) })))}) doomed
      WHERE EXISTS (SELECT 1 FROM drops WHERE id = doomed.value ->> 'id')
        AND EXISTS (
          SELECT 1 FROM ${threads} WHERE ${threads.scope} = doomed.value ->> 'scope'
            AND (NOT doomed.value ->> 'shot' OR json_extract(${threads.metadata}, '$.dropId') = doomed.value ->> 'id')
        )`,
    )
    .onConflictDoNothing()
  const remove = db.delete(drops).where(sql`${drops.id} IN ${ids}`)
  const pending = db
    .select({ key: blobCleanup.blobKey })
    .from(blobCleanup)
    .where(like(blobCleanup.id, `${token}:%`))
  const comments = db
    .select()
    .from(commentCleanup)
    .where(sql`${commentCleanup.dropId} IN ${ids}`)
  const [, , , keys, queued] = await db.batch([queue, queueComments, remove, pending, comments])
  const chunks = chunkParameters(keys, { per: 3 })
  for (let at = 0; at < chunks.length; at += PARALLEL_KEY_CHUNKS)
    await Promise.all(
      chunks.slice(at, at + PARALLEL_KEY_CHUNKS).map((chunk) => deleteKeys(chunk.map((item) => item.key))),
    )
  return queued
}
