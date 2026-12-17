import { sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { defineOperation } from "vite-hub/operations"
import type { DropKind } from "../../../shared/types"
import { activePublications } from "../../utils/drops/console-metrics"

interface StoredFiles {
  category: "current" | "history" | "apps" | "images"
  kind: DropKind
  items: number
  bytes: number
}

export default defineOperation({
  description: "Measure retained storage by format and count active tracked drops their owner has not opened.",
  kind: "read",
  mcp: { catalog: true },
  input: v.strictObject({}),
  async run(_input, { app }) {
    const [rows, unopened] = await Promise.all([
      db.all<StoredFiles>(sql`
    SELECT 'current' AS category, kind, count(*) AS items, sum(size) AS bytes
    FROM drops WHERE kind NOT IN ('app', 'folder') AND blob_key IS NOT NULL GROUP BY kind
    UNION ALL
    SELECT 'history', kind, count(*), sum(size) FROM drop_versions WHERE kind != 'app' AND blob_key IS NOT NULL GROUP BY kind
    UNION ALL
    SELECT 'apps', 'app', count(*), sum(size) FROM (SELECT size FROM drop_files UNION ALL SELECT size FROM drops WHERE kind = 'app' AND server IS NOT NULL) HAVING count(*) > 0
    UNION ALL
    SELECT 'images', 'image', count(*), sum(size) FROM code_images HAVING count(*) > 0
    ORDER BY bytes DESC, category, kind
      `),
      db.get<{ count: number }>(sql`
        ${activePublications(Date.now(), app.event)}
        SELECT count(*) AS count FROM publications
        WHERE publication_intent IS NOT NULL AND owner_first_opened_at IS NULL
      `),
    ])
    return { rows, unopened: unopened?.count ?? 0 }
  },
})
