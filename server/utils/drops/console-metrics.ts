import { not, sql } from "drizzle-orm"
import { H3Event } from "vite-hub/server"
import { expiryPolicy, inTrash } from "../expiry"

export function activePublications(now: number, event: unknown) {
  const active = not(inTrash(expiryPolicy(event instanceof H3Event ? event : undefined).days, now))
  return sql`WITH RECURSIVE tree(id, kind) AS (
    SELECT id, kind FROM drops WHERE parent_id IS NULL AND ${active} AND quarantined_at IS NULL
    UNION ALL
    SELECT d.id, d.kind FROM drops d JOIN tree t ON t.id = d.parent_id
    WHERE t.kind = 'folder' AND d.trashed_at IS NULL AND d.quarantined_at IS NULL
  ), publications AS (
    SELECT d.* FROM tree t JOIN drops d ON d.id = t.id
    WHERE t.kind != 'folder' AND d.role IS NULL AND NOT d.draft_image
  )`
}
