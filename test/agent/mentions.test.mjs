import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { event, migrate, settle, sql } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { default: comments } = await import("../../server/comments.ts")
const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: comment } = await import("../../server/mcp/tools/comment.ts")
const { default: reply } = await import("../../server/mcp/tools/reply.ts")
const { default: targets } = await import("../../server/mcp/tools/list_mention_targets.ts")
const { listInbox, readInbox } = await import("../../server/utils/inbox.ts")

migrate()
beforeEach(seed)
afterEach(settle)
const call = mcp([chat, comment, reply, targets])

async function inbox(who, view = "pending") {
  await comments.flush()
  return (await listInbox(event("/api/inbox"), who, undefined, false, view)).items
}

test("an agent mentions its own user once, even after a retry while snoozed", async () => {
  const send = () => call(agent, chat, input)
  const input = { id: "doc", message: "@ada ready?", mentions: ["ada"], requestId: crypto.randomUUID() }
  const first = await send()
  assert.ok(!first.isError, first.content[0].text)
  const [item] = await inbox(ada)
  assert.equal(item?.kind, "mention")
  const { messageId, entries } = first.structuredContent
  assert.equal(item.id, `c:${messageId}`)
  assert.equal(entries[0].messageId, messageId)
  assert.deepEqual(entries[0].mentions, ["ada"])
  await readInbox(event("/api/inbox/read"), ada, [item.id], undefined, Date.now() + 60_000)
  const retry = await send()
  assert.equal(retry.structuredContent.messageId, messageId)
  assert.equal(retry.structuredContent.entries.length, 1)
  assert.deepEqual(await inbox(ada), [])
  assert.deepEqual(
    (await inbox(ada, "snoozed")).map((one) => one.id),
    [item.id],
  )
})

test("human self mentions stay silent even with declared agent metadata", async () => {
  const response = await ask(ada, commentsPost, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: "@ada", mentions: ["ada"], agent: "Codex" },
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await inbox(ada), [])
})

test("lookup includes eligible teammates before a comment, and a writer outside the circle can reach their own user", async () => {
  const lookup = (who, query) => call(who, targets, { id: "doc", query })
  const { people } = (await lookup(agent)).structuredContent
  assert.deepEqual(
    people.map(({ id }) => id),
    ["ada", "mate"],
  )
  assert.equal(people[0].self, true)
  assert.ok(!JSON.stringify(people).includes("example.com"))
  assert.deepEqual((await lookup(agent, "@ma")).structuredContent.people, [people[1]])
  sql.exec("DELETE FROM member WHERE user_id = 'mate'")
  const other = { ...mate, teams: {}, actorKind: "agent" }
  const own = (await lookup(other)).structuredContent.people.find((person) => person.self)
  assert.equal(own.id, "mate")
  const sent = await call(other, chat, { id: "doc", message: "@mate please check", mentions: [own.id] })
  assert.ok(!sent.isError, sent.content[0].text)
  assert.equal((await inbox(mate))[0].id, `c:${sent.structuredContent.messageId}`)
  sql.exec("UPDATE drops SET share = 'private'")
  assert.equal((await lookup(other)).isError, true)
  assert.deepEqual((await lookup(agent, "mate")).structuredContent.people, [])
  assert.deepEqual(await inbox(mate), [])
})

test("a stale, inaccessible or mismatched mention fails before sending, and bare text never notifies", async () => {
  const send = (mentions) => call(agent, chat, { id: "doc", message: "@mate hi", mentions })
  assert.equal((await send(["ada"])).isError, true)
  assert.equal((await send(["missing"])).isError, true)
  sql.exec("UPDATE drops SET share = 'private'")
  assert.equal((await send(["mate"])).isError, true)
  sql.exec("UPDATE drops SET share = 'public_edit'")
  const bare = await send()
  assert.equal(bare.structuredContent.entries.length, 1)
  assert.deepEqual(await inbox(mate), [])
})

test("comment, reply and chat use the same verified IDs and retry keys", async () => {
  sql.exec("UPDATE drops SET kind = 'markdown' WHERE id = 'doc'")
  const start = {
    id: "doc",
    base: 1,
    agent: "Codex",
    body: "@mate check this",
    mentions: ["mate"],
    requestId: crypto.randomUUID(),
  }
  const { messageId } = (await call(agent, comment, start)).structuredContent
  assert.equal((await call(agent, comment, start)).structuredContent.messageId, messageId)
  const ids = [messageId]
  for (const tool of [reply, chat]) {
    const key = tool === chat ? "message" : "body"
    const input = { id: "doc", comment: 1, [key]: "@mate again", mentions: ["mate"], requestId: crypto.randomUUID() }
    const result = await call(agent, tool, input)
    assert.ok(!result.isError, result.content[0].text)
    assert.equal((await call(agent, tool, input)).structuredContent.messageId, result.structuredContent.messageId)
    ids.push(result.structuredContent.messageId)
  }
  assert.equal(new Set(ids).size, 3)
  assert.deepEqual((await inbox(mate)).map((item) => item.id).sort(), ids.map((id) => `c:${id}`).sort())
  assert.deepEqual(await inbox(ada), [])
})
