import { eq, lte, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { dropRuntimeErrors, type DropRuntimeError } from "../databases/default/drops"

const MAX_ERRORS = 20

export async function recordRuntimeErrors(
  dropId: string,
  version: number,
  reports: Omit<DropRuntimeError, "count" | "lastAt">[],
) {
  const now = Date.now()
  const errors = sql`(
    SELECT json_group_array(json_set(value, '$.count', total, '$.lastAt', stamp))
    FROM (
      SELECT value, sum(occurrences) AS total, max(reportedAt) AS stamp
      FROM (
        SELECT key AS position, value, value ->> 'count' AS occurrences, value ->> 'lastAt' AS reportedAt
        FROM ${dropRuntimeErrors}, json_each(${dropRuntimeErrors.errors})
        WHERE ${dropRuntimeErrors.dropId} = ${dropId} AND ${dropRuntimeErrors.version} = ${version}
        UNION ALL
        SELECT key + ${MAX_ERRORS}, value, 1, ${now} FROM json_each(${JSON.stringify(reports)})
      )
      GROUP BY value -> 'kind', value -> 'message', value -> 'source', value -> 'page'
      ORDER BY stamp DESC, min(position)
      LIMIT ${MAX_ERRORS}
    )
  )`
  const [stored] = await db
    .insert(dropRuntimeErrors)
    .values({ dropId, version, errors, updatedAt: now })
    .onConflictDoUpdate({
      target: dropRuntimeErrors.dropId,
      set: {
        version,
        errors: sql`excluded.errors`,
        updatedAt: sql`max(${dropRuntimeErrors.updatedAt}, excluded.updated_at)`,
      },
      setWhere: lte(dropRuntimeErrors.version, version),
    })
    .returning({ errors: dropRuntimeErrors.errors })
  return stored?.errors
}

export async function runtimeErrors(dropId: string, version: number): Promise<DropRuntimeError[]> {
  const [entry] = await db.select().from(dropRuntimeErrors).where(eq(dropRuntimeErrors.dropId, dropId)).limit(1)
  return entry?.version === version ? entry.errors : []
}
