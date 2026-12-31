// The listener against Drop's real MCP server: a reply wakes the simulated session, which claims, answers and acks it.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { H3Event, toResponse } from "vite-hub/server"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { fileStore } from "../../scripts/inbox.mjs"
import { listen, run, sessionStore } from "../../scripts/mentions.mjs"
import { migrate, settle, sql, state } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { listenerMcp } = await import("../../server/mcp/listener.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: comment } = await import("../../server/api/drops/[id]/comments.post.ts")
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
const call = mcp([sessions, chat, publish])
const brief = (ms, signal) => sleep(Math.min(ms, 300), undefined, { signal }).catch(() => {})

/** The listener's requests carry its token. An open stream keeps checking that identity while others use Drop. */
const besides = (who) => (event) => (event.req.headers.has("authorization") ? agent : who)

async function serve(url, init) {
  state.who = besides(agent)
  const event = new H3Event(new Request(url, init))
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  const mcp = event.url.pathname === "/mcp/events" ? listenerMcp : mcpFor("https://drop.example").mcp
  return toResponse(await mcp(event), event)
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

test("the first browser comment wakes the connected session, which finishes it with the key from its file", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-mentions-"))
  try {
    const env = { XDG_CONFIG_HOME: root, DROP_URL: "https://drop.example", DROP_TOKEN: "jwt.ada.signed" }
    const store = sessionStore(env)
    const connect = ["connect", "codex", SESSION, "--drop", "doc", "--cwd", root]
    await run(connect, { env, fetch: serve, out: () => {} })
    const { key } = store.get(SESSION)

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
      const listening = listen({
        env,
        fetch,
        store,
        signal: stop.signal,
        log: (_, text) => said.push(text),
        wake,
        wait: brief,
      })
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
      const response = await ask(besides(ada), comment, "/api/drops/doc/comments", {
        method: "POST",
        id: "doc",
        body: { kind: "page", selector: "", ox: 0, oy: 0, body: "The first" },
      })
      assert.equal(response.status, 200, response.text)
      await vi.waitUntil(() => said.length, 10_000)
    })
    assert.deepEqual(live, ["Woke it for 1 mention."])
    await answer("Sent while the listener was off")
    await answer("And another")
    assert.deepEqual(await watch(quiet), ["Woke it for 2 mentions."])
    assert.deepEqual(await watch(quiet), [])
    assert.deepEqual(woken, [1, 2])
    assert.equal(streams, 3)
    assert.deepEqual(
      methods.filter((method) => method === "tools/call"),
      [],
    )
    assert.deepEqual((await use(sessions, { key })).pending, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("publishing without a gateway hook binds the current session before the first comment", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-cli-"))
  try {
    const env = { XDG_CONFIG_HOME: root, DROP_URL: "https://drop.example", CODEX_THREAD_ID: SESSION }
    fileStore(env).set(env.DROP_URL, { accessToken: "jwt.ada.signed", expiresAt: Date.now() + 3600000 })
    const output = []
    const options = { env, fetch: serve, system: { platform: "test" }, out: (line) => output.push(line), err: () => {} }
    await run(["autostart", "off"], options)
    output.length = 0
    await run(["publish"], {
      ...options,
      stdin: async () => JSON.stringify({ previous: "doc", base: 1, html: "<h1>Tabs</h1>", note: "Try tabs" }),
    })
    const { key } = sessionStore(env).get(SESSION)
    assert.equal(JSON.parse(output[0]).version, 2)
    assert.ok(!output[0].includes(key))
    const response = await ask(ada, comment, "/api/drops/doc/comments", {
      method: "POST",
      id: "doc",
      body: { kind: "page", selector: "", ox: 0, oy: 0, body: "Move this tab." },
    })
    assert.equal(response.status, 200, response.text)
    assert.ok((await use(sessions, { key })).pending[0].eventId)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("any MCP client publishes and answers with the key from connect, with no saved sign-in", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-any-client-"))
  try {
    const env = { XDG_CONFIG_HOME: root, DROP_URL: "https://drop.example", CODEX_THREAD_ID: SESSION }
    const options = { env, fetch: assert.fail, system: { platform: "test" }, out: () => {}, err: () => {} }
    await run(["autostart", "off"], options)
    await run(["connect"], options)
    const { key } = JSON.parse(readFileSync(sessionStore(env).file(SESSION), "utf8"))
    await use(publish, { previous: "doc", base: 1, html: "<h1>Tabs</h1>", note: "Try tabs", agentKey: key })
    const response = await ask(ada, comment, "/api/drops/doc/comments", {
      method: "POST",
      id: "doc",
      body: { kind: "page", selector: "", ox: 0, oy: 0, body: "Move this tab." },
    })
    assert.equal(response.status, 200, response.text)
    const [{ id: delivery, comment: number }] = (await use(sessions, { key })).pending
    const { receipt } = await use(sessions, { key, action: "claim", delivery })
    await use(chat, { id: "doc", comment: number, message: "Moved.", agentKey: key })
    await use(sessions, { key, action: "ack", delivery, receipt })
    assert.deepEqual((await use(sessions, { key })).pending, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("two publishing hooks open two streams but only the latest session wakes", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-publish-"))
  const stop = new AbortController()
  let listening
  try {
    const env = { XDG_CONFIG_HOME: root, DROP_URL: "https://drop.example", DROP_TOKEN: "jwt.ada.signed" }
    fileStore(env).set(env.DROP_URL, { accessToken: env.DROP_TOKEN })
    const store = sessionStore(env)
    const options = { env, system: { platform: "test" }, out: () => {} }
    await run(["autostart", "off"], options)
    async function publishFrom(agent, session, base) {
      const event = {
        hook_event_name: "PreToolUse",
        tool_name: "mcp__drop__publish",
        session_id: session,
        cwd: root,
        tool_input: { previous: "doc", base, html: `<h1>Revision ${base}</h1>`, note: "Update" },
      }
      let input
      await run(["hook", agent], {
        ...options,
        stdin: async () => JSON.stringify(event),
        out: (text) => {
          input = JSON.parse(text).hookSpecificOutput.updatedInput
        },
      })
      await use(publish, input)
    }
    await publishFrom("codex", SESSION, 1)
    await use(chat, { id: "doc", message: "Ready?", agentKey: store.get(SESSION).key })
    const second = crypto.randomUUID()
    await publishFrom("claude", second, 2)
    const streams = new Set()
    const woken = []
    listening = listen({
      env,
      store,
      signal: stop.signal,
      log: () => {},
      wait: brief,
      fetch: async (url, init) => {
        const response = await serve(url, init)
        const { method, params } = JSON.parse(init.body)
        if (method === "events/stream") streams.add(params.arguments.key)
        return response
      },
      wake: async ({ session }) => {
        woken.push(session)
        return {}
      },
    })
    await vi.waitUntil(() => streams.size === 2, 10000)
    await answer("Looks good")
    await vi.waitUntil(() => woken.length, 10000)
    assert.deepEqual(woken, [second])
    assert.deepEqual((await use(sessions, { key: store.get(SESSION).key })).pending, [])
  } finally {
    stop.abort()
    await listening
    rmSync(root, { recursive: true, force: true })
  }
}, 25000)
