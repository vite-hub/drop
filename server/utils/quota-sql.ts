import { sql, type SQL } from "drizzle-orm"
import { chunkParameters } from "vite-hub/database"
import { dropFiles } from "../databases/default/drops.ts"

export const QUOTA_RESERVATION_TTL_MS = 15 * 60 * 1000

export function bindQuotaSQL(query: string, values: unknown[]): SQL {
  const parts = query.split("?")
  return sql.join(
    parts.flatMap((part, index) => (index < values.length ? [sql.raw(part), sql`${values[index]}`] : [sql.raw(part)])),
    sql.raw(""),
  )
}

export const appFileChunks = (rows: (typeof dropFiles.$inferInsert)[]) => chunkParameters(rows, { per: dropFiles })

const trashed = `trashed(id) AS (
  SELECT id FROM drops WHERE owner_id = (SELECT owner FROM scope) AND trashed_at IS NOT NULL
  UNION SELECT d.id FROM drops d JOIN trashed t ON d.parent_id = t.id
)`

export const trashUsageSQL = `WITH RECURSIVE scope AS (SELECT ? AS owner), ${trashed}, retained AS (
  SELECT id, size, trashed_at, kind FROM drops WHERE owner_id = (SELECT owner FROM scope) AND id IN (SELECT id FROM trashed)
)
SELECT min(trashed_at) AS oldest,
  coalesce(sum(CASE WHEN kind != 'app' THEN size END), 0)
    + (SELECT coalesce(sum(size), 0) FROM drop_versions WHERE drop_id IN (SELECT id FROM retained) AND kind != 'app')
    + (SELECT coalesce(sum(size), 0) FROM drop_files WHERE drop_id IN (SELECT id FROM retained)) AS bytes
FROM retained`

const usageCTE = `WITH RECURSIVE scope AS (SELECT ? AS owner, ? AS month, ? AS cutoff), ${trashed}, usage AS (
  SELECT
    (SELECT count(*) FROM drops d WHERE owner_id = (SELECT owner FROM scope) AND kind != 'folder' AND d.id NOT IN (SELECT id FROM trashed)
      AND (parent_id IS NULL OR EXISTS (SELECT 1 FROM drops f WHERE f.id = d.parent_id AND f.kind = 'folder')))
      + (SELECT coalesce(sum(drops), 0) FROM quota_reservations WHERE owner_id = (SELECT owner FROM scope) AND committed = 0 AND created_at >= (SELECT cutoff FROM scope)) AS drops,
    (SELECT coalesce(sum(size), 0) FROM drops WHERE owner_id = (SELECT owner FROM scope) AND kind != 'app')
      + (SELECT coalesce(sum(v.size), 0) FROM drop_versions v JOIN drops d ON d.id = v.drop_id WHERE d.owner_id = (SELECT owner FROM scope) AND v.kind != 'app')
      + (SELECT coalesce(sum(f.size), 0) FROM drop_files f JOIN drops d ON d.id = f.drop_id WHERE d.owner_id = (SELECT owner FROM scope))
      + (SELECT coalesce(sum(size), 0) FROM code_images WHERE owner_id = (SELECT owner FROM scope))
      + (SELECT coalesce(sum(bytes), 0) FROM quota_reservations WHERE owner_id = (SELECT owner FROM scope) AND committed = 0 AND created_at >= (SELECT cutoff FROM scope)) AS bytes,
    (SELECT coalesce(sum(writes), 0) FROM quota_reservations WHERE owner_id = (SELECT owner FROM scope) AND month = (SELECT month FROM scope) AND (committed = 1 OR created_at >= (SELECT cutoff FROM scope))) AS writes
)`
export const usageSQL = `${usageCTE} SELECT * FROM usage`
export const reserveSQL = `${usageCTE}
  INSERT INTO quota_reservations (id, owner_id, month, drops, bytes, writes, target_id, created_at)
  SELECT ?, (SELECT owner FROM scope), (SELECT month FROM scope), ?, ?, ?, ?, ? FROM usage
  WHERE (? = 0 OR drops + ? <= max(drops, ?)) AND (? = 0 OR bytes + ? <= max(bytes, ?)) AND (? = 0 OR writes + ? <= ?)
  RETURNING id`
