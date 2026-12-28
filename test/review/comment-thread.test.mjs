import assert from "node:assert/strict"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { H3Event, toResponse } from "vite-hub/server"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: threadGet } = await import("../../server/api/drops/[id]/comments/[threadId].get.ts")
const { default: pinsGet } = await import("../../server/api/drops/[id]/pdf-pins.get.ts")
const { default: listGet } = await import("../../server/api/drops/[id]/comments.get.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { addThread, replyTo } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { authRequest } = await import("../../server/utils/logs.ts")

migrate()

const person = (id, teams) => ({ ...who, userId: id, name: id, email: `${id}@example.com`, ...(teams && { teams }) })
const owner = person("owner", { crew: "owner" })
const ada = person("ada", { crew: "member" })
const cy = person("cy", { other: "member" })
const outsider = person("outsider")

beforeEach(() => {
  reset()
  for (const id of ["ada", "cy", "outsider"])
    sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run(id, id, `${id}@example.com`)
  sql.exec(`
    INSERT INTO organization (id, name, slug, created_at) VALUES ('crew', 'Crew', 'crew', 1), ('other', 'Other', 'other', 1);
    INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES
      ('m1', 'crew', 'owner', 'owner', 1), ('m2', 'crew', 'ada', 'member', 1), ('m3', 'other', 'cy', 'member', 1)`)
  state.teams = true
  state.who = null
  state.identities = { owner, ada, cy, outsider }
  insertDrop("team", { kind: "folder", team_folder: 1, team_id: "crew", blob_key: null })
  insertDrop("plan", { parent_id: "team", share: "public_comment" })
  insertDrop("notes")
  insertDrop("private", { visibility: "private" })
})

const fields = { kind: "page", selector: "", ox: 0, oy: 0, ow: 0, oh: 0, quote: null, label: null, page: null }
const comment = async (drop, author = "ada") =>
  addThread(await findDrop(drop), {
    fields: { ...fields, elementX: null, elementY: null },
    body: "Shorter title",
    author: { id: author, name: author },
  })

function get(handler, path, params, inspect = () => {}) {
  const event = new H3Event(new Request(`https://drop.example${path}`))
  event.context.log = { set() {}, error() {} }
  event.context.params = params
  return authRequest.run(event, async () => {
    const result = await handler(event)
    inspect(event.res.headers)
    return result
  })
}
const one = (drop, threadId) => get(threadGet, `/api/drops/${drop}/comments/${threadId}`, { id: drop, threadId })
const all = (drop) => get(listGet, `/api/drops/${drop}/comments`, { id: drop })
const emails = (thread) => [thread.authorEmail, ...thread.replies.map((reply) => reply.authorEmail)]

test("PDF pins expose only the visible page markers in comment order to readers of that file", async () => {
  insertDrop("deck", { kind: "file", filename: "deck.pdf", visibility: "private" })
  const pins = (id) => get(pinsGet, `/api/drops/${id}/pdf-pins`, { id })
  const drop = await findDrop("deck")
  const pin = (pdfPage, area = {}) =>
    addThread(drop, {
      fields: { ...fields, kind: "image", ox: 100, oy: 200, pdfPage, elementX: null, elementY: null, ...area },
      body: "Shorten this caption",
      author: { id: "ada", name: "Ada" },
    })
  const first = await pin(2)
  await pin(2, { ow: 300, oh: 50 })
  const resolved = await pin(1)
  await comment("deck")
  const later = await pin(3)
  await replyTo(first, { id: "owner", name: "owner" }, "Done")
  sql.prepare("UPDATE vitehub_comment_threads SET status = 'resolved' WHERE id = ?").run(resolved.id)
  sql.prepare("UPDATE vitehub_comment_threads SET revision = 2 WHERE id = ?").run(later.id)
  state.who = outsider
  await assert.rejects(pins("deck"), { status: 404 })
  state.who = owner
  await assert.rejects(pins("notes"), { status: 404 })
  assert.deepEqual(await pins("deck"), {
    1: [{ n: 3, x: 100, y: 200, resolved: true }],
    2: [
      { n: 1, x: 100, y: 200 },
      { n: 2, x: 100, y: 200, w: 300, h: 50 },
    ],
  })
})

test("one thread reads as it does in the list, resolved or not", async () => {
  const first = await comment("notes")
  await comment("notes")
  state.who = owner
  assert.deepEqual(
    await one("notes", first.id),
    (await all("notes")).find((thread) => thread.id === first.id),
  )
  sql.prepare("UPDATE vitehub_comment_threads SET status = 'resolved' WHERE id = ?").run(first.id)
  assert.equal((await one("notes", first.id)).id, first.id)
})

async function seedReview(count) {
  insertDrop("long-review", { version: 2 })
  insertVersion("long-review", 1)
  const latest = await comment("long-review")
  sql
    .prepare(`
    WITH RECURSIVE numbers(n) AS (SELECT 2 UNION ALL SELECT n + 1 FROM numbers WHERE n < ?)
    INSERT INTO vitehub_comment_threads
      (id, scope, n, subject_kind, subject_id, anchor, metadata, revision, status, author_id, created_at, updated_at)
    SELECT 'thread-' || numbers.n, scope, numbers.n, subject_kind, subject_id, anchor, metadata, 1,
      CASE WHEN numbers.n = 2 THEN 'resolved' ELSE 'open' END, author_id, created_at, updated_at + numbers.n
    FROM vitehub_comment_threads JOIN numbers WHERE id = ?
  `)
    .run(count, latest.id)
  state.who = owner
}

test("the review keeps the newest threads and signals truncation above the read limit", async () => {
  await seedReview(10001)
  const threads = await get(listGet, "/api/drops/long-review/comments", { id: "long-review" }, (headers) =>
    assert.equal(headers.get("X-Comments-Truncated"), "true"),
  )
  assert.equal(threads.length, 10000)
  assert.equal(threads.at(-1).n, 10001)
})

test("the review loads every thread across pages and keeps the selected revision", async () => {
  await seedReview(1001)
  const threads = await all("long-review")
  assert.equal(threads.length, 1001)
  assert.equal(new Set(threads.map((thread) => thread.id)).size, 1001)
  assert.equal(threads.find((thread) => thread.n === 2).resolved, true)
  const earlier = await get(listGet, "/api/drops/long-review/comments?v=1", { id: "long-review" })
  assert.deepEqual(
    earlier.map((thread) => thread.n),
    Array.from({ length: 1000 }, (_, i) => i + 2),
  )
})

test("a thread is a 404 on any other drop, on a drop the caller cannot open, and when it does not exist", async () => {
  const elsewhere = await comment("notes")
  const hidden = await comment("private")
  state.who = owner
  await assert.rejects(one("plan", elsewhere.id), { status: 404 })
  await assert.rejects(one("notes", "missing"), { status: 404 })
  state.who = outsider
  await assert.rejects(one("private", hidden.id), { status: 404 })
})

test("a thread on a later version is a 404 at an earlier one", async () => {
  const thread = await comment("notes")
  sql.prepare("UPDATE vitehub_comment_threads SET revision = 2 WHERE id = ?").run(thread.id)
  state.who = owner
  await assert.rejects(one("notes", thread.id), { status: 404 })
})

test("an image in a site review reads only its own threads", async () => {
  insertDrop("site", { kind: "site", site_url: "https://preview.example.com", blob_key: null })
  insertDrop("shot", { kind: "image", parent_id: "site" })
  insertDrop("other-shot", { kind: "image", parent_id: "site" })
  const thread = await comment("shot")
  state.who = owner
  assert.equal((await one("shot", thread.id)).id, thread.id)
  assert.equal((await one("site", thread.id)).id, thread.id)
  await assert.rejects(one("other-shot", thread.id), { status: 404 })
})

test("a thread on a site review says which site it is on and links its screenshot", async () => {
  insertDrop("site", { kind: "site", site_url: "https://preview.example.com", blob_key: null })
  insertDrop("shot", { kind: "image", parent_id: "site", blob_key: "shots/one.png" })
  const thread = await comment("shot")
  state.who = owner
  const read = await one("site", thread.id)
  assert.equal(read.siteUrl, "https://preview.example.com")
  assert.equal(read.screenshotUrl, "https://drop.example/f/shots/one.png")
  assert.equal((await one("notes", (await comment("notes")).id)).screenshotUrl, undefined)
})

test("reading one thread needs a signed-in caller", async () => {
  const thread = await comment("plan")
  await assert.rejects(one("plan", thread.id), { status: 401 })
})

test("team members and their agents see teammates' emails, on threads and replies", async () => {
  const thread = await comment("plan")
  await replyTo(thread, { id: "owner", name: "owner" }, "Done")
  for (const caller of [ada, owner, { ...ada, actorKind: "agent" }]) {
    state.who = state.identities[caller.userId] = caller
    assert.deepEqual(emails(await one("plan", thread.id)), ["ada@example.com", "owner@example.com"])
    assert.deepEqual(emails((await all("plan"))[0]), ["ada@example.com", "owner@example.com"])
  }
})

test("readers outside the drop's team see no emails", async () => {
  const thread = await comment("plan")
  await replyTo(thread, { id: "owner", name: "owner" }, "Done")
  for (const caller of [outsider, cy, person("ada"), { ...outsider, actorKind: "agent" }]) {
    state.who = state.identities[caller.userId] = caller
    assert.ok(!JSON.stringify(await one("plan", thread.id)).includes("@example.com"))
    assert.ok(!JSON.stringify(await all("plan")).includes("@example.com"))
  }
  state.who = null
  assert.ok(!JSON.stringify(await all("plan")).includes("@example.com"), "a guest with the public link")
})

test("an author outside the drop's team keeps their email private", async () => {
  const thread = await comment("plan", "cy")
  await replyTo(thread, { id: "outsider", name: "outsider" }, "Agreed")
  state.who = owner
  assert.deepEqual(emails(await one("plan", thread.id)), [undefined, undefined])
})

test("a personal drop's owner sees the emails of their own teammates only", async () => {
  const thread = await comment("notes")
  await replyTo(thread, { id: "cy", name: "cy" }, "Agreed")
  state.who = owner
  assert.deepEqual(emails(await one("notes", thread.id)), ["ada@example.com", undefined])
  state.who = ada
  assert.deepEqual(emails(await one("notes", thread.id)), [undefined, undefined], "a teammate who is not the owner")
  state.who = person("owner")
  assert.deepEqual(emails(await one("notes", thread.id)), [undefined, undefined], "an owner with no team")
})

test("read_drop reads one thread by id and never includes emails", async () => {
  const wanted = await comment("plan")
  await comment("plan")
  state.who = state.identities.owner = owner
  const server = createMcpHandler({ name: "drop-test", version: "1", origin: false, tools: [readDrop] })
  const read = async (thread) => {
    const event = new H3Event(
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
          params: { name: "read_drop", arguments: { id: "plan", thread } },
        }),
      }),
    )
    event.context.log = { set() {}, error() {}, warn() {} }
    const text = await (await toResponse(await server(event), event)).text()
    return JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1]).result
  }
  const result = await read(wanted.id)
  assert.deepEqual(
    result.structuredContent.comments.map((item) => item.n),
    [wanted.n],
  )
  assert.match(result.content[0].text, /## Comment thread/)
  assert.ok(!JSON.stringify(result).includes("ada@example.com"))
  assert.deepEqual((await read("missing")).structuredContent.comments, [])
})
