import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, planOf, queries, settle, sql, state } from "../cost/harness.mjs"
import { ada, agent, ask, boss, guest, mate, mcp, seed } from "./people.mjs"

const { startListening, stopListening } = await import("../../server/utils/agent-states.ts")
const { openSession } = await import("../../server/utils/agent-listeners.ts")
const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chatTool } = await import("../../server/mcp/tools/chat.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: comment } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: mentions } = await import("../../server/api/drops/[id]/agent-mentions.get.ts")
const { default: inboxGet } = await import("../../server/api/inbox/index.get.ts")

migrate()
beforeEach(seed)
afterEach(settle)

const call = mcp([sessions, chatTool, publish])
const key = crypto.randomUUID()
const hash = await openSession({ ...agent, clientId: undefined }, key)
async function run(tool, input) {
  const result = await call(agent, tool, input)
  assert.ok(!result.isError, result.content[0].text)
  return result.structuredContent
}
const release = (base = 1, agentKey = key) =>
  run(publish, { previous: "doc", base, html: `<h1>Version ${base}</h1>`, note: "Next", agentKey })
const listen = () => startListening(undefined, "ada", hash)
const chat = (who) => ask(who, mentions, "/api/drops/doc/agent-mentions", { id: "doc" })
const current = async () => (await chat(ada)).body.current
const write = async () => {
  const body = { kind: "page", selector: "", ox: 0, oy: 0, body: "Move this tab." }
  const response = await ask(ada, comment, "/api/drops/doc/comments", { id: "doc", method: "POST", body })
  assert.equal(response.status, 200, response.text)
}

/** Drops in a folder ada follows as a queue, so each is a task in the Inbox. */
function queue(...ids) {
  insertDrop("dir", { kind: "folder", filename: "dir", blob_key: null, owner_id: "ada", publisher_id: "ada" })
  sql.exec("INSERT INTO inbox_follows (user_id, folder_id, at, queue) VALUES ('ada', 'dir', 1, 1)")
  for (const id of ids)
    sql
      .prepare("UPDATE drops SET parent_id = 'dir', actor_kind = 'agent', actor_name = 'Claude Code' WHERE id = ?")
      .run(id)
}
const inbox = async (who = ada) => (await ask(who, inboxGet, "/api/inbox?view=pending&includeSent=1")).body

test("chat shows the publishing session as closed, listening, then working until it acknowledges", async () => {
  assert.equal(await current(), undefined)
  await release()
  assert.deepEqual(await current(), { name: "Claude Code", state: "closed", endsIn: 0 })

  const until = await listen()
  const { endsIn, ...listening } = await current()
  assert.deepEqual(listening, { name: "Claude Code", state: "listening" })
  assert.ok(endsIn > 0 && endsIn <= until)

  await write()
  assert.equal((await current()).state, "listening")
  const [{ id: delivery }] = (await run(sessions, { key })).pending
  const { receipt } = await run(sessions, { key, action: "claim", delivery })
  assert.equal((await current()).state, "working")
  await run(sessions, { key, action: "ack", delivery, receipt })
  assert.equal((await current()).state, "listening")

  await stopListening("ada", hash, until)
  assert.equal((await current()).state, "closed")
})

test("chat asks again when the oldest claim runs out, not the latest", async () => {
  await release()
  await write()
  await write()
  const { pending } = await run(sessions, { key })
  for (const { id: delivery } of pending) await run(sessions, { key, action: "claim", delivery })
  sql.prepare("UPDATE agent_deliveries SET claimed_at = claimed_at - 600000 WHERE id = ?").run(pending[0].id)
  const { state: working, endsIn } = await current()
  assert.equal(working, "working")
  assert.ok(endsIn > 0 && endsIn <= 5 * 60_000)
})

test("connecting a listening agent to a browser publish refreshes open chat once", async () => {
  await listen()
  await settle()
  state.notices.length = 0
  assert.equal(await current(), undefined)
  const connect = () => run(sessions, { key, action: "connect", id: "doc" })
  await connect()
  assert.equal((await current()).state, "listening")
  await connect()
  await settle()
  assert.deepEqual(
    state.notices.map(({ definition, users }) => [definition, users]),
    [["inbox", ["ada"]]],
  )
})

test("only the session's account is told live, when the state changes and not when it is renewed", async () => {
  await release()
  await write()
  const told = async (change) => {
    state.notices.length = 0
    const result = await change()
    await settle()
    return [state.notices.map(({ definition, users }) => [definition, users]), result]
  }
  const once = [["inbox", ["ada"]]]
  assert.deepEqual((await told(listen))[0], once)
  await new Promise((resolve) => setTimeout(resolve, 2))
  const [renewed, until] = await told(listen)
  assert.deepEqual(renewed, [])
  const [{ id: delivery }] = (await run(sessions, { key })).pending
  const [claimed, { receipt }] = await told(() => run(sessions, { key, action: "claim", delivery }))
  assert.deepEqual(claimed, once)
  assert.deepEqual((await told(() => run(sessions, { key, action: "ack", delivery, receipt })))[0], once)
  assert.deepEqual((await told(() => stopListening("ada", hash, until - 1)))[0], [])
  assert.deepEqual((await told(() => stopListening("ada", hash, until)))[0], once)
})

test("a session that vanished without closing its stream reads as closed when its lease runs out", async () => {
  await release()
  await listen()
  sql.exec(`UPDATE agent_listening SET until = ${Date.now() - 1}`)
  assert.equal((await current()).state, "closed")
})

test("a session that published an older version does not speak for the drop", async () => {
  await release()
  await listen()
  await release(2, crypto.randomUUID())
  assert.equal((await current()).state, "closed")
  assert.equal((await current()).name, "Claude Code 2")
})

test("only the session's own account learns its state", async () => {
  await release()
  await listen()
  for (const who of [mate, boss]) {
    const { status, text } = await chat(who)
    assert.equal(status, 200, text)
    assert.doesNotMatch(text, /listening|current|Claude/)
  }
  assert.equal((await chat(guest)).status, 401)
  assert.equal((await chat(agent)).status, 403)
})

test("an Inbox row carries its agent's state, and the page says when to ask again", async () => {
  await release()
  queue("doc")
  const row = async () => (await inbox()).items.find((item) => item.kind === "task").author.state
  assert.equal(await row(), undefined)
  await listen()
  const page = await inbox()
  assert.equal(page.items[0].author.state, "listening")
  assert.ok(page.nextWakeIn > 0 && page.nextWakeIn <= 120_000)
  const cursor = `${Date.now() + 1000}.q:next`
  const older = (await ask(ada, inboxGet, `/api/inbox?view=pending&includeSent=1&cursor=${cursor}`)).body
  assert.equal(older.items[0].author.state, "listening")
  assert.ok(older.nextWakeIn > 0 && older.nextWakeIn <= 120_000)
  await write()
  const [{ id: delivery }] = (await run(sessions, { key })).pending
  await run(sessions, { key, action: "claim", delivery })
  assert.equal(await row(), "working")
})

test("a teammate's agent of the same name never shows my session's state", async () => {
  await release()
  await listen()
  sql.exec("INSERT INTO inbox_follows (user_id, folder_id, at, queue) VALUES ('ada', 'doc', 1, 0)")
  const said = await call({ ...mate, actorKind: "agent", actorName: "Claude Code" }, chatTool, {
    id: "doc",
    message: "@ada look",
    mentions: ["ada"],
  })
  assert.ok(!said.isError, said.content[0].text)
  const [item] = (await inbox()).items
  assert.equal(item.author.agent, "Claude")
  assert.equal(item.author.state, undefined)
})

test("an Inbox page reads the state of all its agents in one indexed query", async () => {
  const ids = Array.from({ length: 12 }, (_, index) => `card${index}`)
  for (const id of ids) {
    insertDrop(id, { owner_id: "ada", publisher_id: "ada" })
    sql
      .prepare(
        "INSERT INTO agent_targets (id, user_id, drop_id, key_hash, name) VALUES (?, 'ada', ?, ?, 'Claude Code')",
      )
      .run(`agent:${id}`, id, hash)
    sql.prepare("INSERT INTO agent_publications (drop_id, version, agent_id) VALUES (?, 1, ?)").run(id, `agent:${id}`)
  }
  queue(...ids)
  await listen()
  queries.length = 0
  const { items } = await inbox()
  assert.deepEqual(
    items.map((item) => item.author.state),
    ids.map(() => "listening"),
  )
  const reads = queries.filter(({ query }) => query.includes("agent_listening"))
  assert.equal(reads.length, 1)
  assert.doesNotMatch(planOf(reads[0]), /SCAN (a|l|p|r|d)\b/)
})
