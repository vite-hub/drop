// What the listener's secret opens on Drop: the events of the session whose agent uses its key, and nothing else.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { newKey } from "../../scripts/mentions.mjs"
import { migrate, settle, sql, state } from "../cost/harness.mjs"
import { agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { listenerMcp } = await import("../../server/mcp/listener.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { revokeAgentClient } = await import("../../server/utils/oauth-resources.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")

migrate()
beforeEach(() => {
  seed()
  sql.exec("DELETE FROM agent_listeners")
})
afterEach(settle)

const EVENTS = "io.modelcontextprotocol/events"
const { key, secret } = newKey()
const call = mcp([sessions, chat])

async function rpc(bearer, method, params = {}, { path = "/mcp/events", mcp = listenerMcp } = {}) {
  state.who = null
  const event = new H3Event(
    new Request(`https://drop.example${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method,
        ...(params.name ? { "mcp-name": params.name } : {}),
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
  const response = await toResponse(await mcp(event), event)
  const text = await response.text()
  return { status: response.status, ...JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1]) }
}
const poll = (bearer = secret, agentKey = key) =>
  rpc(bearer, "events/poll", { name: "agent.mentioned", arguments: { key: agentKey }, cursor: "0" })
const refused = async (...args) => {
  const { status, error } = await poll(...args)
  return status === 403 && error.code === -32024
}

async function mentioned() {
  const started = await call(agent, chat, { id: "doc", message: "Which one?", agentKey: key })
  assert.ok(!started.isError, started.content[0].text)
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const answer = { method: "POST", id, body: { body: "The private answer" } }
  assert.equal((await ask(mate, reply, `/api/comments/${id}/replies`, answer)).status, 200)
  return sql.prepare("SELECT id FROM agent_deliveries WHERE acknowledged_at IS NULL").get().id
}

test("a listener that never signed in hears that its session has a mention, and only that", async () => {
  assert.ok(await refused())
  const delivery = await mentioned()
  const { result } = await poll()
  assert.equal(result.events.length, 1)
  const [{ eventId, timestamp, ...event }] = result.events
  assert.ok(eventId.startsWith(delivery) && timestamp)
  assert.deepEqual(event, { name: "agent.mentioned", data: { delivery } })
})

test("the session's key, another secret or no secret opens nothing", async () => {
  await mentioned()
  const other = newKey()
  assert.ok(await refused(key))
  assert.ok(await refused(other.secret))
  assert.ok(await refused(null))
  assert.ok(await refused(secret, other.key))
  assert.ok(await refused(other.secret, other.key))
})

test("the secret reaches no tool, on its own endpoint or on Drop's", async () => {
  await mentioned()
  const { result } = await rpc(secret, "tools/list")
  assert.deepEqual(result?.tools ?? [], [])
  const list = { name: "agent_mentions", arguments: { key } }
  const own = await rpc(secret, "tools/call", list)
  assert.ok(own.error || own.result.isError)
  const { mcp } = mcpFor("https://drop.example")
  for (const [method, params] of [
    ["tools/call", list],
    ["events/poll", { name: "agent.mentioned", arguments: { key }, cursor: "0" }],
  ])
    assert.equal((await rpc(secret, method, params, { path: "/mcp", mcp })).status, 401)
})

test("disconnecting the agent, or losing the account, ends the listener's access", async () => {
  await mentioned()
  sql.exec("DELETE FROM oauth_consent WHERE user_id = 'ada'")
  assert.ok(await refused())
  sql.exec("INSERT INTO oauth_client (id, client_id, redirect_uris) VALUES ('codex', 'codex', '[]')")
  sql.exec("INSERT INTO oauth_consent (id, client_id, user_id, scopes) VALUES ('new', 'codex', 'ada', '[]')")
  assert.ok(await refused())
  await call({ ...agent, clientId: "codex" }, sessions, { key })
  assert.equal((await poll()).result.events.length, 1)
  delete state.identities.ada
  assert.ok(await refused())
  sql.exec("DELETE FROM oauth_client WHERE id = 'codex'")
})

test("connecting a disconnected agent again doesn't bring its old listeners back", async () => {
  await mentioned()
  const consent = sql.prepare("SELECT client_id, scopes FROM oauth_consent WHERE user_id = 'ada'").get()
  await revokeAgentClient("ada", consent.client_id)
  sql
    .prepare("INSERT INTO oauth_consent (id, client_id, user_id, scopes) VALUES ('again', ?, 'ada', ?)")
    .run(consent.client_id, consent.scopes)
  assert.ok(await refused())
})

test("another account that uses the key doesn't take over its listener", async () => {
  await mentioned()
  await call({ ...mate, actorKind: "agent", actorName: "Codex", clientId: "claude" }, sessions, { key })
  assert.equal((await poll()).result.events.length, 1)
})
