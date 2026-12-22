// The listener against Drop's real MCP server: a reply wakes the simulated session, which claims, answers and acks it.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { H3Event, toResponse } from "vite-hub/server"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { listen, run, sessionStore } from "../../scripts/mentions.mjs"
import { migrate, settle, sql, state } from "../cost/harness.mjs"
import { agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")

migrate()
beforeEach(seed)
afterEach(settle)

const SESSION = "01a29a47-a599-7580-a514-c4949ed8ca42"
const call = mcp([sessions, chat])

async function serve(url, init) {
  state.who = agent
  const event = new H3Event(new Request(url, init))
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  return toResponse(await mcpFor("https://drop.example").mcp(event), event)
}

async function use(tool, input) {
  const result = await call(agent, tool, input)
  assert.ok(!result.isError, result.content[0].text)
  return result.structuredContent
}

async function answer(body) {
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const response = await ask(mate, reply, `/api/comments/${id}/replies`, { method: "POST", id, body: { body } })
  assert.equal(response.status, 200, response.text)
}

test("a reply wakes the connected session, which finishes it with the key from its file", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-mentions-"))
  try {
    const env = { XDG_CONFIG_HOME: root, DROP_URL: "https://drop.example", DROP_TOKEN: "test" }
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
    const watch = async (steps) => {
      const stop = new AbortController()
      const problems = []
      const wait = async (ms) => {
        if (ms === 2000) return new Promise((done) => setTimeout(done, 5))
        const step = steps.shift()
        if (step) await step()
        else stop.abort()
      }
      const log = (_, text) => problems.push(text)
      await listen({ env, fetch: serve, store, signal: stop.signal, log, wake, wait })
      return problems
    }

    const live = await watch([() => answer("The first"), () => {}, () => {}])
    assert.deepEqual(live, ["Woke it for 1 mention."])
    await answer("Sent while the listener was off")
    await answer("And another")
    assert.deepEqual(await watch([() => {}]), ["Woke it for 2 mentions."])
    assert.deepEqual(await watch([() => {}]), [])
    assert.deepEqual(woken, [1, 2])
    assert.deepEqual((await use(sessions, { key })).pending, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
