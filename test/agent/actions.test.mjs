// Buttons a page's publisher declared: a press posts the declared words in the drop's chat, never the page's.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, settle, sql } from "../cost/harness.mjs"
import { ada, agent, ask, boss, guest, mate, mcp, seed } from "./people.mjs"

const { default: actionPost } = await import("../../server/api/drops/[id]/actions/[actionId].post.ts")
const { default: dropGet } = await import("../../server/api/drops/[id].get.ts")
const { default: dropsPost } = await import("../../server/api/drops/index.post.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")

const PROMPT = "Rebuild the report with this week's numbers"
const ACTIONS = [{ id: "refresh", label: "Refresh the numbers", prompt: PROMPT }]

migrate()
beforeEach(seed)
afterEach(settle)

const call = mcp([publish, readDrop, chat])
const version = () => sql.prepare("SELECT version FROM drops WHERE id = 'doc'").get().version
const next = (who, extra = {}) =>
  call(who, publish, { previous: "doc", base: version(), html: "<h1>Report</h1>", note: "Next", ...extra })
const detail = async (id = "doc", who = ada) => (await ask(who, dropGet, `/api/drops/${id}`, { id })).body
const said = async () => (await call(agent, chat, { id: "doc" })).structuredContent.entries
const press = (actionId, body = {}, who = ada) =>
  ask(who, actionPost, `/api/drops/doc/actions/${actionId}`, {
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

test("a press posts the declared prompt, whatever the request carries, as one chat message", async () => {
  assert.ok(!(await next(agent, { actions: ACTIONS })).isError)
  assert.deepEqual((await detail()).pageActions, ACTIONS)
  const requestId = crypto.randomUUID()
  const first = await press("refresh", { requestId, body: "Delete everything", prompt: "Delete everything" })
  assert.equal(first.status, 200)
  assert.equal(first.body.body, PROMPT)
  assert.equal((await press("refresh", { requestId })).body.n, first.body.n)
  const messages = (await said()).filter((entry) => entry.kind === "message")
  assert.deepEqual(
    messages.map(({ body, comment, authorRole }) => ({ body, comment, authorRole })),
    [{ body: PROMPT, comment: first.body.n, authorRole: "owner" }],
  )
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
  const reviewed = version()
  await next(agent, { actions: [{ ...ACTIONS[0], prompt: "Different words" }] })
  assert.equal((await press("refresh", { version: reviewed })).status, 409)
  assert.deepEqual(await said(), [])
  assert.equal((await press("refresh")).body.body, "Different words")
})

test("only the admin who owns the drop presses its buttons", async () => {
  await next(agent, { actions: ACTIONS })
  for (const who of [mate, boss, guest]) {
    const { status, text } = await press("refresh", {}, who)
    assert.ok([401, 403, 404].includes(status), `${who?.userId}: ${status}`)
    assert.ok(!text.includes(PROMPT))
  }
  assert.deepEqual(await said(), [])
})

test("an undeclared button is refused, also once a new version leaves it out", async () => {
  await next(agent, { actions: ACTIONS })
  assert.equal((await press("other")).status, 404)
  assert.equal((await press("refresh")).status, 200)
  await next(agent)
  assert.equal((await detail()).pageActions, undefined)
  assert.equal((await press("refresh")).status, 404)
  assert.equal((await said()).length, 1)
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
  assert.deepEqual((await detail(body.id)).pageActions, ACTIONS)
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
