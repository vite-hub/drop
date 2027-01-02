// events/stream of the MCP Events extension on Drop's real MCP server, read frame by frame as a client does.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { migrate, queries, settle, sql, state } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")

const EVENTS = "io.modelcontextprotocol/events"
const SUBSCRIPTION = "io.modelcontextprotocol/subscriptionId"
const key = crypto.randomUUID()
const other = crypto.randomUUID()
const mateAgent = { ...mate, actorKind: "agent", actorName: "Codex" }
const call = mcp([sessions, chat])
const open = new Set()
/** Who each access token belongs to. Taking one out disconnects that agent. */
let tokens

migrate()
beforeEach(() => {
  seed()
  tokens = { ada: agent, mate: mateAgent, browser: ada }
  state.mcpCaller = { user: { id: "ada" } }
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
})
afterEach(async () => {
  for (const stream of open) await stream.close()
  vi.useRealTimers()
  delete state.mcpCaller
  delete state.mcpRefusal
  await settle()
})

// Kept on the event, as the real identify does, so a stream that checks access with its first event would never notice.
const byToken = (event) =>
  (event.context.dropIdentity ??= tokens[event.req.headers.get("authorization")?.split(".")[1]] ?? null)
const params = (extra = {}) => ({ name: "agent.mentioned", arguments: { key }, ...extra })

async function send(input = params(), { id = 1, token = "ada", meta, signal, name = input.name, method } = {}) {
  state.who = byToken
  const event = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer jwt.${token}.signed`,
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method ?? "events/stream",
        ...(name ? { "mcp-name": name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: method ?? "events/stream",
        params: {
          ...input,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": { extensions: { [EVENTS]: {} } },
            ...meta,
          },
        },
      }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  return toResponse(await mcpFor("https://drop.example").mcp(event), event)
}

/** An open stream. `next()` is its next message, moving the clock on until one arrives, or undefined once it ends. */
async function stream(input, options) {
  const response = await send(input, options)
  assert.equal(response.status, 200)
  assert.match(response.headers.get("content-type"), /^text\/event-stream/)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let text = ""
  const read = async () => {
    for (;;) {
      const end = text.indexOf("\n\n")
      if (end >= 0) {
        const frame = text.slice(0, end)
        text = text.slice(end + 2)
        const data = frame.split("\n").find((line) => line.startsWith("data: "))
        if (data) return JSON.parse(data.slice(6))
        continue
      }
      const { value, done } = await reader.read()
      if (done) return
      text += value
    }
  }
  let reading
  const self = {
    read,
    /** The next message, or undefined when none arrives within `ms`. */
    async within(ms) {
      const arrived = {}
      const wait = async () => {
        arrived.message = await (reading ??= read())
        reading = undefined
        arrived.done = true
      }
      wait().catch(() => {})
      for (let left = ms; ; left -= 500) {
        await vi.advanceTimersByTimeAsync(0)
        for (let turn = 0; turn < 20 && !arrived.done; turn++) await new Promise((resolve) => setImmediate(resolve))
        if (arrived.done || left <= 0) return arrived.message
        await vi.advanceTimersByTimeAsync(Math.min(500, left))
      }
    },
    next: () => self.within(60_000),
    async expect(method, next = self.next) {
      const message = await next()
      assert.equal(message?.method, `notifications/events/${method}`, JSON.stringify(message))
      return message.params
    },
    async close() {
      open.delete(self)
      await reader.cancel().catch(() => {})
    },
  }
  open.add(self)
  return self
}

async function run(tool, input, who = agent) {
  const result = await call(who, tool, input)
  state.who = byToken
  assert.ok(!result.isError, result.content[0].text)
  return result.structuredContent
}
const start = (agentKey = key, who) => run(chat, { id: "doc", message: "Which one?", agentKey }, who)
async function answer(body = "This one", author = mate, thread) {
  const id = thread ?? sql.prepare("SELECT id FROM vitehub_comment_threads ORDER BY rowid").get().id
  const response = await ask(author, reply, `/api/comments/${id}/replies`, { method: "POST", id, body: { body } })
  state.who = byToken
  assert.equal(response.status, 200, response.text)
}
const head = () => sql.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'agent_events'").get()?.seq ?? 0
const pending = async (agentKey = key, who) =>
  (await run(sessions, { key: agentKey }, who)).pending.map((item) => item.id)
const closing = (id) => ({ jsonrpc: "2.0", id, result: { resultType: "complete", _meta: { [SUBSCRIPTION]: id } } })

test("a stream opens with active, then delivers a live reply with its cursor and only its delivery id", async () => {
  await start()
  await answer("Sent before the stream")
  const live = await stream(params(), { id: 7 })
  const now = head()
  assert.deepEqual(await live.next(), {
    jsonrpc: "2.0",
    method: "notifications/events/active",
    params: { cursor: String(now), truncated: false, heartbeatMs: 30_000, _meta: { [SUBSCRIPTION]: 7 } },
  })
  await answer("A private answer")
  const event = await live.within(3000)
  assert.equal(event.method, "notifications/events/event")
  const { data, cursor, eventId, name, timestamp, _meta } = event.params
  assert.deepEqual(Object.keys(event.params).sort(), ["_meta", "cursor", "data", "eventId", "name", "timestamp"])
  assert.deepEqual([name, cursor, _meta], ["agent.mentioned", String(head()), { [SUBSCRIPTION]: 7 }])
  assert.equal(eventId, `${data.delivery}:${cursor}`)
  assert.equal(new Date(timestamp).toISOString(), timestamp)
  assert.deepEqual(Object.keys(data), ["delivery"])
  assert.ok((await pending()).includes(data.delivery))
  for (const secret of ["private answer", key, "mate"]) assert.ok(!JSON.stringify(event).includes(secret))
})

test("concurrent streams deliver each session its own events, whatever id their requests share", async () => {
  await start()
  await start(other)
  await start(key, mateAgent)
  const [first, second, theirs] = sql.prepare("SELECT id FROM vitehub_comment_threads ORDER BY rowid").all()
  const mine = await stream()
  const sibling = await stream(params({ arguments: { key: other } }), { id: "1" })
  const teammate = await stream(params(), { token: "mate" })
  for (const one of [mine, sibling, teammate]) await one.expect("active")
  await answer("To mine", mate, first.id)
  const event = await mine.expect("event")
  assert.equal(event._meta[SUBSCRIPTION], 1)
  assert.deepEqual([event.data.delivery], await pending())
  assert.equal(await sibling.within(5000), undefined)
  assert.equal(await teammate.within(5000), undefined)
  await answer("To the sibling", mate, second.id)
  assert.equal((await sibling.expect("event"))._meta[SUBSCRIPTION], "1")
  await answer("To the teammate", ada, theirs.id)
  assert.deepEqual([(await teammate.expect("event")).data.delivery], await pending(key, mateAgent))
  assert.equal(await mine.within(5000), undefined)
})

test("a reconnect replays what its cursor missed, page after page, and active never passes it", async () => {
  await start()
  const cursor = head()
  // More than one page of 100.
  for (let index = 0; index < 110; index++) await answer(`Reply ${index}`)
  const live = await stream(params({ cursor: String(cursor) }))
  assert.equal((await live.expect("active")).cursor, String(cursor))
  const seen = []
  for (let index = 0; index < 110; index++) seen.push(await live.expect("event"))
  assert.deepEqual(
    seen.map((item) => Number(item.cursor)),
    Array.from({ length: 110 }, (_, index) => cursor + index + 1),
  )
  assert.equal(new Set(seen.map((item) => item.eventId)).size, 110)
  await live.close()
  const resumed = await stream(params({ cursor: seen[108].cursor }))
  assert.equal((await resumed.expect("active")).cursor, seen[108].cursor)
  assert.equal((await resumed.expect("event")).eventId, seen[109].eventId)
  assert.equal(await resumed.within(5000), undefined)
})

test("disconnecting mid-replay stops before the next page and leaves the remaining mentions for reconnect", async () => {
  await start()
  const cursor = head()
  for (let index = 0; index < 110; index++) await answer(`Reply ${index}`)
  const input = params({ cursor: String(cursor) })
  for (const meta of [undefined, { progressToken: "p" }]) {
    const controller = new AbortController()
    const live = await stream(input, { meta, signal: controller.signal })
    // Read without advancing the clock so the push transport is still replaying when we abort.
    await live.read()
    let last
    for (let index = 0; index < 10; index++) last = (await live.read()).params.cursor
    assert.equal(last, String(cursor + 10))
    queries.length = 0
    controller.abort()
    await vi.advanceTimersByTimeAsync(60_000)
    let buffered = 0
    while (await live.read()) buffered++
    assert.ok(buffered < 90, "the disconnected stream finished replaying the page")
    assert.deepEqual(
      queries.map(({ query }) => query.startsWith('delete from "agent_listening"')),
      [true],
    )
    await live.close()

    // Replay needs no timers. Wait for the push transport's async session hash and
    // messages directly instead of racing them against a simulated minute.
    const resumed = await stream(params({ cursor: last }), { meta })
    assert.equal((await resumed.expect("active", resumed.read)).cursor, last)
    for (let index = 11; index <= 110; index++)
      assert.equal((await resumed.expect("event", resumed.read)).cursor, String(cursor + index))
    await resumed.close()
  }
})

test("a quiet stream sends a heartbeat at the granted interval, with the position it has checked", async () => {
  await start()
  await start(other)
  const [, second] = sql.prepare("SELECT id FROM vitehub_comment_threads ORDER BY rowid").all()
  const grant = async (heartbeatMs) => {
    const live = await stream(params({ heartbeatMs }))
    const granted = (await live.expect("active")).heartbeatMs
    await live.close()
    return granted
  }
  assert.deepEqual(await Promise.all([null, 0, 12_000, 3_600_000].map(grant)), [30_000, 5000, 12_000, 45_000])
  const live = await stream(params({ heartbeatMs: 5000 }))
  const { cursor } = await live.expect("active")
  assert.equal(await live.within(4000), undefined)
  await answer("To another session", mate, second.id)
  const beat = await live.within(1500)
  assert.equal(beat.method, "notifications/events/heartbeat")
  assert.equal((await live.expect("heartbeat")).cursor, String(head()))
  assert.notEqual(String(head()), cursor)
})

test("an idle check asks the database one question", async () => {
  await start()
  const live = await stream()
  await live.expect("active")
  await live.within(500)
  queries.length = 0
  assert.equal(await live.within(10_000), undefined)
  assert.ok(queries.length >= 4 && queries.length <= 6, String(queries.length))
  assert.ok(queries.every(({ query }) => query.includes("sqlite_sequence")))
})

test("maxAgeMs and a lost cursor report the gap on active and carry on from a usable cursor", async () => {
  await start()
  const cursor = String(head())
  await answer("Old")
  sql.exec("UPDATE agent_events SET at = at - 3600000")
  await answer("New")
  const bounded = await stream(params({ cursor, maxAgeMs: 60_000 }))
  const active = await bounded.expect("active")
  assert.deepEqual([active.truncated, active.cursor], [true, String(head() - 1)])
  assert.equal((await bounded.expect("event")).cursor, String(head()))
  const lost = await stream(params({ cursor: "999999" }))
  const reset = await lost.expect("active")
  assert.deepEqual([reset.truncated, reset.cursor], [true, String(head())])
  await answer("After the gap")
  assert.equal((await lost.expect("event")).cursor, String(head()))
  sql.exec("DELETE FROM agent_deliveries; UPDATE sqlite_sequence SET seq = 1 WHERE name = 'agent_events'")
  const again = await lost.expect("active")
  assert.deepEqual([again.truncated, again.cursor], [true, "1"])
})

test("a session listens while its stream is open, and closes with it unless another stream took over", async () => {
  await start()
  const lease = () => sql.prepare("SELECT until FROM agent_listening").get()?.until ?? 0
  const live = await stream()
  await live.expect("active")
  const opened = lease()
  assert.ok(opened > Date.now())
  await live.within(500)
  await live.within(130_000)
  await live.within(130_000)
  assert.ok(lease() > Date.now(), "an open stream lost its lease")
  await vi.advanceTimersByTimeAsync(1)
  const next = await stream()
  await next.expect("active")
  await live.close()
  await settle()
  assert.ok(lease() > Date.now(), "the old stream closed the new one's session")
  await next.close()
  await settle()
  assert.equal(lease(), 0)
})

const closed = (live) => live.close()
for (const [how, { meta, stop }] of Object.entries({
  "closing the response": { stop: closed },
  "aborting the request": { stop: (_live, controller) => controller.abort() },
  "closing the response of a request with a progressToken": { meta: { progressToken: "p" }, stop: closed },
}))
  test(`${how} stops the stream's work at once`, async () => {
    await start()
    const controller = new AbortController()
    const live = await stream(params(), { meta, signal: controller.signal })
    await live.expect("active")
    await live.within(500)
    await stop(live, controller)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(vi.getTimerCount(), 0)
    queries.length = 0
    await vi.advanceTimersByTimeAsync(60_000)
    assert.equal(queries.length, 0)
  })

test("a cancellation from another caller with the same request id leaves the stream open", async () => {
  await start()
  const live = await stream(params(), { meta: { progressToken: 1 } })
  await live.expect("active")
  const event = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer jwt.mate.signed",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  assert.equal((await toResponse(await mcpFor("https://drop.example").mcp(event), event)).status, 202)
  await answer()
  await live.expect("event")
})

test("losing access to the drop stops its events, and a disconnected agent's stream is terminated", async () => {
  await start(key, mateAgent)
  const live = await stream(params(), { token: "mate" })
  await live.expect("active")
  sql.exec("UPDATE drops SET share = 'private'")
  await answer("Hidden", ada)
  assert.equal(await live.within(5000), undefined)
  sql.exec("UPDATE drops SET share = 'public_edit'")
  delete tokens.mate
  await answer("After the agent was disconnected", ada)
  const { error, _meta } = await live.expect("terminated")
  assert.deepEqual(error, { code: -32024, message: "Forbidden", data: { reason: "Access revoked" } })
  assert.equal(_meta[SUBSCRIPTION], 1)
  assert.deepEqual(await live.next(), closing(1))
  assert.equal(await live.next(), undefined)
})

test("a quiet stream ends soon after its token is refused, and says so unless the token only expired", async () => {
  await start()
  for (const [reason, ending] of [
    ["grant_revoked", ["notifications/events/terminated"]],
    ["expired", []],
  ]) {
    state.mcpCaller = { user: { id: "ada" } }
    const live = await stream(params({ heartbeatMs: 45_000 }))
    await live.expect("active")
    const refused = Date.now()
    delete state.mcpCaller
    state.mcpRefusal = { code: "AUTH_MCP_TOKEN_INVALID", data: { reason } }
    const messages = []
    for (let message = await live.next(); message; message = await live.next()) messages.push(message)
    assert.deepEqual(messages.at(-1), closing(1))
    assert.deepEqual(
      messages.slice(0, -1).map((message) => message.method),
      ending,
    )
    assert.ok(Date.now() - refused < 40_000)
  }
})

test("a failed check is reported and retried from the same place, and a lasting one closes the stream", async () => {
  await start()
  const live = await stream()
  await live.expect("active")
  await answer()
  const database = vi.spyOn(state.db, "all").mockRejectedValueOnce(new Error("D1 failed for mate"))
  const { error } = await live.expect("error")
  assert.deepEqual(error, { code: -32603, message: "Could not check for mentions" })
  assert.equal((await live.expect("event")).cursor, String(head()))
  database.mockRejectedValue(new Error("D1 failed"))
  try {
    for (let index = 0; index < 3; index++) await live.expect("error")
    assert.deepEqual(await live.next(), closing(1))
  } finally {
    database.mockRestore()
  }
})

test("retrying a failed replay page keeps the requested age limit", async () => {
  await start()
  const cursor = String(head())
  for (let index = 0; index < 101; index++) await answer(`Old reply ${index}`)
  sql.exec("UPDATE agent_events SET at = at - 3600000")
  await answer("Recent reply")
  const deliveries = await import("../../server/utils/agent-deliveries.ts")
  const read = deliveries.mentionPage
  const page = vi
    .spyOn(deliveries, "mentionPage")
    .mockImplementationOnce(read)
    .mockRejectedValueOnce(new Error("Second page unavailable"))
  try {
    const live = await stream(params({ cursor, maxAgeMs: 60_000 }))
    assert.equal((await live.expect("active")).truncated, true)
    await live.expect("error")
    assert.equal((await live.expect("active")).cursor, String(head() - 1))
    assert.equal((await live.expect("event")).cursor, String(head()))
  } finally {
    page.mockRestore()
  }
})

test("a stream closes with its result after five minutes, and its last cursor continues", async () => {
  await start()
  const live = await stream(params({ heartbeatMs: 45_000 }), { id: "long" })
  const opened = Date.now()
  let cursor
  let message = await live.next()
  while (message.method) {
    cursor = message.params.cursor
    message = await live.next()
  }
  assert.deepEqual(message, closing("long"))
  assert.equal(await live.next(), undefined)
  assert.ok(Math.abs(Date.now() - opened - 300_000) < 5000)
  await answer()
  const again = await stream(params({ cursor }))
  await again.expect("active")
  await again.expect("event")
})

test("a request with a progressToken streams the same messages and result", async () => {
  await start()
  const live = await stream(params(), { id: "p1", meta: { progressToken: "p" } })
  assert.equal((await live.expect("active"))._meta[SUBSCRIPTION], "p1")
  await answer()
  assert.equal((await live.expect("event"))._meta[SUBSCRIPTION], "p1")
  delete tokens.ada
  await answer()
  await live.expect("terminated")
  const { id, result } = await live.next()
  assert.deepEqual([id, result.resultType, result._meta[SUBSCRIPTION]], ["p1", "complete", "p1"])
  assert.equal(await live.next(), undefined)
})

test("an invalid stream request gets a JSON-RPC error and no stream", async () => {
  const refused = async (input, options) => {
    const response = await send(input, options)
    assert.match(response.headers.get("content-type"), /^application\/json/)
    const { error } = await response.json()
    return [response.status, error.code]
  }
  assert.equal((await send(params(), { token: "nobody" })).status, 401)
  assert.deepEqual(await refused(params(), { token: "browser" }), [403, -32024])
  assert.deepEqual(await refused({ ...params(), name: "drop.exploded" }), [400, -32023])
  assert.deepEqual(await refused(params(), { name: "other" }), [400, -32020])
  assert.deepEqual(await refused(params(), { name: null }), [400, -32020])
  assert.deepEqual(await refused(params({ cursor: "yesterday" })), [400, -32602])
  assert.deepEqual(await refused(params({ arguments: { key: "guess" } })), [400, -32602])
  assert.deepEqual(await refused(params({ heartbeatMs: -1 })), [400, -32602])
  assert.deepEqual(await refused(params({ maxAgeMs: "soon" })), [400, -32602])
})

test("a rejected request on an existing progress stream returns a JSON-RPC error before active", async () => {
  const live = await stream(params({ cursor: "invalid" }), { id: 8, meta: { progressToken: "p" } })
  const message = await live.next()
  assert.equal(message.id, 8)
  assert.equal(message.error.code, -32602)
  assert.equal(await live.next(), undefined)
})
