import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "h3"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { event, migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: reply } = await import("../../server/mcp/tools/reply.ts")
const { default: approve } = await import("../../server/api/drops/[id]/approval.put.ts")
const { default: watchGet } = await import("../../server/api/drops/[id]/watch.get.ts")
const { addThread } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { seal } = await import("../../server/utils/review.ts")

const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }

migrate()
beforeEach(() => {
  reset()
  state.who = agent
})

const server = createMcpHandler({ name: "drop-test", version: "1", origin: false, tools: [publish, reply] })
async function call(tool, input) {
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
  const body = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  assert.equal(body.error, undefined, body.error?.message)
  assert.equal(body.result.isError, undefined, body.result.content?.[0]?.text)
  return body.result
}

const published = async () =>
  (await call(publish, { markdown: "# Plan\n\nOne", note: "First", lifetime: "review" })).structuredContent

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

/** Polls as the command does: the URL inside its single quotes. */
async function poll(command) {
  const url = new URL(command.match(/^URL='([^']+)'/)[1])
  const request = event(url.pathname + url.search)
  request.context.params = { id: url.pathname.split("/")[3] }
  const response = await watchGet(request)
  return { status: response.status, text: await response.text() }
}

test("publish and reply give the owner's agent a watch command, and nobody else", async () => {
  const doc = await published()
  assert.match(
    doc.watch,
    /^URL='https:\/\/drop\.example\/api\/drops\/[^']+\/watch\?key=[^']+'; F=\$\(mktemp\); for i in \$\(seq 345\)/,
  )
  assert.match(doc.watch, /Stop watching\."$/)
  const thread = await comment(doc.id)
  const answered = await call(reply, { id: doc.id, comment: thread.n, body: "Done" })
  assert.ok(answered.structuredContent.watch)
  assert.match(answered.content[0].text, /run this in the background/i)

  state.who = { ...agent, actorKind: "browser" }
  const person = await call(publish, { markdown: "# B", note: "B", lifetime: "review" })
  assert.equal(person.structuredContent.watch, undefined)
})

test("the watch answers 204 until the owner comments as a person, then names the comment and never its text", async () => {
  const doc = await published()
  assert.deepEqual(await poll(doc.watch), { status: 204, text: "" })
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  await comment(doc.id, { id: "owner", name: "Owner" }, { id: "claude", name: "Claude Code" })
  await comment(doc.id, { id: "mate", name: "Mate" })
  assert.equal((await poll(doc.watch)).status, 204)
  const thread = await comment(doc.id)
  const seen = await poll(doc.watch)
  assert.deepEqual(seen, { status: 200, text: `Owner commented (#${thread.n}). Call read_drop ${doc.id}.` })
})

test("the owner's approval wakes the watch", async () => {
  const doc = await published()
  sql.exec(`UPDATE drops SET resources = '[{"url":"https://github.com/acme/app/pull/1"}]' WHERE id = '${doc.id}'`)
  state.who = who
  const request = event(`/api/drops/${doc.id}/approval`, "PUT")
  request.context.params = { id: doc.id }
  request.waitUntil = () => {}
  await approve(request)
  assert.deepEqual(await poll(doc.watch), { status: 200, text: `Owner approved version 1. Call read_drop ${doc.id}.` })
})

test("a failing read answers 503, so the command keeps polling", async () => {
  const doc = await published()
  sql.exec("ALTER TABLE drop_approvals RENAME TO drop_approvals_gone")
  try {
    assert.equal((await poll(doc.watch)).status, 503)
  } finally {
    sql.exec("ALTER TABLE drop_approvals_gone RENAME TO drop_approvals")
  }
})

test("an expired key or a trashed drop answers 410, and a key for another drop 404", async () => {
  const doc = await published()
  const other = await published()
  const swap = (command, id) => command.replace(`/drops/${other.id}/`, `/drops/${id}/`)
  assert.equal((await poll(swap(other.watch, doc.id))).status, 404)

  const past = Date.now() - 3 * 3_600_000
  const key = await seal(event("/"), "watch", { d: doc.id, since: past, exp: past + 7_200_000 })
  const expired = `URL='https://drop.example/api/drops/${doc.id}/watch?key=${encodeURIComponent(key)}';`
  assert.deepEqual(await poll(expired), { status: 410, text: "Review window over. Stop watching." })

  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = ?").run(Date.now(), doc.id)
  assert.equal((await poll(doc.watch)).status, 410)
})
