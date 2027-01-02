// The MCP Events extension on Drop's real MCP server, over the 2026-07-28 wire.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { migrate, queries, settle, sql, state } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: assign } = await import("../../server/api/drops/[id]/agent-mentions.put.ts")
const { default: list } = await import("../../server/api/drops/[id]/agent-mentions.get.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")

migrate()
beforeEach(seed)
afterEach(settle)

const EVENTS = "io.modelcontextprotocol/events"
const key = crypto.randomUUID()
const other = crypto.randomUUID()
const mateAgent = { ...mate, actorKind: "agent", actorName: "Codex" }
const call = mcp([sessions, chat, publish])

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
  assert.deepEqual(event.delivery, ["push", "poll"])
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

test("active polling renews the listening lease even at cursor zero", async () => {
  await poll("0")
  assert.ok(sql.prepare("SELECT until FROM agent_listening").get()?.until > Date.now())
})

test("reading multiple backlog pages leaves the stream's listening lease intact", async () => {
  await start()
  await answer("First reply")
  await answer("Second reply")
  await poll(null)
  const lease = Date.now() + 30_000
  sql.prepare("UPDATE agent_listening SET until = ?").run(lease)
  const options = { arguments: { key, backlog: true }, maxEvents: 1 }
  const first = await poll("0", options)
  assert.ok(first.hasMore)
  await poll(first.cursor, options)
  assert.equal(sql.prepare("SELECT until FROM agent_listening").get().until, lease)
})

test("a poll checks only the deliveries on its page even when older replies are pending", async () => {
  await start()
  await answer("Still pending")
  const { cursor } = await poll(null)
  await answer("New reply")
  const backlog = await pending()
  assert.equal(backlog.length, 2)
  queries.length = 0
  const page = await poll(cursor)
  const sources = queries.find(({ query }) => query.includes("FROM agent_deliveries r JOIN"))
  assert.ok(sources)
  const rows = sql.prepare(sources.query).all(...sources.params)
  assert.equal(rows.length, 1)
  assert.deepEqual(deliveries(page), [rows[0].id])
  assert.deepEqual(await pending(), backlog)
})

test("on reconnect only the current publisher wakes for feedback, even on a previous thread", async () => {
  await question()
  await start()
  const { cursor } = await poll(null)
  await answer("Before the handoff", ada)
  const target = await register(key)
  await run(chat, { id: "doc", agentKey: other, message: `@${target.name} separately`, mentions: [target.id] })
  await run(publish, { previous: "doc", base: 2, html: "<h1>New</h1>", note: "Revised", agentKey: other })
  await answer("After the handoff", ada)
  const { pending: old } = await run(sessions, { key })
  assert.equal(old.length, 2)
  assert.equal(old.find((item) => item.comment === 1).wake, false)
  assert.deepEqual(deliveries(await poll(cursor)), [old.find((item) => item.comment === 2).id])
  const latest = await pending(other)
  assert.equal(latest.length, 1)
  assert.deepEqual(deliveries(await poll(cursor, { key: other })), latest)
})

test("a direct mention wakes only the session it names", async () => {
  const target = await register(other)
  await start()
  const { cursor } = await poll(null)
  const { messageId } = await run(chat, {
    id: "doc",
    agentKey: key,
    message: `@${target.name} review this`,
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
    message: `@${target.name} look`,
    mentions: [target.id],
  })
  const { cursor } = await poll(null, { key: other })
  const edit = (ids) =>
    sql.prepare("UPDATE vitehub_comment_messages SET mentions = ? WHERE id = ?").run(JSON.stringify(ids), messageId)
  edit([])
  assert.deepEqual((await poll(cursor, { key: other })).events, [])
  edit([target.id])
  const { events } = await poll(cursor, { key: other })
  assert.deepEqual(deliveries({ events }), await pending(other))
  const listed = await run(sessions, { key: other })
  assert.deepEqual(
    listed.pending.map((item) => item.eventId),
    events.map((event) => event.eventId),
  )
})

test("a claim replays to its session after a crash until it is acknowledged, and only an expired lease is claimed again", async () => {
  await start()
  const { cursor } = await poll(null)
  await answer("Yes")
  const page = await poll(cursor)
  const [delivery] = deliveries(page)
  const claim = () => call(agent, sessions, { key, action: "claim", delivery })
  assert.ok(!(await claim()).isError)
  const [event] = page.events
  assert.deepEqual(await poll(cursor), { ...page, events: [{ ...event, data: { delivery, claimed: true } }] })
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

const eve = { ...mate, userId: "eve", name: "eve", email: "eve@example.com", teams: { rivals: "owner" } }
function addEve() {
  state.identities.eve = eve
  sql.exec(`INSERT INTO user (id, name, email, role) VALUES ('eve', 'eve', 'eve@example.com', 'member');
    INSERT INTO organization (id, name, slug) VALUES ('rivals', 'Rivals', 'rivals');
    INSERT INTO member (id, organization_id, user_id, role) VALUES ('m3', 'rivals', 'eve', 'owner')`)
}
const question = (extra = "") =>
  run(publish, {
    previous: "doc",
    base: 1,
    html: "<h1>Layout</h1>",
    note: "Choose layout",
    agentKey: key,
    decisions: `::poll{#layout${extra}}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::`,
  })
const respond = async (author, body) => {
  const response = await ask(author, pick, "/api/drops/doc/decision", {
    id: "doc",
    method: "PUT",
    body: { question: "layout", ...body },
  })
  assert.equal(response.status, 200, response.text)
  return response.body
}
const WRITES = {
  "a comment reply": { before: () => start(), write: (author) => answer("Run this", author) },
  "a question message": {
    before: () => question(),
    write: (author) => respond(author, { options: [0], text: "Run this", message: true }),
  },
  "a vote": { before: () => question(), write: (author) => respond(author, { options: [1] }) },
  "a team vote": {
    before: () => question(" decide"),
    write: (author) => respond(author, { options: [author === mate ? 0 : 1] }),
  },
}
for (const [what, { before, write }] of Object.entries(WRITES))
  test(`${what} on a public drop wakes the session for its account and teammates, never for a stranger`, async () => {
    addEve()
    await before()
    const { cursor } = await poll(null)
    await write(eve)
    const page = await poll(cursor)
    assert.deepEqual(page.events, [])
    assert.equal(page.truncated, false)
    assert.notEqual(page.cursor, cursor)
    const waiting = await run(sessions, { key })
    assert.deepEqual(
      waiting.pending.map((item) => item.wake),
      [false],
    )
    for (const secret of ['"eve"', eve.email]) assert.ok(!JSON.stringify(waiting).includes(secret))
    const shown = await ask(ada, list, "/api/drops/doc/agent-mentions", { id: "doc" })
    assert.deepEqual(shown.body.pending, waiting.pending)

    const [{ id: delivery }] = waiting.pending
    const { receipt, item } = await run(sessions, { key, action: "claim", delivery })
    assert.equal(item.wake, false)
    await run(sessions, { key, action: "ack", delivery, receipt })
    let last = page
    for (const author of [mate, ada]) {
      await write(author)
      last = await poll(last.cursor)
      assert.equal(last.events.length, 1, author.userId)
      const { pending: open } = await run(sessions, { key })
      const written = open.find((one) => one.id === last.events[0].data.delivery)
      assert.ok(written && !("wake" in written), author.userId)
    }
  })

test("repeating a shared vote cannot change who wakes the session", async () => {
  addEve()
  await question(" decide")
  const { cursor } = await poll(null)
  await respond(eve, { options: [0] })
  assert.equal((await respond(mate, { options: [0] })).by, eve.name)
  const first = await poll(cursor)
  assert.deepEqual(first.events, [])
  assert.equal((await run(sessions, { key })).pending[0].wake, false)

  await respond(mate, { options: [1] })
  assert.equal((await respond(eve, { options: [1] })).by, mate.name)
  assert.equal((await poll(first.cursor)).events.length, 1)
})

test("a teammate who leaves the team, is banned or loses the account stops waking the session", async () => {
  await start()
  const { cursor } = await poll(null)
  await answer("Yes")
  const wakes = async () => {
    const { events } = await poll(cursor)
    const { pending: open } = await run(sessions, { key })
    assert.deepEqual(
      open.map((item) => item.wake !== false),
      [events.length > 0],
    )
    return events.length > 0
  }
  assert.equal(await wakes(), true)
  sql.exec("UPDATE user SET banned = 1 WHERE id = 'mate'")
  assert.equal(await wakes(), false)
  sql.exec("UPDATE user SET banned = 0, is_anonymous = 1 WHERE id = 'mate'")
  assert.equal(await wakes(), false)
  sql.exec("UPDATE user SET is_anonymous = 0 WHERE id = 'mate'")
  assert.equal(await wakes(), true)
  state.teams = false
  assert.equal(await wakes(), false)
  state.teams = true
  sql.exec("DELETE FROM member WHERE user_id = 'mate'")
  assert.equal(await wakes(), false)
  sql.exec("DELETE FROM user WHERE id = 'mate'")
  assert.equal(await wakes(), false)
})

test("on a team Drop everyone signed in wakes the session, except a banned account", async () => {
  addEve()
  await start()
  const { cursor } = await poll(null)
  await answer("Yes", eve)
  try {
    state.mode = "team"
    assert.equal((await poll(cursor)).events.length, 1)
    sql.exec("UPDATE user SET banned = 1 WHERE id = 'eve'")
    assert.deepEqual((await poll(cursor)).events, [])
  } finally {
    state.mode = undefined
  }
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
