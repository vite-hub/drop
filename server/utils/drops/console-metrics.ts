import { not, sql } from "drizzle-orm"
import { H3Event } from "vite-hub/server"
import { expiryPolicy, inTrash } from "../expiry"

export function activePublications(now: number, event: unknown) {
  const active = not(inTrash(expiryPolicy(event instanceof H3Event ? event : undefined).days, now))
  return sql`WITH RECURSIVE active AS NOT MATERIALIZED (
    SELECT * FROM drops NOT INDEXED WHERE quarantined_at IS NULL AND ${active}
  ), folders AS MATERIALIZED (
    SELECT id, parent_id FROM active WHERE kind = 'folder'
  ), tree(id) AS (
    SELECT id FROM folders WHERE parent_id IS NULL
    UNION ALL
    SELECT f.id FROM folders f JOIN tree t ON t.id = f.parent_id
  ), publications AS (
    SELECT * FROM active
    WHERE kind != 'folder' AND role IS NULL AND NOT draft_image
      AND (parent_id IS NULL OR parent_id IN (SELECT id FROM tree))
  )`
}
