import { not, sql } from "drizzle-orm"
import { H3Event } from "vite-hub/server"
import { expiryPolicy, inTrash } from "../expiry"

export function activePublications(now: number, event: unknown, filter = sql`1`) {
  const active = not(inTrash(expiryPolicy(event instanceof H3Event ? event : undefined).days, now))
  return sql`WITH RECURSIVE candidates AS NOT MATERIALIZED (
    SELECT rowid AS drop_rowid, parent_id, CASE WHEN kind = 'folder' THEN id END AS folder_id
    FROM drops WHERE quarantined_at IS NULL AND ${active}
      AND (kind = 'folder' OR (role IS NULL AND NOT draft_image AND ${filter}))
  ), tree AS (
    SELECT drop_rowid, folder_id FROM candidates WHERE parent_id IS NULL
    UNION ALL
    SELECT c.drop_rowid, c.folder_id FROM candidates c JOIN tree t ON t.folder_id = c.parent_id
    WHERE t.folder_id IS NOT NULL
  ), publications AS (
    SELECT d.* FROM tree t CROSS JOIN drops d ON d.rowid = t.drop_rowid WHERE t.folder_id IS NULL
  )`
}
