// Only Drop's review tools are connected. The reviewer uses the same HTTP handlers as the browser.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { migrate, settle } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { default: comments } = await import("../../server/comments.ts")
const { default: setUsername } = await import("../../server/api/me/username.put.ts")
const { default: inbox } = await import("../../server/api/inbox/index.get.ts")
const { default: threadList } = await import("../../server/api/drops/[id]/comments.get.ts")
const { default: postReply } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: deliveries } = await import("../../server/api/drops/[id]/agent-mentions.get.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: read } = await import("../../server/mcp/tools/read_drop.ts")
const { default: targets } = await import("../../server/mcp/tools/list_mention_targets.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: reply } = await import("../../server/mcp/tools/reply.ts")
const { default: mentions } = await import("../../server/mcp/tools/agent_mentions.ts")

migrate()
beforeEach(seed)
afterEach(settle)

function connect() {
  const call = mcp([publish, read, targets, chat, reply, mentions])
  return async (tool, input) => {
    const result = await call(agent, tool, input)
    assert.ok(!result.isError, result.content[0].text)
    return result.structuredContent
  }
}

test("a teammate's answer reaches the returning session once without an Inbox skill", async () => {
  const id = "doc"
  const agentKey = crypto.randomUUID()
  const writer = { agentKey, agent: { harness: "Claude Code" } }
  const renamed = await ask(mate, setUsername, "/api/me/username", { method: "PUT", body: { username: "reviewer" } })
  assert.equal(renamed.status, 200)
  const start = connect()
  await start(publish, { ...writer, previous: id, base: 1, html: "<h1>Launch</h1>", changelog: "Launch schedule" })
  const review = await start(read, { id })
  assert.equal(review.approval, null)
  assert.deepEqual(review.comments, [])
  assert.deepEqual((await start(chat, { id })).entries, [])
  const { people } = await start(targets, { id, query: "reviewer" })
  const [person] = people
  assert.equal(person.id, mate.userId)
  const request = {
    ...writer,
    id,
    message: `@${person.username} Is the demo before lunch?`,
    mentions: [person.id],
    requestId: crypto.randomUUID(),
  }
  const { messageId } = await start(chat, request)
  assert.equal((await start(chat, request)).messageId, messageId)
  await comments.flush()

  const received = await ask(mate, inbox, "/api/inbox?view=pending")
  assert.deepEqual(
    received.body.items.map((row) => [row.kind, row.id]),
    [["mention", `c:${messageId}`]],
  )
  const [thread] = (await ask(mate, threadList, "/api/drops/doc/comments", { id })).body
  assert.equal(thread.messageId, messageId)
  const response = await ask(mate, postReply, `/api/comments/${thread.id}/replies`, {
    id: thread.id,
    method: "POST",
    body: { body: "Yes, at eleven. Which room?" },
  })
  assert.equal(response.status, 200)
  await comments.flush()
  const pending = () => ask(ada, deliveries, "/api/drops/doc/agent-mentions", { id })
  const waiting = (await pending()).body
  assert.equal(waiting.pending.length, 1)
  assert.equal(waiting.pending[0].messageId, response.body.id)
  assert.ok(!JSON.stringify(waiting).includes(agentKey))

  const resume = connect()
  assert.deepEqual((await resume(mentions, { key: crypto.randomUUID() })).pending, [])
  const { pending: work } = await resume(mentions, { key: agentKey })
  assert.deepEqual(
    work.map((item) => item.id),
    [waiting.pending[0].id],
  )
  const task = { key: agentKey, delivery: work[0].id }
  const { receipt, item } = await resume(mentions, { ...task, action: "claim" })
  const [open] = (await resume(read, { id })).comments
  assert.equal(item.version, open.version)
  assert.equal(item.messageId, open.replies[0].messageId)
  assert.equal(open.resolved, false)
  const answer = {
    ...writer,
    id,
    comment: item.comment,
    body: "Room 3.",
    requestId: crypto.randomUUID(),
    resolve: true,
  }
  const sent = await resume(reply, answer)
  assert.equal(sent.resolved, true)
  const { entries } = await resume(chat, { id })
  assert.deepEqual(
    entries.map((entry) => entry.messageId),
    [messageId, response.body.id, sent.messageId],
  )
  assert.equal(entries[0].resolved, true)
  assert.equal((await resume(read, { id })).approval, null)
  assert.equal((await resume(mentions, { ...task, action: "ack", receipt })).acknowledged, true)
  assert.deepEqual((await connect()(mentions, { key: agentKey })).pending, [])
  assert.deepEqual((await pending()).body.pending, [])
})
