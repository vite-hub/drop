// The listener against Drop's real MCP server: a reply wakes the simulated session, which claims, answers and acks it.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { H3Event, toResponse } from "vite-hub/server"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { listen, run, sessionStore } from "../../scripts/mentions.mjs"
import { migrate, settle, sql, state } from "../cost/harness.mjs"
import { agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")

migrate()
beforeEach(() => {
  seed()
  state.mcpCaller = { user: { id: "ada" } }
})
afterEach(async () => {
  delete state.mcpCaller
  await settle()
})

const SESSION = "01a29a47-a599-7580-a514-c4949ed8ca42"
const call = mcp([sessions, chat])

/** The listener's requests carry its token. An open stream keeps checking that identity while others use Drop. */
const besides = (who) => (event) => (event.req.headers.has("authorization") ? agent : who)

async function serve(url, init) {
  state.who = besides(agent)
  const event = new H3Event(new Request(url, init))
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  return toResponse(await mcpFor("https://drop.example").mcp(event), event)
}

async function use(tool, input) {
  const result = await call(besides(agent), tool, input)
  assert.ok(!result.isError, result.content[0].text)
  return result.structuredContent
}

async function answer(body) {
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const response = await ask(besides(mate), reply, `/api/comments/${id}/replies`, {
    method: "POST",
    id,
    body: { body },
  })
  assert.equal(response.status, 200, response.text)
}

test("a reply wakes the connected session, which finishes it with the key from its file", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-mentions-"))
  try {
    const env = { XDG_CONFIG_HOME: root, DROP_URL: "https://drop.example", DROP_TOKEN: "jwt.ada.signed" }
    const store = sessionStore(env)
    const connect = ["connect", "codex", SESSION, "--drop", "doc", "--cwd", root]
    await run(connect, { env, fetch: serve, out: () => {} })
    const { key } = store.get(SESSION)
    await use(chat, { id: "doc", message: "Which one?", agentKey: key })

    const woken = []
    const wake = async (binding) => {
      const { key: agentKey } = JSON.parse(readFileSync(store.file(binding.session), "utf8"))
      const { pending } = await use(sessions, { key: agentKey })
      woken.push(pending.length)
      for (const { id: delivery } of pending) {
        const { receipt } = await use(sessions, { key: agentKey, action: "claim", delivery })
        await use(sessions, { key: agentKey, action: "ack", delivery, receipt })
      }
      return {}
    }
    const methods = []
    let streams = 0
    let open = 0
    /** Counts the streams Drop holds open, so a wake can be seen to arrive before its stream closes. */
    const fetch = async (url, init) => {
      const { method } = JSON.parse(init.body)
      methods.push(method)
      const response = await serve(url, init)
      if (method !== "events/stream") return response
      streams++
      open++
      const { readable, writable } = new TransformStream()
      response.body.pipeTo(writable).then(
        () => open--,
        () => open--,
      )
      return new Response(readable, response)
    }
    const watch = async (step) => {
      const stop = new AbortController()
      const said = []
      const listening = listen({ env, fetch, store, signal: stop.signal, log: (_, text) => said.push(text), wake })
      try {
        await vi.waitUntil(() => open === 1, 10_000)
        await step(said)
        assert.equal(open, 1)
      } finally {
        stop.abort()
        await listening
      }
      await vi.waitUntil(() => open === 0, 1000)
      return said
    }
    const quiet = () => new Promise((done) => setTimeout(done, 1000))

    const live = await watch(async (said) => {
      await quiet()
      await answer("The first")
      await vi.waitUntil(() => said.length, 10_000)
    })
    assert.deepEqual(live, ["Woke it for 1 mention."])
    await answer("Sent while the listener was off")
    await answer("And another")
    assert.deepEqual(await watch(quiet), ["Woke it for 2 mentions."])
    assert.deepEqual(await watch(quiet), [])
    assert.deepEqual(woken, [1, 2])
    assert.equal(streams, 3)
    assert.ok(!methods.includes("events/poll"))
    assert.deepEqual((await use(sessions, { key })).pending, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
