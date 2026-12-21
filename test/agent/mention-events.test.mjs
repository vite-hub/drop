// The MCP Events extension on Drop's real MCP server, over the 2026-07-28 wire.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { migrate, settle, sql, state } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: assign } = await import("../../server/api/drops/[id]/agent-mentions.put.ts")

migrate()
beforeEach(seed)
afterEach(settle)

const EVENTS = "io.modelcontextprotocol/events"
const key = crypto.randomUUID()
const other = crypto.randomUUID()
const mateAgent = { ...mate, actorKind: "agent", actorName: "Codex" }
const call = mcp([sessions, chat])

async function rpc(who, method, params = {}, mcpName = params.name) {
  state.who = who
  const event = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer test",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method,
        ...(mcpName ? { "mcp-name": mcpName } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": { extensions: { [EVENTS]: {} } },
          },
        },
      }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  const response = await toResponse(await mcpFor("https://drop.example").mcp(event), event)
  const text = await response.text()
  return { status: response.status, ...JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1]) }
}

const request = (cursor, { key: agentKey = key, ...extra } = {}) => ({
  name: "agent.mentioned",
  arguments: { key: agentKey },
  cursor,
  ...extra,
})
async function poll(cursor, extra, who = agent) {
  const { result, error } = await rpc(who, "events/poll", request(cursor, extra))
  assert.ok(result, JSON.stringify(error))
  return result
}
async function run(tool, input, who = agent) {
  const result = await call(who, tool, input)
  assert.ok(!result.isError, result.content[0].text)
  return result.structuredContent
}
const deliveries = ({ events }) => events.map((item) => item.data.delivery)
const pending = async (agentKey = key, who) =>
  (await run(sessions, { key: agentKey }, who)).pending.map((item) => item.id)
const register = async (agentKey, who) => (await run(sessions, { key: agentKey, id: "doc" }, who)).agents[0]
const start = (message = "Which one?", who) => run(chat, { id: "doc", message, agentKey: key }, who)

async function answer(body, author = mate) {
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const response = await ask(author, reply, `/api/comments/${id}/replies`, { method: "POST", id, body: { body } })
  assert.equal(response.status, 200, response.text)
}
const move = async (delivery, from, to) => {
  const response = await ask(ada, assign, "/api/drops/doc/agent-mentions", {
    id: "doc",
    method: "PUT",
    body: { id: delivery, agentId: from.id, to: to.id },
  })
  assert.equal(response.status, 200, response.text)
}

test("discovery advertises the extension, and events/list describes agent.mentioned", async () => {
  const { result } = await rpc(agent, "server/discover")
  assert.deepEqual(result.capabilities.extensions[EVENTS], {})
  const { result: list } = await rpc(agent, "events/list")
  assert.equal(list.resultType, "complete")
  const [event] = list.events
  assert.equal(list.events.length, 1)
  assert.equal(event.name, "agent.mentioned")
  assert.deepEqual(event.delivery, ["poll"])
  assert.deepEqual(event.inputSchema.required, ["key"])
  assert.equal(event.inputSchema.properties.key.format, "uuid")
  assert.deepEqual(event.payloadSchema.required, ["delivery"])
})

test("a null cursor starts now, and a reply then arrives once with only its delivery id", async () => {
  await start()
  await answer("Sent before the first poll")
  const now = await poll(null)
  assert.deepEqual(now.events, [])
  assert.equal(now.truncated, false)
  assert.equal((await poll(undefined)).cursor, now.cursor)
  await start("Another question")
  await answer("A private answer")
  const page = await poll(now.cursor)
  const [event] = page.events
  assert.equal(page.events.length, 1)
  assert.deepEqual(Object.keys(event).sort(), ["data", "eventId", "name", "timestamp"])
  assert.equal(new Date(event.timestamp).toISOString(), event.timestamp)
  assert.ok(Math.abs(Date.now() - Date.parse(event.timestamp)) < 60_000)
  assert.deepEqual(Object.keys(event.data), ["delivery"])
  assert.ok((await pending()).includes(event.data.delivery))
  for (const secret of ["private answer", key, "mate"]) assert.ok(!JSON.stringify(page).includes(secret))
  assert.deepEqual(await poll(now.cursor), page)
  const after = await poll(page.cursor)
  assert.deepEqual(after.events, [])
  assert.equal(after.cursor, page.cursor)
  assert.ok(after.nextPollMs > 0)
})

test("a direct mention wakes only the session it names", async () => {
  const target = await register(other)
  await start()
  const { cursor } = await poll(null)
  const { messageId } = await run(chat, {
    id: "doc",
    agentKey: key,
    message: `@${target.username} review this`,
    mentions: [target.id],
  })
  assert.deepEqual((await poll(cursor)).events, [])
  assert.deepEqual((await poll(cursor, {}, mateAgent)).events, [])
  assert.deepEqual((await poll(cursor, { key: other }, mateAgent)).events, [])
  const [delivery] = deliveries(await poll(cursor, { key: other }))
  assert.equal(sql.prepare("SELECT message_id FROM agent_deliveries WHERE id = ?").get(delivery).message_id, messageId)
})

test("replies in the same millisecond page through without a gap", async () => {
  await start()
  const { cursor } = await poll(null)
  for (const body of ["One", "Two", "Three"]) await answer(body)
  sql.exec("UPDATE agent_events SET at = 5; UPDATE agent_deliveries SET at = 5")
  const seen = []
  let page = { cursor, hasMore: true }
  while (page.hasMore) {
    page = await poll(page.cursor, { maxEvents: 1 })
    assert.equal(page.events.length, 1)
    seen.push(...deliveries(page))
  }
  assert.equal(seen.length, 3)
  assert.deepEqual(seen.sort(), (await pending()).sort())
})

test("a reassigned delivery wakes its new session, and moving it back wakes the first one again", async () => {
  const to = await register(other)
  const from = await register(key)
  await start()
  const { cursor } = await poll(null)
  await answer("Yes")
  const first = await poll(cursor)
  const [delivery] = deliveries(first)
  const waiting = await poll(first.cursor, { key: other })
  await move(delivery, from, to)
  assert.deepEqual((await poll(cursor)).events, [])
  const moved = await poll(waiting.cursor, { key: other })
  assert.deepEqual(deliveries(moved), [delivery])
  await move(delivery, to, from)
  const back = await poll(first.cursor)
  assert.deepEqual(deliveries(back), [delivery])
  assert.notEqual(back.events[0].eventId, first.events[0].eventId)
})

test("a mention that is removed and restored wakes the session again", async () => {
  const target = await register(other)
  const { messageId } = await run(chat, {
    id: "doc",
    agentKey: key,
    message: `@${target.username} look`,
    mentions: [target.id],
  })
  const { cursor } = await poll(null, { key: other })
  const edit = (ids) =>
    sql.prepare("UPDATE vitehub_comment_messages SET mentions = ? WHERE id = ?").run(JSON.stringify(ids), messageId)
  edit([])
  assert.deepEqual((await poll(cursor, { key: other })).events, [])
  edit([target.id])
  assert.deepEqual(deliveries(await poll(cursor, { key: other })), await pending(other))
})

test("a claim replays to its session after a crash until it is acknowledged, and only an expired lease is claimed again", async () => {
  await start()
  const { cursor } = await poll(null)
  await answer("Yes")
  const page = await poll(cursor)
  const [delivery] = deliveries(page)
  const claim = () => call(agent, sessions, { key, action: "claim", delivery })
  assert.ok(!(await claim()).isError)
  assert.deepEqual(await poll(cursor), page)
  assert.deepEqual((await poll(page.cursor)).events, [])
  assert.equal((await claim()).isError, true)
  sql.exec("UPDATE agent_deliveries SET claimed_at = 0")
  const { receipt } = (await claim()).structuredContent
  await run(sessions, { key, action: "ack", delivery, receipt })
  assert.deepEqual((await poll(cursor)).events, [])
})

test("losing access to the drop, or closing the thread, stops its events", async () => {
  await start("Which one?", mateAgent)
  const { cursor } = await poll(null, {}, mateAgent)
  await answer("Yes", ada)
  assert.equal((await poll(cursor, {}, mateAgent)).events.length, 1)
  sql.exec("UPDATE drops SET share = 'private'")
  assert.deepEqual((await poll(cursor, {}, mateAgent)).events, [])
  sql.exec("UPDATE drops SET share = 'public_edit'")
  assert.equal((await poll(cursor, {}, mateAgent)).events.length, 1)
  sql.exec("UPDATE vitehub_comment_threads SET status = 'resolved', resolved_at = 1")
  assert.deepEqual((await poll(cursor, {}, mateAgent)).events, [])
})

test("maxAgeMs and a cursor from a lost database report truncation and carry on from a usable cursor", async () => {
  await start()
  const { cursor } = await poll(null)
  await answer("Old")
  sql.exec("UPDATE agent_events SET at = at - 3600000")
  await answer("New")
  const recent = await poll(cursor, { maxAgeMs: 60_000 })
  assert.equal(recent.events.length, 1)
  assert.equal(recent.truncated, true)
  assert.equal((await poll(recent.cursor, { maxAgeMs: 60_000 })).truncated, false)
  assert.equal((await poll(null, { maxAgeMs: 0 })).truncated, false)
  const lost = await poll("999999")
  assert.deepEqual(lost.events, [])
  assert.equal(lost.truncated, true)
  assert.equal(lost.cursor, recent.cursor)
})

test("deleting the newest delivery never lets a later one hide behind a stored cursor", async () => {
  await start()
  await answer("Deleted")
  const { cursor } = await poll(null)
  sql.exec("DELETE FROM agent_deliveries")
  const idle = await poll(cursor)
  assert.equal(idle.truncated, false)
  await answer("Kept")
  assert.deepEqual(deliveries(await poll(cursor)), await pending())
})

test("polls without a session, an agent, a known event or valid input are refused", async () => {
  const code = async (who, params, mcpName) => {
    const { status, error } = await rpc(who, "events/poll", params, mcpName)
    return [status, error?.code, error?.data?.kind]
  }
  assert.equal((await rpc(null, "events/poll", request(null))).status, 401)
  assert.deepEqual(await code(ada, request(null)), [403, -32024, undefined])
  assert.deepEqual(await code(agent, { ...request(null), name: "drop.exploded" }), [400, -32023, "event"])
  assert.deepEqual(await code(agent, request(null), "other"), [400, -32020, undefined])
  assert.deepEqual(await code(agent, request("yesterday")), [400, -32602, undefined])
  assert.deepEqual(await code(agent, request(null, { key: "guess" })), [400, -32602, undefined])
  assert.deepEqual(await code(agent, request(null, { maxEvents: 0 })), [400, -32602, undefined])
  assert.deepEqual(await code(agent, request(null), null), [400, -32020, undefined])
})
