import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: reply } = await import("../../server/mcp/tools/reply.ts")
const { default: updateDrop } = await import("../../server/mcp/tools/update_drop.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { addThread, editMessage, replyTo } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { MCP_INSTRUCTIONS } = await import("../../shared/mcp.ts")
const { default: cleanup } = await import("../../server/schedules/cleanup.ts")

const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }

migrate()
beforeEach(() => {
  reset()
  state.who = agent
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, reply, updateDrop, readDrop],
})
async function call(tool, input, { failing = false } = {}) {
  const request = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: tool.name, arguments: input },
      }),
    }),
  )
  request.context.log = { set() {}, error() {}, warn() {} }
  const text = await (await toResponse(await server(request), request)).text()
  const { result } = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  if (!failing) assert.equal(result.isError, undefined, result.content?.[0]?.text)
  return result
}

const published = async (extra = { lifetime: "review" }) =>
  (await call(publish, { markdown: "# Plan\n\nOne", note: "First", ...extra })).structuredContent

const comment = async (id, author = { id: "owner", name: "Owner" }, actor) =>
  addThread(await findDrop(id), {
    fields: {
      kind: "page",
      selector: "",
      ox: 0,
      oy: 0,
      ow: 0,
      oh: 0,
      quote: null,
      label: null,
      page: null,
      elementX: null,
      elementY: null,
    },
    body: "Make the title shorter",
    author,
    ...(actor ? { actor } : {}),
  })

const mate = { id: "mate", name: "Mate" }
const addMate = () =>
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
const shareAs = (id, share) => sql.prepare("UPDATE drops SET share = ? WHERE id = ?").run(share, id)

test("agents can route open questions through chat without an Inbox skill", () => {
  assert.match(MCP_INSTRUCTIONS, /read_drop.*chat.*answers.*open/i)
  assert.match(MCP_INSTRUCTIONS, /permission.*list_mention_targets.*@username.*@name.*mentions.*requestId/i)
  assert.match(MCP_INSTRUCTIONS, /no duplicate.*card.*email/i)
  assert.match(MCP_INSTRUCTIONS, /agent_mentions.*claim.*reply.*verify.*ack/i)
  assert.match(MCP_INSTRUCTIONS, /mentions.*never.*authoriz/i)
})

test("read_drop gives each reply its message id and the time of its edit", async () => {
  const doc = await published()
  const thread = await comment(doc.id)
  const first = await replyTo(thread, { id: "owner" }, "Same words")
  const second = await replyTo(thread, { id: "owner" }, "Same words")
  const [before] = (await call(readDrop, { id: doc.id })).structuredContent.comments
  assert.equal(before.messageId, thread.messages[0].id)
  assert.deepEqual(
    before.replies.map((item) => item.messageId),
    [first.id, second.id],
  )
  await editMessage(second, "Clarification")
  const edited = await call(readDrop, { id: doc.id })
  const [after] = edited.structuredContent.comments
  assert.ok(after.updatedAt > before.updatedAt)
  assert.ok(after.replies[1].editedAt)
  assert.ok(edited.content[0].text.includes(`updatedAt=${after.updatedAt}`))
  assert.ok(edited.content[0].text.includes(`messageId=${second.id} editedAt=${after.replies[1].editedAt}`))
})

test("a single version closes only the reviewed threads and a retry cannot publish it twice", async () => {
  const doc = await published()
  const changed = await comment(doc.id)
  const covered = await comment(doc.id)
  const read = (await call(readDrop, { id: doc.id })).structuredContent
  const resolves = read.comments.map(({ n, updatedAt }) => ({ n, updatedAt }))
  await replyTo(changed, { id: "owner" }, "Keep the old title")
  const batch = {
    previous: doc.id,
    base: read.version,
    markdown: "# Plan\n\nTwo",
    changelog: "Update the plan",
    resolves,
  }
  const missingBase = await call(publish, { ...batch, base: undefined }, { failing: true })
  assert.equal(missingBase.isError, true)
  assert.match(missingBase.content[0].text, /previous and base/)
  const result = (await call(publish, batch)).structuredContent
  assert.equal(result.version, 2)
  assert.deepEqual(result.resolved, [covered.n])
  assert.deepEqual(result.changed, [changed.n])
  assert.equal((await call(publish, batch, { failing: true })).isError, true)
  const latest = (await call(readDrop, { id: doc.id })).structuredContent
  assert.equal(latest.version, 2)
  assert.deepEqual(
    latest.comments.map((item) => item.n),
    [changed.n],
  )
  const stale = await call(updateDrop, { id: doc.id, resolves: [resolves[0]] })
  assert.deepEqual(stale.structuredContent.changed, [changed.n])
  const { n, updatedAt } = latest.comments[0]
  const fresh = await call(updateDrop, { id: doc.id, resolves: [{ n, updatedAt }] })
  assert.deepEqual(fresh.structuredContent.resolved, [changed.n])
})

function replyDuringWrite(thread) {
  state.holdWrites = async () => {
    delete state.holdWrites
    await replyTo(thread, { id: "owner" }, "One more thing")
  }
}

test("a reply that lands during resolution keeps the thread open", async () => {
  const doc = await published()
  const thread = await comment(doc.id)
  replyDuringWrite(thread)
  const resolves = [{ n: thread.n, updatedAt: thread.updatedAt }]
  const result = await call(updateDrop, { id: doc.id, resolves })
  assert.deepEqual(result.structuredContent.changed, [thread.n])
  assert.equal(result.structuredContent.resolved, undefined)
  const read = await call(readDrop, { id: doc.id })
  assert.equal(read.structuredContent.comments[0].replies[0].body, "One more thing")
})

test("reply sends the agent's answer once but leaves a concurrent clarification open", async () => {
  const doc = await published()
  const thread = await comment(doc.id)
  replyDuringWrite(thread)
  const result = await call(reply, { id: doc.id, comment: thread.n, body: "Because it fits", resolve: true })
  assert.equal(result.structuredContent.resolved, false)
  assert.match(result.content[0].text, /Read it again before resolving/)
  const [current] = (await call(readDrop, { id: doc.id })).structuredContent.comments
  assert.deepEqual(
    current.replies.map((item) => item.body),
    ["One more thing", "Because it fits"],
  )
})

test("a reply on a closed thread can be read by message ID", async () => {
  const doc = await published()
  const thread = await comment(doc.id)
  await call(updateDrop, { id: doc.id, resolves: [{ n: thread.n, updatedAt: thread.updatedAt }] })
  const followUp = await replyTo(thread, { id: "owner" }, "Still wrong on mobile")
  const read = await call(readDrop, { id: doc.id, resolved: true })
  const [closed] = read.structuredContent.comments
  assert.equal(closed.replies[0].messageId, followUp.id)
  assert.equal(closed.replies[0].authorRole, "owner")
})

test("cleanup removes old activity and keeps recent activity", async () => {
  const doc = await published()
  await comment(doc.id)
  sql.prepare("UPDATE watch_events SET recorded_at = 0").run()
  await comment(doc.id)
  await cleanup.run({ scheduledAt: new Date() })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM watch_events").get().n, 1)
})

test("read_drop distinguishes the owner, a collaborator with the same name, and the owner's agent in a thread", async () => {
  const doc = await published()
  addMate()
  shareAs(doc.id, "public_edit")
  const collab = { ...mate, name: "Owner" }
  const owner = { id: "owner", name: "Owner" }
  const thread = await comment(doc.id, collab)
  await replyTo(thread, owner, "Owner feedback")
  await replyTo(thread, collab, "Collaborator feedback")
  await replyTo(thread, owner, "Agent feedback", { actor: { id: "claude", name: "Claude Code" } })
  const read = await call(readDrop, { id: doc.id })
  const [shown] = read.structuredContent.comments
  assert.equal(shown.authorRole, "other")
  assert.deepEqual(
    shown.replies.map(({ authorRole }) => authorRole),
    ["owner", "other", "agent"],
  )
  assert.match(read.content[0].text, /\[owner\].*Owner feedback/)
  assert.match(read.content[0].text, /\[other\].*Collaborator feedback/)
  assert.match(read.content[0].text, /\[agent\].*Agent feedback/)
})

test("only an open thread the agent names shows it working", async () => {
  state.who = { ...agent, actorName: "Executor" }
  const doc = await published()
  const thread = await comment(doc.id)
  const working = () => state.notices.filter(({ body }) => body.type === "watch").map(({ body }) => body)
  await call(readDrop, { id: doc.id })
  await call(readDrop, { id: doc.id, workingOn: 555 })
  assert.deepEqual(working(), [])
  await call(readDrop, { id: doc.id, harness: "Claude Code", workingOn: thread.n })
  assert.deepEqual(working(), [
    {
      type: "watch",
      owner: "Owner",
      name: "Claude Code",
      image: "/agents/claude.svg",
      via: "Executor",
      working: { thread: thread.n, last: thread.messages[0].id },
    },
  ])
})
