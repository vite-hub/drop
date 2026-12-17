import { sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { defineOperation } from "vite-hub/operations"
import { DAY_MS } from "../../../shared/expiry"
import type { DropKind } from "../../../shared/types"
import { activePublications } from "../../utils/drops/console-metrics"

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
  mcp: { catalog: true },
  input: v.strictObject({ days: v.picklist([7, 30]) }),
  async run({ days }, { app }) {
    const now = Date.now()
    const until = Math.floor(now / DAY_MS) * DAY_MS
    const rows = await db.all<Publication>(sql`
      ${activePublications(now, app.event)}, firsts AS (
        SELECT coalesce(v.created_at, d.created_at) AS published_at, coalesce(v.kind, d.kind) AS kind,
          CASE coalesce(v.actor_kind, d.publication_actor_kind, CASE WHEN d.version = 1 THEN d.actor_kind END)
            WHEN 'browser' THEN 'browser'
            WHEN 'agent' THEN coalesce(d.publication_intent, 'unknown')
            ELSE 'unknown' END AS source,
          d.owner_first_opened_at AS opened_at, d.publication_intent IS NOT NULL AS tracked
        FROM publications d
        LEFT JOIN drop_versions v ON v.drop_id = d.id AND v.version = 1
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
