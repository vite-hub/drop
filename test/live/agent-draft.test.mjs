import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { mcpClient } from "../mcp/client.mjs"
import { insertDrop, migrate, objects, reset, sql, state, who } from "../cost/harness.mjs"

const { mcpFor } = await import("../../server/mcp/index.ts")
const { default: draftTool } = await import("../../server/mcp/tools/draft.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: putDraft } = await import("../../server/api/drops/[id]/draft.put.ts")
const { default: getDraft } = await import("../../server/api/drops/[id]/draft.get.ts")
const { default: latest } = await import("../../server/realtime/latest.ts")
const { AGENT_DRAFT_IDLE_MS, cleanupIdleAgentDrafts } = await import("../../server/utils/agent-drafts.ts")

migrate()
const ID = "3f1c7a520000"
const PREVIEW = `previews/${ID}.json`
const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
const reader = { ...who, userId: "reader", name: "Reader", email: "reader@example.com", actorName: "Reader" }
beforeEach(() => {
  reset()
  state.who = agent
  insertDrop(ID, { version: 2 })
})

const rpc = mcpClient([draftTool, publish])
async function call(tool, input) {
  const body = await rpc(tool, input)
  assert.ok(!body.error, body.error?.message)
  const result = body.result
  return { ...result.structuredContent, isError: result.isError, text: result.content[0].text }
}

function route(handler, method, body) {
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${ID}/draft`, {
      method,
      ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    }),
  )
  request.context.log = { set() {}, error() {}, warn() {} }
  request.context.params = { id: ID }
  return handler(request)
}
const statusOf = (promise) =>
  promise.then(
    () => 200,
    (error) => error.status,
  )
const digest = async () => (await latest.document.load({ documentId: ID })).digest

test.each([
  { realtime: false, advertised: false },
  { realtime: true, advertised: true },
])("MCP offers draft only with Realtime=$realtime", async ({ realtime, advertised }) => {
  state.realtime = realtime
  try {
    const origin = `https://drafts-${realtime}.example`
    const { mcp } = mcpFor(origin)
    assert.equal(
      mcp.definitions.some(({ name }) => name === "draft"),
      advertised,
    )
    const request = new H3Event(
      new Request(`${origin}/mcp`, {
        method: "POST",
        headers: {
          authorization: "Bearer token",
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
        }),
      }),
    )
    const response = await mcp(request)
    const text = await response.text()
    assert.equal(response.status, 200, text)
    const { result } = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
    assert.equal(/\bcall draft\b/.test(result.instructions), advertised)
  } finally {
    delete state.realtime
  }
})

test("an agent's draft flips the latest room's digest once, and each write sends a notice with its rev", async () => {
  assert.equal(await digest(), "2")
  const { isError, ...first } = await call(draftTool, {
    previous: ID,
    base: 2,
    markdown: "# Plan\n",
    agent: { model: "claude-opus-5-5", harness: "Claude Code" },
  })
  assert.ok(!isError, first.text)
  assert.deepEqual(first, {
    id: ID,
    rev: 1,
    base: 2,
    text: `Draft 1 of v3 of ${ID} is live for its readers. Keep calling draft with the whole Markdown as you write, then publish with previous: ${ID} and base: 2.`,
  })
  assert.equal(await digest(), "2+draft")
  assert.deepEqual(state.refreshedLinks, [ID], "the start re-seeds the room so late joiners see the draft")

  const again = await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n\nMore.\n" })
  assert.deepEqual(again, { id: ID, rev: 2, base: 2, started: false })
  assert.deepEqual(state.refreshedLinks, [ID], "a later write only sends a notice")
  assert.deepEqual(state.notices, [
    { definition: "latest", room: ID, body: { type: "draft", rev: 1 } },
    { definition: "latest", room: ID, body: { type: "draft", rev: 2 } },
  ])
})

test("only the drop's owner or an editor writes a draft, on the latest version of a Markdown doc", async () => {
  state.who = reader
  assert.equal(await statusOf(route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })), 404)
  state.who = null
  assert.equal(await statusOf(route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })), 401)
  state.who = agent
  assert.equal(await statusOf(route(putDraft, "PUT", { base: 1, markdown: "# Plan\n" })), 409)
  insertDrop("8k2m4n6p8q0r", { kind: "html", filename: "page.html", blob_key: "page.html" })
  const html = await call(draftTool, { previous: "8k2m4n6p8q0r", base: 1, markdown: "# Plan\n" })
  assert.equal(html.isError, true)
  assert.match(html.text, /only a Markdown doc takes a draft/)
  assert.equal(objects.has(PREVIEW), false)
})

test("drafts share the publish burst limit's size, per drop and person", async () => {
  state.burstCounts = new Map()
  try {
    for (let rev = 1; rev <= 30; rev++) await route(putDraft, "PUT", { base: 2, markdown: `# Plan ${rev}\n` })
    await assert.rejects(route(putDraft, "PUT", { base: 2, markdown: "# Plan 31\n" }), (error) => {
      assert.equal(error.status, 429)
      assert.equal(error.headers.get("retry-after"), "42")
      return true
    })
    assert.deepEqual(state.bursts.at(-1), { bucket: "agent-draft", key: `${ID}:owner`, limit: 30, window: "1m" })
  } finally {
    delete state.burstCounts
  }
})

test("publishing the next version deletes the draft and the room goes back to the version", async () => {
  await call(draftTool, { previous: ID, base: 2, markdown: "# Plan\n\nHalf" })
  state.refreshedLinks.length = 0
  const next = await call(publish, { previous: ID, base: 2, markdown: "# Plan\n\nDone.\n", note: "Done" })
  assert.ok(!next.isError, next.text)
  assert.equal(objects.has(PREVIEW), false)
  assert.deepEqual(state.refreshedLinks, [ID])
  assert.equal(await digest(), "3")
  assert.equal(await statusOf(route(getDraft, "GET")), 404)
})

test("publishing the next version succeeds on a host without Realtime", async () => {
  state.realtime = false
  try {
    const next = await call(publish, { previous: ID, base: 2, markdown: "# Published\n", note: "Updated the plan" })
    assert.ok(!next.isError, next.text)
    assert.equal(await digest(), "3")
  } finally {
    delete state.realtime
  }
})

test("writing a draft succeeds even if the room cannot refresh or deliver the notice", async () => {
  state.failRealtimeDelivery = true
  try {
    const draft = await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })
    assert.deepEqual(draft, { id: ID, rev: 1, base: 2, started: true })
    assert.equal(await digest(), "2+draft")
    assert.deepEqual(state.refreshedLinks, [ID])
    assert.deepEqual(state.notices, [{ definition: "latest", room: ID, body: { type: "draft", rev: 1 } }])
  } finally {
    delete state.failRealtimeDelivery
  }
})

test("a draft nobody writes for ten minutes stops showing, and the cleanup deletes it and refreshes its link", async () => {
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })
  insertDrop("8k2m4n6p8q0r", { version: 1 })
  await call(draftTool, { previous: "8k2m4n6p8q0r", base: 1, markdown: "# Other\n" })
  const stale = objects.get(PREVIEW)
  const idle = Date.now() - AGENT_DRAFT_IDLE_MS - 1
  const body = { ...JSON.parse(await stale.body.text()), updatedAt: idle }
  objects.set(PREVIEW, { ...stale, body: new Blob([JSON.stringify(body)]), uploadedAt: new Date(idle) })
  state.refreshedLinks.length = 0

  assert.equal(await digest(), "2", "late joiners don't see an idle draft")
  assert.equal(await statusOf(route(getDraft, "GET")), 404)
  assert.deepEqual(await cleanupIdleAgentDrafts(new Date()), { deleted: 1 })
  assert.equal(objects.has(PREVIEW), false)
  assert.equal(objects.has("previews/8k2m4n6p8q0r.json"), true, "a draft still being written stays")
  assert.deepEqual(state.refreshedLinks, [ID])
})

async function idleDraft(path = PREVIEW) {
  const stale = objects.get(path)
  const idle = Date.now() - AGENT_DRAFT_IDLE_MS - 1
  const body = { ...JSON.parse(await stale.body.text()), updatedAt: idle }
  objects.set(path, { ...stale, body: new Blob([JSON.stringify(body)]), uploadedAt: new Date(idle) })
}

test("the cleanup keeps a draft an agent writes again while it runs", async () => {
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })
  await idleDraft()
  state.refreshedLinks.length = 0
  const { list } = state.blob
  state.blob.list = async (options) => {
    const listed = await list(options)
    await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n\nMore\n" })
    return listed
  }
  try {
    assert.deepEqual(await cleanupIdleAgentDrafts(new Date()), { deleted: 0 })
  } finally {
    state.blob.list = list
  }
  assert.equal(objects.has(PREVIEW), true)
  assert.equal(await digest(), "2+draft")
})

test("when one idle draft cannot be deleted, the links of the deleted ones still refresh", async () => {
  const other = "previews/8k2m4n6p8q0r.json"
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })
  insertDrop("8k2m4n6p8q0r", { version: 1 })
  await call(draftTool, { previous: "8k2m4n6p8q0r", base: 1, markdown: "# Other\n" })
  await idleDraft()
  await idleDraft(other)
  state.refreshedLinks.length = 0
  const remove = state.blob.delete
  state.blob.delete = async (keys) => (keys.includes(other) ? [new Error("storage is down")] : remove(keys))
  try {
    await assert.rejects(cleanupIdleAgentDrafts(new Date()), /storage is down/)
  } finally {
    state.blob.delete = remove
  }
  assert.equal(objects.has(PREVIEW), false)
  assert.equal(objects.has(other), true)
  assert.deepEqual(state.refreshedLinks, [ID])
})

test("when one idle draft cannot be looked at, the cleanup reports it after refreshing the deleted ones", async () => {
  const other = "previews/8k2m4n6p8q0r.json"
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })
  insertDrop("8k2m4n6p8q0r", { version: 1 })
  await call(draftTool, { previous: "8k2m4n6p8q0r", base: 1, markdown: "# Other\n" })
  await idleDraft()
  await idleDraft(other)
  state.refreshedLinks.length = 0
  const { head } = state.blob
  state.blob.head = async (key) => (key === other ? [new Error("storage is down"), null] : head(key))
  try {
    await assert.rejects(cleanupIdleAgentDrafts(new Date()), /storage is down/)
  } finally {
    state.blob.head = head
  }
  assert.equal(objects.has(PREVIEW), false)
  assert.equal(objects.has(other), true)
  assert.deepEqual(state.refreshedLinks, [ID])
})

test("a draft that is gone by the second look is skipped without an error", async () => {
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })
  await idleDraft()
  const { head } = state.blob
  state.blob.head = async (key) => {
    objects.delete(key)
    return [Object.assign(new Error("No such blob"), { code: "BLOB_NOT_FOUND" }), null]
  }
  try {
    assert.deepEqual(await cleanupIdleAgentDrafts(new Date()), { deleted: 0 })
  } finally {
    state.blob.head = head
  }
})

test("people who can view the doc read the draft rendered like a published doc, half-written blocks closed", async () => {
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n\n::callout\nSee below\n\n```ts\nconst a = 1" })
  const draft = await route(getDraft, "GET")
  assert.equal(draft.rev, 1)
  assert.equal(draft.base, 2)
  assert.equal(draft.version, 3)
  assert.equal(typeof draft.updatedAt, "number")
  assert.equal(draft.content, "# Plan\n\n::callout\nSee below\n\n```ts\nconst a = 1")
  assert.deepEqual(draft.author, { name: who.name, image: who.image ?? null })
  assert.equal(draft.agent.name, "Claude")
  assert.match(draft.html, /<h1[^>]*>Plan<\/h1>/)
  assert.match(draft.html, /<pre[^>]*data-language="ts"/)
  assert.match(draft.html, /const/)
  assert.doesNotMatch(draft.html, /render-error|```/)

  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n\nIntro with **bold" })
  const next = await route(getDraft, "GET")
  assert.equal(next.rev, 2)
  assert.match(next.html, /<strong>bold<\/strong>/)

  state.who = null
  assert.equal((await route(getDraft, "GET")).rev, 2, "anyone with a public link watches the draft")
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = ?").run(ID)
  state.who = reader
  assert.equal(await statusOf(route(getDraft, "GET")), 404, "a private doc's draft is private too")
  state.who = null
  assert.equal(await statusOf(route(getDraft, "GET")), 404)
})

test("a draft shows the images already on the doc where the Markdown links them as ./<name>", async () => {
  insertDrop("9d1a2b3c4d5e", {
    kind: "image",
    filename: "diagram.png",
    blob_key: "images/diagram.png",
    parent_id: ID,
    parent_version: 2,
  })
  await route(putDraft, "PUT", { base: 2, markdown: "# Plan\n\n![Diagram](./diagram.png)\n\n![Later](./later.png)\n" })
  const draft = await route(getDraft, "GET")
  assert.match(draft.html, /src="https:\/\/drop\.example\/f\/images\/diagram\.png"/)
  assert.match(draft.content, /\(\.\/later\.png\)/, "an image not uploaded yet stays as written")
})

test("a Drop without Realtime refuses drafts, since nobody could watch them", async () => {
  state.realtime = false
  try {
    const refused = await call(draftTool, { previous: ID, base: 2, markdown: "# Plan\n" })
    assert.equal(refused.isError, true)
    assert.match(refused.text, /without Realtime/)
    assert.equal(await statusOf(route(putDraft, "PUT", { base: 2, markdown: "# Plan\n" })), 501)
    assert.equal(objects.has(PREVIEW), false)
  } finally {
    delete state.realtime
  }
})

test("only the agent's own person sees its session link on the draft", async () => {
  const thread = "claude:thread"
  await call(draftTool, {
    previous: ID,
    base: 2,
    markdown: "# Plan\n",
    agent: { harness: "Codex", model: "model-a", session: { thread } },
  })
  assert.equal((await route(getDraft, "GET")).agent.thread, thread)
  await call(draftTool, {
    previous: ID,
    base: 2,
    markdown: "# Plan revised",
    agent: { harness: "Codex", model: "model-a", session: { thread: "claude:later" } },
  })
  const { recentActions } = await import("../../server/utils/drop-actions.ts")
  const history = await recentActions(ID, who.userId)
  assert.deepEqual(
    history.map(({ kind, agent }) => [kind, agent.thread]),
    [
      ["draft", "claude:later"],
      ["start-draft", thread],
    ],
  )
  assert.doesNotMatch(JSON.stringify(await recentActions(ID, reader.userId)), /claude:|Plan revised/)

  for (const viewer of [reader, null]) {
    state.who = viewer
    const seen = await route(getDraft, "GET")
    assert.equal(seen.agent.thread, undefined)
    assert.equal(seen.agent.model, "model-a")
  }
})
