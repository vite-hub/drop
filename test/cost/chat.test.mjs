import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { sql, queries, migrate, reset, insertDrop, who } from "./harness.mjs"
const { addThread } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { chatOf } = await import("../../server/utils/chat.ts")
migrate()

async function seed(n) {
  reset()
  insertDrop("plan")
  const drop = await findDrop("plan")
  const first = await addThread(drop, {
    fields: {
      kind: "page",
      selector: "",
      ox: 0,
      oy: 0,
      ow: 0,
      oh: 0,
      quote: null,
      label: null,
      page: null,
      elementX: null,
      elementY: null,
    },
    body: "First",
    author: { id: "owner", name: "Owner" },
  })
  sql.exec(`
    UPDATE vitehub_comment_threads SET created_at=1, updated_at=1;
    UPDATE vitehub_comment_messages SET created_at=1;
    WITH RECURSIVE numbers(i) AS (VALUES(2) UNION ALL SELECT i+1 FROM numbers WHERE i < ${n})
    INSERT INTO vitehub_comment_threads
      (id, scope, n, subject_kind, subject_id, anchor, metadata, revision, status, author_id, created_at, updated_at)
    SELECT 'thread-' || i, scope, i, subject_kind, subject_id, anchor, metadata, revision,
      'resolved', author_id, i, i
    FROM vitehub_comment_threads CROSS JOIN numbers WHERE n = 1;
    INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at)
    SELECT 'm-' || n,id,'Hi','owner','Owner','[]','[]',n FROM vitehub_comment_threads WHERE n>1;
  `)
  sql.exec(
    "UPDATE vitehub_comment_threads SET status='resolved',resolved_at=n,resolved_by=json_object('id','owner','name','Owner') WHERE n>1",
  )
  return { drop, first }
}

function reply(first, at) {
  sql
    .prepare(
      "INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at) VALUES ('reply', ?, 'New', 'owner', 'Owner', '[]', '[]', ?)",
    )
    .run(first.id, at)
}

test("chat skips old message bodies and still reads a reply to the oldest comment", async () => {
  const { drop, first } = await seed(2000)
  const initial = await chatOf(drop, who)
  assert.equal(initial.more, true)
  assert.equal(initial.entries.length, 200)
  assert.equal(initial.entries.at(-1).resolved, true)
  assert.equal(initial.cursor, 2000)
  queries.length = 0
  assert.deepEqual(await chatOf(drop, who, 2000), { entries: [], cursor: 2000, more: false })
  assert.ok(!queries.some(({ query }) => query.includes('"body"') && query.includes("vitehub_comment_messages")))
  reply(first, 2001)
  const next = await chatOf(drop, who, 2000)
  assert.equal(next.cursor, 2001)
  assert.deepEqual(
    next.entries.map((e) => [e.replyTo, e.body]),
    [[{ comment: 1 }, "New"]],
  )
})

test("chat uses creation times and keeps version and ordering rules when threads change together", async () => {
  const { drop, first } = await seed(3)
  sql.exec(`
    UPDATE vitehub_comment_messages SET body='Edited', edited_at=20 WHERE thread_id='thread-2';
    UPDATE vitehub_comment_threads SET updated_at=20 WHERE n=2;
    UPDATE vitehub_comment_threads SET revision=2 WHERE n=3;
  `)
  assert.deepEqual(await chatOf(drop, who, 2), { entries: [], cursor: 2, more: false })
  const resolved = await chatOf(drop, who, 1)
  assert.deepEqual(
    resolved.entries.map(({ body, resolved, at }) => [body, resolved, at]),
    [["Edited", true, 2]],
  )
  reply(first, 3)
  const [old, current] = await Promise.all([chatOf(drop, who, 2), chatOf({ ...drop, version: 2 }, who, 2)])
  assert.deepEqual(
    old.entries.map((entry) => entry.body),
    ["New"],
  )
  assert.deepEqual(
    current.entries.map((entry) => entry.body),
    ["New", "Hi"],
  )
  assert.equal(current.cursor, 3)
})
