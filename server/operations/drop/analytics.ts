import { sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { defineOperation } from "vite-hub/operations"
import { DAY_MS } from "../../../shared/expiry"
import type { DropKind } from "../../../shared/types"

interface Publication {
  day: number
  kind: DropKind
  source: "browser" | "explicit" | "implicit" | "unknown"
  published: number
  eligible: number
  opened: number
}

export default defineOperation({
  description: "Count first publications and first-day owner openings by UTC day, format and source.",
  kind: "read",
  input: v.strictObject({ days: v.picklist([7, 30]) }),
  async run({ days }) {
    const now = Date.now()
    const until = Math.floor(now / DAY_MS) * DAY_MS
    const rows = await db.all<Publication>(sql`
      WITH RECURSIVE tree(id, kind) AS (
        SELECT id, kind FROM drops WHERE parent_id IS NULL AND trashed_at IS NULL AND quarantined_at IS NULL
        UNION ALL
        SELECT d.id, d.kind FROM drops d JOIN tree t ON t.id = d.parent_id
        WHERE t.kind = 'folder' AND d.trashed_at IS NULL AND d.quarantined_at IS NULL
      ), firsts AS (
        SELECT coalesce(v.created_at, d.created_at) AS published_at, coalesce(v.kind, d.kind) AS kind,
          CASE WHEN coalesce(v.actor_kind, d.actor_kind) = 'browser' THEN 'browser'
               ELSE coalesce(d.publication_intent, 'unknown') END AS source,
          d.owner_first_opened_at AS opened_at, d.publication_intent IS NOT NULL AS tracked
        FROM tree t JOIN drops d ON d.id = t.id
        LEFT JOIN drop_versions v ON v.drop_id = d.id AND v.version = 1
        WHERE t.kind != 'folder' AND d.role IS NULL AND NOT d.draft_image
      )
      SELECT cast(published_at / ${DAY_MS} AS integer) * ${DAY_MS} AS day, kind, source, count(*) AS published,
        count(*) FILTER (WHERE tracked AND published_at <= ${now - DAY_MS}) AS eligible,
        count(*) FILTER (WHERE tracked AND published_at <= ${now - DAY_MS}
          AND opened_at >= published_at AND opened_at < published_at + ${DAY_MS}) AS opened
      FROM firsts WHERE published_at >= ${until - days * DAY_MS} AND published_at < ${until}
      GROUP BY day, kind, source ORDER BY day, kind, source
    `)
    return { until, rows }
  },
})
