// read_drop tells the owner's agents which private messages nobody has answered.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, settle } from "../cost/harness.mjs"
import { ada, agent, ask, boss, mate, mcp, seed } from "./people.mjs"

const { default: messagePost } = await import("../../server/api/drops/[id]/agent/messages/index.post.ts")
const { default: messageDelete } = await import("../../server/api/drops/[id]/agent/messages/[messageId].delete.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: replyTool } = await import("../../server/mcp/tools/reply.ts")

const SECRET = "Use the purple header"

migrate()
beforeEach(seed)
afterEach(settle)

const call = mcp([readDrop, replyTool])
const read = (who, id = "doc") => call(who, readDrop, { id })
const send = async (id = "doc") =>
  (
    await ask(ada, messagePost, `/api/drops/${id}/agent/messages`, {
      method: "POST",
      body: { body: SECRET, requestId: crypto.randomUUID() },
      id,
    })
  ).body.message

test("read_drop lists the owner's unanswered messages by id and time, and tells nobody else", async () => {
  insertDrop("site", {
    owner_id: "ada",
    kind: "site",
    blob_key: null,
    site_url: "https://example.com",
    share: "public",
  })
  const outsiders = [mate, boss, { ...mate, userId: "reader", teams: {} }]
  for (const id of ["doc", "site"]) {
    const before = await Promise.all(outsiders.map((who) => read(who, id)))
    const message = await send(id)
    const { content, structuredContent } = await read(agent, id)
    assert.deepEqual(structuredContent.privateMessages, [
      { messageId: message.id, sentAt: new Date(message.createdAt).toISOString() },
    ])
    assert.ok(content[0].text.includes(message.id))
    assert.ok(!JSON.stringify({ content, structuredContent }).includes(SECRET))
    for (const [index, who] of outsiders.entries()) {
      const after = JSON.stringify(await read(who, id))
      assert.ok(!before[index].isError)
      assert.ok(!after.includes(message.id) && !/private ?messages/i.test(after), who.userId)
    }
  }
})

test("an answered or cancelled message is no longer listed", async () => {
  const [answered, cancelled, open] = [await send(), await send(), await send()]
  await call(agent, replyTool, { id: "doc", message: answered.id, body: "Done" })
  await ask(ada, messageDelete, `/api/drops/doc/agent/messages/${cancelled.id}`, {
    method: "DELETE",
    id: "doc",
    messageId: cancelled.id,
  })
  const { structuredContent } = await read(agent)
  assert.deepEqual(
    structuredContent.privateMessages.map(({ messageId }) => messageId),
    [open.id],
  )
  await call(agent, replyTool, { id: "doc", message: open.id, body: "Done" })
  const { content, structuredContent: rest } = await read(agent)
  assert.ok(!("privateMessages" in rest))
  assert.ok(!content[0].text.includes("Private messages"))
})
