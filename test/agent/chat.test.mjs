// The chat tool: one stream of what was said on a drop, read and written by the owner's agent.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { insertVersion, migrate, queries, settle, sql } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")

migrate()
beforeEach(seed)
afterEach(settle)

const call = mcp([publish, chat])
const version = () => sql.prepare("SELECT version FROM drops WHERE id = 'doc'").get().version
const poll = (id, question) => `::poll{#${id}}\n${question}\n\n- [ ] Tabs\n- [ ] Sidebar\n::`
const next = (decisions) =>
  call(agent, publish, { previous: "doc", base: version(), html: "<h1>Report</h1>", note: "Next", decisions })
const comment = (who, body, extra = {}) =>
  ask(who, commentsPost, "/api/drops/doc/comments", {
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body, ...extra },
    id: "doc",
  })
const answer = (who, question, options) =>
  ask(who, pick, "/api/drops/doc/decision", { method: "PUT", body: { question, options }, id: "doc" })
const read = async (input = {}) => (await call(agent, chat, { id: "doc", ...input })).structuredContent
const brief = (entries) =>
  entries.map((entry) =>
    entry.kind === "question"
      ? `question ${entry.question}${entry.open ? "" : " closed"}`
      : entry.kind === "answer"
        ? `${entry.authorRole} answered ${entry.question}: ${entry.choices.join()}`
        : `${entry.authorRole}${entry.replyTo ? ` re ${JSON.stringify(entry.replyTo)}` : ""}: ${entry.body}`,
  )

test("messages, replies, questions and answers come back in the order they were said", async () => {
  assert.equal((await comment(ada, "Make the title bigger")).status, 200)
  const posted = await call(agent, chat, { id: "doc", message: "On it.", comment: 1 })
  assert.ok(!posted.isError, posted.content?.[0]?.text)
  assert.ok(!(await next(poll("layout", "Which layout?"))).isError)
  assert.equal((await answer(ada, "layout", [1])).status, 200)
  assert.ok(!(await call(agent, chat, { id: "doc", message: "Sidebar it is.", question: "layout" })).isError)
  assert.ok(!(await call(agent, chat, { id: "doc", message: "Done, the title is bigger." })).isError)
  const { entries, cursor } = await read()
  assert.deepEqual(brief(entries), [
    "owner: Make the title bigger",
    'agent re {"comment":1}: On it.',
    "question layout",
    "owner answered layout: Sidebar",
    'agent re {"question":"layout"}: Sidebar it is.',
    "agent: Done, the title is bigger.",
  ])
  assert.equal(cursor, entries.at(-1).at)
  assert.deepEqual((await read({ since: cursor })).entries, [])
})

test("a newer question supersedes the one it replaces", async () => {
  await next(poll("layout", "Which layout?"))
  await next(poll("color", "Which color?"))
  assert.deepEqual(brief((await read()).entries), ["question layout closed", "question color"])
})

test("chat only loads history from the revision before the first newer question", async () => {
  const decisions = JSON.stringify([{ id: "layout", question: "Which layout?", options: [{ title: "Tabs" }] }])
  for (let i = 1; i <= 100; i++) insertVersion("doc", i, { decisions })
  insertVersion("doc", 102, { decisions })
  insertVersion("doc", 103)
  insertVersion("doc", 104, { decisions })
  sql.exec("UPDATE drops SET version = 105, created_at = 105 WHERE id = 'doc'")

  queries.length = 0
  const { entries, cursor } = await read({ since: 100 })
  assert.deepEqual(brief(entries), ["question layout closed"])
  assert.equal(entries[0].version, 104)
  assert.equal(cursor, 104)
  const history = queries.find(({ query }) => query.includes('from "drop_versions"'))
  assert.deepEqual(
    sql
      .prepare(history.query)
      .all(...history.params)
      .map((row) => row.version),
    [100, 102, 103, 104],
  )
  assert.deepEqual((await read({ since: cursor })).entries, [])
})

test("anchored comments show in the stream with where they point", async () => {
  await comment(ada, "This heading", { kind: "area", selector: "h1", ow: 10, oh: 10 })
  const [entry] = (await read()).entries
  assert.equal(entry.comment, 1)
  assert.match(entry.on, /h1/)
})

test("reading writes nothing, and a reply needs words and one target", async () => {
  assert.deepEqual((await read()).entries, [])
  assert.equal((await call(agent, chat, { id: "doc", comment: 1 })).isError, true)
  await comment(ada, "Hi")
  const both = await call(agent, chat, { id: "doc", message: "x", comment: 1, question: "layout" })
  assert.equal(both.isError, true)
  assert.equal((await read()).entries.length, 1)
})

test("someone who can't see the drop reads nothing", async () => {
  sql.exec("UPDATE drops SET share = 'private' WHERE id = 'doc'")
  const refused = await call({ ...mate, actorKind: "agent" }, chat, { id: "doc" })
  assert.equal(refused.isError, true)
})

test("same-id poll changes preserve the original answer and advance the cursor once", async () => {
  const first = poll("layout", "Which layout?")
  const revised = first.replace("Sidebar", "Drawer").replace("Tabs", "Sidebar")
  await next(first)
  const original = version()
  await answer(ada, "layout", [0])
  const { cursor } = await read()
  await next(revised)
  const change = await read({ since: cursor })
  assert.deepEqual(brief(change.entries), ["question layout"])
  assert.deepEqual(change.entries[0].options, ["Sidebar", "Drawer"])
  assert.equal(change.entries[0].version, version())
  await next(revised)
  assert.deepEqual((await read({ since: change.cursor })).entries, [])
  const { entries } = await read()
  assert.deepEqual(brief(entries), ["question layout closed", "owner answered layout: Tabs", "question layout"])
  assert.deepEqual(entries[0].options, ["Tabs", "Sidebar"])
  assert.equal(entries[0].version, original)
  assert.equal(entries[1].version, original)
  assert.equal(entries[1].body, "Which layout?")
})

test("incremental chat loads only newer question replies but keeps earlier votes for access", async () => {
  await next(poll("layout", "Which layout?"))
  const since = (await read()).cursor + 60_000
  const post = sql.prepare(
    "INSERT INTO drop_pick_messages (id, drop_id, question_id, user_id, body, version, at, edited_at) VALUES (?, 'doc', 'layout', 'ada', ?, 2, ?, ?)",
  )
  post.run("old", "Edited", since, since + 2)
  post.run("a", "First", since + 1, null)
  post.run("b", "Second", since + 1, null)
  const reader = { ...mate, actorKind: "agent" }
  const changes = async () => (await call(reader, chat, { id: "doc", since })).structuredContent
  assert.deepEqual((await changes()).entries, [])
  assert.equal((await answer(mate, "layout", [0])).status, 200)
  const { entries, cursor } = await changes()
  assert.deepEqual(
    entries.map((entry) => entry.body),
    ["First", "Second"],
  )
  assert.equal(cursor, since + 1)
  queries.length = 0
  assert.deepEqual(
    (await read({ since })).entries.map((entry) => entry.messageId),
    ["a", "b"],
  )
  const messages = queries.find(({ query }) => query.includes('from "drop_pick_messages"'))
  assert.equal(sql.prepare(messages.query).all(...messages.params).length, 2)
  assert.deepEqual((await read({ since: cursor })).entries, [])
})

test("an earlier reply still shows a non-voter that a revised question is closed", async () => {
  await next(poll("layout", "Which layout?"))
  const since = (await read()).cursor
  sql.exec(`INSERT INTO drop_pick_messages (id, drop_id, question_id, user_id, body, version, at)
    VALUES ('reply', 'doc', 'layout', 'mate', 'Done', 2, ${since});
    INSERT INTO drop_pick_resolutions (drop_id, question_id, user_id, at) VALUES ('doc', 'layout', 'mate', ${since})`)
  await next(poll("layout", "Which layout now?"))
  const result = await call({ ...mate, actorKind: "agent" }, chat, { id: "doc", since })
  assert.deepEqual(brief(result.structuredContent.entries), ["question layout closed"])
})
