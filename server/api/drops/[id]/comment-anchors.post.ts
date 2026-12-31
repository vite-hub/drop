import { and, eq, sql } from "drizzle-orm"
import { commentsSchema } from "vite-hub/comments/database"
import { db } from "vite-hub/database"
import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { drops } from "../../../databases/default/index"
import { findDrop, liveEditable } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

const block = /^(?:p|h[1-6]|ul|ol|li|blockquote|pre|table|tbody|tr|th|td)(?::nth-of-type\([1-9]\d*\))?$/
const selector = v.pipe(
  v.string(),
  v.maxLength(1024),
  v.check((value) => {
    const [root, ...parts] = value.split(" > ")
    return root === "article" && parts.every((part) => block.test(part))
  }),
)

export default defineValidatedHandler({
  validate: {
    body: v.strictObject({
      revision: v.string(),
      anchors: v.pipe(v.array(v.strictObject({ id: v.string(), selector: v.nullable(selector) })), v.maxLength(500)),
    }),
  },
  async handler(event) {
    const id = await routeId(event)
    const who = await requireIdentity(event)
    const drop = await findDrop(id, event)
    if (!drop || !liveEditable(drop, who)) throw new HTTPError({ status: 404 })
    const { revision, anchors } = await event.req.json()
    if (!drop.publishToken || revision !== drop.blobKey) throw new HTTPError({ status: 409 })
    // Keep the author's original quote and selector for earlier versions.
    const threads = commentsSchema.vitehubCommentThreads
    const input = JSON.stringify(anchors)
    await db
      .update(threads)
      .set({
        metadata: sql`json_set(${threads.metadata}, '$.mappedVersion', ${drop.version}, '$.mappedSelector',
        (select json_extract(value, '$.selector') from (select value from json_each(${input})) where json_extract(value, '$.id') = ${threads.id}))`,
      })
      .where(
        and(
          eq(threads.subjectKind, "drop"),
          eq(threads.subjectId, id),
          sql`json_extract(${threads.metadata}, '$.kind') = 'text'`,
          sql`${threads.id} in (select json_extract(value, '$.id') from json_each(${input}))`,
          sql`exists (select 1 from ${drops} where ${drops.id} = ${id} and ${drops.blobKey} = ${revision})`,
        ),
      )
    return { ok: true }
  },
})
