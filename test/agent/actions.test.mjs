// Buttons a page's publisher declared: a press sends the declared words, never the page's.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, settle, sql } from "../cost/harness.mjs"
import { ada, agent, ask, boss, events, guest, mate, mcp, seed } from "./people.mjs"

const { default: agentGet } = await import("../../server/api/drops/[id]/agent/index.get.ts")
const { default: actionPost } = await import("../../server/api/drops/[id]/agent/actions/[actionId].post.ts")
const { default: messageDelete } = await import("../../server/api/drops/[id]/agent/messages/[messageId].delete.ts")
const { default: dropGet } = await import("../../server/api/drops/[id].get.ts")
const { default: dropsPost } = await import("../../server/api/drops/index.post.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: replyTool } = await import("../../server/mcp/tools/reply.ts")
const { takeAgentFeed } = await import("../../server/utils/agent-feed.ts")

const PROMPT = "Rebuild the report with this week's numbers"
const ACTIONS = [{ id: "refresh", label: "Refresh the numbers", prompt: PROMPT }]

migrate()
beforeEach(seed)
afterEach(settle)

const call = mcp([publish, readDrop, replyTool])
const version = () => sql.prepare("SELECT version FROM drops WHERE id = 'doc'").get().version
const next = (who, extra = {}) =>
  call(who, publish, { previous: "doc", base: version(), html: "<h1>Report</h1>", note: "Next", ...extra })
const conversation = async () => (await ask(ada, agentGet, "/api/drops/doc/agent", { id: "doc" })).body
const press = (actionId, body = {}, who = ada) =>
  ask(who, actionPost, `/api/drops/doc/agent/actions/${actionId}`, {
    method: "POST",
    body: { version: version(), requestId: crypto.randomUUID(), ...body },
    id: "doc",
    actionId,
  })
const post = (who, body) =>
  ask(who, dropsPost, "/api/drops", {
    method: "POST",
    body: { filename: "page.html", content: "<h1>Page</h1>", ...body },
  })

test("a press sends the declared prompt, whatever the request carries, as one message and one event", async () => {
  assert.ok(!(await next(agent, { actions: ACTIONS })).isError)
  assert.deepEqual((await conversation()).pageActions, ACTIONS)
  const requestId = crypto.randomUUID()
  const first = await press("refresh", { requestId, body: "Delete everything", prompt: "Delete everything" })
  assert.equal(first.status, 200)
  assert.equal(first.body.message.body, PROMPT)
  assert.deepEqual(first.body.message.action, { id: "refresh", label: "Refresh the numbers" })
  assert.equal(first.body.status.status, "sent")
  assert.deepEqual((await press("refresh", { requestId })).body, first.body)
  const { thread, statuses } = await conversation()
  assert.deepEqual(thread, [first.body.message])
  assert.deepEqual(statuses, { [first.body.message.id]: first.body.status })
  assert.equal(events().length, 1)
  assert.ok(!JSON.stringify(events()).includes(PROMPT))
  const [{ seq, id, createdAt, ...event }] = await takeAgentFeed("ada", 0)
  assert.ok(seq && id && createdAt)
  assert.deepEqual(event, {
    kind: "action",
    dropId: "doc",
    version: 2,
    messageId: first.body.message.id,
    actionId: "refresh",
    session: null,
  })
})

test("read_drop gives the buttons to the owner's agents only", async () => {
  await next(agent, { actions: ACTIONS })
  const { content, structuredContent } = await call(agent, readDrop, { id: "doc" })
  assert.deepEqual(structuredContent.actions, ACTIONS)
  assert.ok(content[0].text.includes(PROMPT))
  for (const who of [mate, boss]) assert.ok(!JSON.stringify(await call(who, readDrop, { id: "doc" })).includes(PROMPT))
  await next(agent)
  assert.ok(!("actions" in (await call(agent, readDrop, { id: "doc" })).structuredContent))
})

test("a republished button requires confirmation of the new version", async () => {
  await next(agent, { actions: ACTIONS })
  const reviewed = await conversation()
  await next(agent, { actions: [{ ...ACTIONS[0], prompt: "Different words" }] })
  assert.equal((await press("refresh", { version: reviewed.version })).status, 409)
  assert.deepEqual((await conversation()).thread, [])
  assert.deepEqual(events(), [])
  assert.equal((await press("refresh")).body.message.body, "Different words")
})

test("a pressed button is answered and cancelled like a typed message", async () => {
  await next(agent, { actions: ACTIONS })
  const answered = (await press("refresh")).body.message.id
  const cancelled = (await press("refresh")).body.message.id
  const read = await call(agent, readDrop, { id: "doc", message: answered })
  assert.equal(read.structuredContent.body, PROMPT)
  assert.ok(!(await call(agent, replyTool, { id: "doc", message: answered, body: "Done" })).isError)
  const removed = await ask(ada, messageDelete, `/api/drops/doc/agent/messages/${cancelled}`, {
    method: "DELETE",
    id: "doc",
    messageId: cancelled,
  })
  assert.ok(removed.status < 300)
  const { statuses } = await conversation()
  assert.equal(statuses[answered].status, "replied")
  assert.equal(statuses[cancelled].status, "cancelled")
})

test("only the admin who owns the drop presses its buttons", async () => {
  await next(agent, { actions: ACTIONS })
  for (const who of [mate, boss, guest]) {
    const { status, text } = await press("refresh", {}, who)
    assert.ok([401, 403, 404].includes(status), `${who?.userId}: ${status}`)
    assert.ok(!text.includes(PROMPT))
  }
  assert.deepEqual(events(), [])
})

test("an undeclared button is refused, also once a new version leaves it out", async () => {
  await next(agent, { actions: ACTIONS })
  assert.equal((await press("other")).status, 404)
  assert.equal((await press("refresh")).status, 200)
  await next(agent)
  assert.deepEqual((await conversation()).pageActions, [])
  assert.equal((await press("refresh")).status, 404)
  assert.equal(events().length, 1)
  const kept = sql.prepare("SELECT page_actions FROM drop_versions WHERE drop_id = 'doc' AND version = 2").get()
  assert.deepEqual(JSON.parse(kept.page_actions), ACTIONS)
})

test("a drop in the Trash takes no press", async () => {
  await next(agent, { actions: ACTIONS })
  sql.exec("UPDATE drops SET trashed_at = 1 WHERE id = 'doc'")
  assert.equal((await press("refresh")).status, 409)
})

test("only the drop's admin owner declares buttons, and only on an HTML drop", async () => {
  for (const who of [
    { ...mate, actorKind: "agent" },
    { ...boss, actorKind: "agent" },
  ]) {
    const refused = await next(who, { actions: ACTIONS })
    assert.equal(refused.isError, true)
    assert.match(refused.content[0].text, /admin/)
  }
  assert.equal((await post(mate, { actions: ACTIONS })).status, 403)
  assert.equal((await post(ada, { actions: ACTIONS, filename: "page.md", content: "# Page" })).status, 400)
  const markdown = { markdown: "# Doc", note: "Doc", lifetime: "review", actions: ACTIONS }
  assert.match((await call(agent, publish, markdown)).content[0].text, /HTML/)
  const app = { files: { "index.html": "<h1>App</h1>" }, note: "App", lifetime: "review", actions: ACTIONS }
  assert.match((await call(agent, publish, app)).content[0].text, /HTML/)
  assert.equal(version(), 1)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drops").get().n, 1)
})

test("the REST publish route stores buttons too, and only their owner reads the prompts", async () => {
  insertDrop("shelf", { kind: "folder", blob_key: null, owner_id: "ada", share: "public" })
  const { status, body } = await post(ada, { actions: ACTIONS, folder: "shelf" })
  assert.equal(status, 200)
  assert.ok(!JSON.stringify(body).includes(PROMPT))
  const read = await ask(ada, agentGet, `/api/drops/${body.id}/agent`, { id: body.id })
  assert.deepEqual(read.body.pageActions, ACTIONS)
  for (const who of [mate, boss, guest]) {
    const { status: shown, text } = await ask(who, dropGet, `/api/drops/${body.id}`, { id: body.id })
    assert.equal(shown, 200)
    assert.ok(!text.includes(PROMPT))
    if (who) assert.ok(!JSON.stringify(await call(who, readDrop, { id: body.id })).includes(PROMPT))
  }
})

test("buttons outside the limits are refused", async () => {
  const [action] = ACTIONS
  for (const actions of [
    Array.from({ length: 13 }, (_, n) => ({ ...action, id: `refresh-${n}` })),
    [action, action],
    [{ ...action, id: "Not a slug" }],
    [{ ...action, label: "x".repeat(61) }],
    [{ ...action, prompt: "x".repeat(2001) }],
    [{ ...action, prompt: " " }],
  ])
    assert.equal((await post(ada, { actions })).status, 400)
})
