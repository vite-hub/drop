import { and, eq, sql } from "drizzle-orm"
import { commentsSchema } from "vite-hub/comments/database"
import { db } from "vite-hub/database"
import { QuoteContextSchema } from "#shared/schemas"
import * as v from "valibot"
import { drops } from "../../databases/default/index"

const block = /^(?:p|h[1-6]|ul|ol|li|blockquote|pre|table|tbody|tr|th|td)(?::nth-of-type\([1-9]\d*\))?$/
const selector = v.pipe(
  v.string(),
  v.maxLength(1024),
  v.check((value) => {
    const [root, ...parts] = value.split(" > ")
    return root === "article" && parts.every((part) => block.test(part))
  }),
)

export const commentPosition = v.object({ selector, quoteContext: QuoteContextSchema })
const anchor = v.nullable(v.union([selector, commentPosition]))

export function commentAnchorWrites(
  id: string,
  version: number,
  revision: string | null,
  fields?: Record<string, unknown>,
  resourceGuard?: ReturnType<typeof eq>,
) {
  if (!revision || !fields) return []
  const anchors = Object.entries(fields).flatMap(([key, value]) => {
    if (!key.startsWith("anchor:")) return []
    const parsed = v.safeParse(anchor, value)
    if (!parsed.success) return []
    const position = parsed.output
    return [
      { id: key.slice(7), position: position && typeof position === "object" ? JSON.stringify(position) : position },
    ]
  })
  const writes = []
  for (let index = 0; index < anchors.length; index += 500) {
    const threads = commentsSchema.vitehubCommentThreads
    const input = JSON.stringify(anchors.slice(index, index + 500))
    writes.push(
      db
        .update(threads)
        .set({
          metadata: sql`json_set(${threads.metadata}, ${`$."anchor:${version}"`},
        (select json_extract(value, '$.position') from (select value from json_each(${input})) where json_extract(value, '$.id') = ${threads.id}))`,
        })
        .where(
          and(
            eq(threads.subjectKind, "drop"),
            eq(threads.subjectId, id),
            sql`json_extract(${threads.metadata}, '$.kind') = 'text'`,
            sql`${threads.id} in (select json_extract(value, '$.id') from json_each(${input}))`,
            sql`exists (select 1 from ${drops} where ${and(eq(drops.id, id), eq(drops.blobKey, revision), resourceGuard)})`,
          ),
        ),
    )
  }
  return writes
}

export function restoreCommentAnchors(id: string, version: number, revision: string) {
  const threads = commentsSchema.vitehubCommentThreads
  const source = `$."anchor:${version - 2}"`
  return db
    .update(threads)
    .set({
      metadata: sql`json_set(${threads.metadata}, ${`$."anchor:${version}"`}, json_extract(${threads.metadata}, ${source}))`,
    })
    .where(
      and(
        eq(threads.subjectKind, "drop"),
        eq(threads.subjectId, id),
        sql`json_type(${threads.metadata}, ${source}) is not null`,
        sql`exists (select 1 from ${drops} where ${drops.id} = ${id} and ${drops.blobKey} = ${revision})`,
      ),
    )
}
