import { sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { defineOperation } from "vite-hub/operations"
import type { DropKind } from "../../../shared/types"

interface StoredFiles {
  category: "current" | "history" | "apps" | "images"
  kind: DropKind
  items: number
  bytes: number
}

export default defineOperation({
  description: "Measure retained storage by format, including revisions, trash, app files and code images.",
  kind: "read",
  input: v.strictObject({}),
  run: () =>
    db.all<StoredFiles>(sql`
    SELECT 'current' AS category, kind, count(*) AS items, sum(size) AS bytes
    FROM drops WHERE kind NOT IN ('app', 'folder') GROUP BY kind
    UNION ALL
    SELECT 'history', kind, count(*), sum(size) FROM drop_versions WHERE kind != 'app' GROUP BY kind
    UNION ALL
    SELECT 'apps', 'app', count(*), sum(size) FROM drop_files HAVING count(*) > 0
    UNION ALL
    SELECT 'images', 'image', count(*), sum(size) FROM code_images HAVING count(*) > 0
    ORDER BY bytes DESC, category, kind
  `),
})
