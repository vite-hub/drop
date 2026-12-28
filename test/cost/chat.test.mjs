import assert from "node:assert/strict"
import { test, vi } from "vite-plus/test"
import { sql, queries, planOf, migrate, reset, insertDrop, insertVersion, who } from "./harness.mjs"
const { addThread } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { chatOf } = await import("../../server/utils/chat.ts")
const { mcp } = await import("../agent/people.mjs")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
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
  return { drop: { ...drop, probeComments: true }, first }
}

function reply(first, at) {
  sql
    .prepare(
      "INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at) VALUES ('reply', ?, 'New', 'owner', 'Owner', '[]', '[]', ?)",
    )
    .run(first.id, at)
}

test("only large chats check for new messages before loading comments", async () => {
  const call = mcp([chat])
  const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
  for (const n of [10, 3999, 4000]) {
    const { first } = await seed(n)
    queries.length = 0
    await findDrop("plan")
    assert.ok(!queries.some(({ query }) => query.includes("vitehub_comment_threads")))
    if (n < 4000) reply(first, n + 1)
    queries.length = 0
    const result = await call(agent, chat, { id: "plan", since: n })
    assert.deepEqual(
      result.structuredContent.entries.map((entry) => entry.body),
      n < 4000 ? ["New"] : [],
    )
    const reads = queries.filter(({ query }) => query.includes("vitehub_comment_messages"))
    assert.equal(
      reads.some(({ query }) => query.includes("max(")),
      n === 4000,
    )
    assert.equal(
      reads.some(({ query }) => query.includes('"body"')),
      n < 4000,
    )
  }
  queries.length = 0
  const posted = await call(agent, chat, { id: "plan", since: 4000, comment: 1, message: "On it" })
  assert.equal(posted.structuredContent.entries[0].body, "On it")
  assert.ok(!queries.some(({ query }) => query.includes("vitehub_comment_messages") && query.includes("max(")))
})

test("chat checks the thread count only on the requested drop", async () => {
  await seed(4000)
  insertDrop("folder", { kind: "folder" })
  sql.exec(`
    UPDATE drops SET parent_id='folder' WHERE id='plan';
    UPDATE vitehub_comment_threads SET subject_id='folder', scope='drop:folder';
  `)
  const call = mcp([chat])
  const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
  queries.length = 0
  const result = await call(agent, chat, { id: "plan", since: 4000 })
  assert.deepEqual(result.structuredContent.entries, [])
  const lookup = queries.find(({ query }) => query.includes('from "drops"') && query.includes("drop_pick_messages"))
  const statement = sql.prepare(lookup.query)
  statement.setReturnArrays(true)
  const rows = statement.all(...lookup.params)
  assert.deepEqual(
    rows.map((row) => row.at(-1)),
    [0, 0],
  )
})

test("only the owner's chat uses the comment count hint", async () => {
  const { first } = await seed(4000)
  const call = mcp([chat])
  const reader = { ...who, userId: "other", actorKind: "agent", actorName: "Claude Code" }
  const input = { id: "plan", since: 4000 }
  queries.length = 0
  assert.deepEqual((await call(reader, chat, input)).structuredContent.entries, [])
  assert.ok(!queries.some(({ query }) => query.includes("vitehub_comment_messages") && query.includes("max(")))
  reply(first, 4001)
  assert.equal((await call(reader, chat, input)).structuredContent.entries[0].body, "New")
  sql.exec("UPDATE drops SET share='private'")
  queries.length = 0
  assert.equal((await call(reader, chat, input)).isError, true)
  assert.equal(queries.length, 1)
})

test("a new question reply lets the owner read comments directly, then idle reads still probe", async () => {
  await seed(4000)
  const call = mcp([chat])
  const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const questions = [{ id: "layout", question: "Layout?", options: [{ title: "Tabs" }] }]
  sql.prepare("UPDATE drops SET decisions=? WHERE id='plan'").run(JSON.stringify(questions))
  sql.exec(`INSERT INTO drop_pick_messages (id, drop_id, question_id, user_id, body, version, at)
    VALUES ('answer', 'plan', 'layout', 'owner', 'Tabs', 1, 4001)`)
  for (const since of [4000, 4001]) {
    queries.length = 0
    const { structuredContent } = await call(agent, chat, { id: "plan", since })
    assert.deepEqual(
      structuredContent.entries.map((entry) => entry.body),
      since === 4000 ? ["Tabs"] : [],
    )
    assert.equal(structuredContent.cursor, 4001)
    const lookup = queries.find(({ query }) => query.includes('from "drops"') && query.includes("drop_pick_messages"))
    assert.match(planOf(lookup), /drop_pick_messages_question_idx .*at>\?/)
    const probe = queries.some(({ query }) => query.includes("vitehub_comment_messages") && query.includes("max("))
    assert.equal(probe, since === 4001)
  }
})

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

test("a burst on one old thread counts once and returns the newest replies", async () => {
  const { drop, first } = await seed(4000)
  sql
    .prepare(`WITH RECURSIVE numbers(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM numbers WHERE i<10000)
      INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at)
      SELECT 'reply-' || i, ?, 'New', 'owner', 'Owner', '[]', '[]', 4000+i FROM numbers`)
    .run(first.id)
  queries.length = 0
  const result = await chatOf(drop, who, 4000)
  assert.equal(result.more, true)
  assert.equal(result.entries.length, 200)
  assert.equal(result.entries[0].messageId, "reply-9801")
  assert.equal(result.cursor, 14000)
  const probe = queries.find(({ query }) => query.includes("vitehub_comment_messages") && query.includes("max("))
  const statement = sql.prepare(probe.query)
  statement.setReturnArrays(true)
  assert.deepEqual(statement.get(...probe.params), [4000, 4000, 1])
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

for (const at of [null, 3, 4, 5]) {
  test(`chat includes a concurrent reply in another thread ${at ? `with a follow-up at ${at}` : "at the same timestamp"}`, async () => {
    const { drop, first } = await seed(2)
    reply(first, 3)
    const prepare = sql.prepare.bind(sql)
    let reads = 0
    const spy = vi.spyOn(sql, "prepare").mockImplementation((query) => {
      if (query.includes('from "vitehub_comment_threads"') && ++reads === 2) {
        const insert = prepare(
          "INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at) VALUES (?, ?, 'More', 'owner', 'Owner', '[]', '[]', ?)",
        )
        insert.run("other", "thread-2", Math.min(at ?? 3, 4))
        if (at) insert.run("later", first.id, at)
      }
      return prepare(query)
    })
    try {
      const current = await chatOf(drop, who, 2)
      const next = await chatOf(drop, who, current.cursor)
      const ids = [...current.entries, ...next.entries].map((entry) => entry.messageId).sort()
      assert.deepEqual(ids, at ? ["later", "other", "reply"] : ["other", "reply"])
      assert.equal(next.cursor, at ?? 3)
    } finally {
      spy.mockRestore()
    }
  })
}

test("idle chat preserves the full read limit", async () => {
  const { drop } = await seed(10_001)
  await assert.rejects(chatOf(drop, who, 10_001), (error) => error.status === 503)
  sql.exec("DELETE FROM vitehub_comment_threads WHERE n=10001")
  assert.deepEqual(await chatOf(drop, who, 10_001), { entries: [], cursor: 10_001, more: false })
}, 30000)

for (const historical of [false, true]) {
  test(`an idle comment read cannot advance past a reply tied with a ${historical ? "past question" : "question reply"}`, async () => {
    const { drop, first } = await seed(2)
    const decisions = [{ id: "layout", question: "Layout?", options: [{ title: "Tabs" }] }]
    if (historical) {
      insertVersion(drop.id, 1, { created_at: 3, decisions: JSON.stringify(decisions) })
      drop.version = 2
      drop.createdAt = 4
    } else {
      drop.decisions = decisions
      sql.exec(`INSERT INTO drop_pick_messages (id, drop_id, question_id, user_id, body, version, at)
        VALUES ('answer', 'plan', 'layout', 'owner', 'Tabs', 1, 3)`)
    }
    const prepare = sql.prepare.bind(sql)
    let wrote = false
    const spy = vi.spyOn(sql, "prepare").mockImplementation((query) => {
      const statement = prepare(query)
      if (!wrote && query.includes('from "vitehub_comment_threads"')) {
        const all = statement.all.bind(statement)
        statement.all = (...args) => {
          const rows = all(...args)
          wrote = true
          reply(first, 3)
          return rows
        }
      }
      return statement
    })
    try {
      const result = await chatOf(drop, who, 2)
      assert.equal(wrote, true)
      assert.equal(result.cursor, 3)
      assert.deepEqual(
        result.entries.map((entry) => entry.body),
        ["New", historical ? "Layout?" : "Tabs"],
      )
      assert.deepEqual((await chatOf(drop, who, result.cursor)).entries, [])
    } finally {
      spy.mockRestore()
    }
  })
}
