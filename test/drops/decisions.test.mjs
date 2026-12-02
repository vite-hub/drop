import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "h3"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { event, sql, state, migrate, reset, insertDrop, who } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: unpick } = await import("../../server/api/drops/[id]/decision.delete.ts")
const { default: folderCommentsGet } = await import("../../server/api/drops/[id]/folder-comments.get.ts")
const { default: listGet } = await import("../../server/api/drops/index.get.ts")
const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { parseFrameMessage } = await import("../../shared/frame-messages.ts")
const { addThread } = await import("../../server/utils/comments.ts")
const { writeBoard } = await import("../../server/utils/boards.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")

migrate()
const mate = { ...who, userId: "mate", name: "Mate", email: "mate@example.com", actorName: "Mate" }
beforeEach(() => {
  reset()
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const server = createMcpHandler({ name: "drop-test", version: "1", origin: false, tools: [publish, readDrop] })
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
  if (body.error) return { isError: true, message: body.error.message }
  return body.result.isError
    ? { isError: true, message: body.result.content.map((b) => b.text).join(" ") }
    : body.result
}

const decision = {
  question: "Which layout?",
  options: [{ title: "Tabs", detail: "One page" }, { title: "Sidebar" }],
}
const second = {
  question: "Which colour?",
  options: [{ title: "Blue" }, { title: "Amber" }, { title: "Green" }],
  multiple: true,
}
const doc = (extra = {}) => ({ markdown: "# Plan\n\nOne", note: "First", lifetime: "review", ...extra })

function put(id, person, body, query = "") {
  state.who = person
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/decision${query}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
  request.context.params = { id }
  request.context.log = { set() {}, error() {}, warn() {} }
  return pick(request)
}
function del(id, person, query = "") {
  state.who = person
  const request = event(`/api/drops/${id}/decision${query}`, "DELETE")
  request.context.params = { id }
  return unpick(request)
}

test("a decision publishes on any kind, each version declares its own, and a bad one is refused", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  assert.deepEqual(JSON.parse(sql.prepare("SELECT decision FROM drops WHERE id = ?").get(made.id).decision), [decision])
  const app = (
    await call(publish, { files: { "index.html": "<h1>x</h1>" }, note: "app", lifetime: "review", decision })
  ).structuredContent
  assert.ok(sql.prepare("SELECT decision FROM drops WHERE id = ?").get(app.id).decision)
  const site = (
    await call(publish, { site: { url: "https://pr1.example.com" }, note: "s", lifetime: "temporary", decision })
  ).structuredContent
  assert.ok(sql.prepare("SELECT decision FROM drops WHERE id = ?").get(site.id).decision)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo" }))
  assert.equal(sql.prepare("SELECT decision FROM drops WHERE id = ?").get(made.id).decision, null)
  for (const bad of [
    { question: "q", options: [{ title: "only" }] },
    { question: "q", options: Array.from({ length: 10 }, (_, i) => ({ title: `o${i}` })) },
    { question: "x".repeat(161), options: [{ title: "a" }, { title: "b" }] },
    { question: "q", options: [{ title: "a" }, { title: "b", detail: "x".repeat(401) }] },
  ])
    assert.equal((await call(publish, doc({ decision: bad }))).isError, true)
})

test("a person picks, changes and clears; the pick follows the drop's versions", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  const first = await put(made.id, who, { options: [1] }, "?v=1")
  assert.deepEqual([first.choices, first.version, first.by], [[{ option: 1, title: "Sidebar" }], 1, "Owner"])
  assert.deepEqual((await put(made.id, who, { options: [0] })).choices, [{ option: 0, title: "Tabs" }])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 1)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions[0].pick && [detail.decisions[0].pick.choices[0].option, detail.decisions[0].pick.by],
    [0, "Owner"],
  )
  assert.equal(detail.decisions[0].question, "Which layout?")
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decision }))
  await assert.rejects(put(made.id, who, { options: [1] }, "?v=1"), { status: 409 })
  assert.equal((await dropDetail(await findDrop(made.id), who, "https://drop.example")).decisions[0].pick.version, 1)
  await assert.rejects(del(made.id, who, "?v=1"), { status: 409 })
  await assert.rejects(del(made.id, who), { status: 400 })
  // Clearing at the new revision leaves the older revision's pick alone, and the version is required.
  assert.deepEqual(await del(made.id, who, "?v=2"), { ok: true })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 1)
  await put(made.id, who, { options: [0] }, "?v=2")
  assert.deepEqual(await del(made.id, who, "?v=2"), { ok: true })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 0)
})

test("a pick keeps the question and option it answered when a later version reorders the options", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  await put(made.id, who, { options: [1] })
  const reordered = { question: "Which nav?", options: [{ title: "Sidebar" }, { title: "Tabs" }, { title: "Rail" }] }
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decision: reordered }))
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const {
    decisions: [read],
  } = (await call(readDrop, { id: made.id })).structuredContent
  assert.deepEqual([read.pick.choices[0].title, read.pick.question], ["Sidebar", "Which layout?"])
})

test("only people who can comment pick; no decision, a missing option or the Trash is a 400", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  await assert.rejects(put(made.id, { ...who, actorKind: "agent" }, { options: [0] }), { status: 403 })
  await assert.rejects(put(made.id, mate, { options: [0] }), { status: 404 })
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  assert.equal((await put(made.id, mate, { options: [1] })).by, "Mate")
  await assert.rejects(put(made.id, who, { options: [2] }), { status: 400 })
  await assert.rejects(put(made.id, who, { options: [-1] }), { status: 400 })
  await assert.rejects(put(made.id, who, { options: ["1"] }), { status: 400 })
  insertDrop("plain")
  await assert.rejects(put("plain", who, { options: [0] }), { status: 400 })
  sql.prepare("UPDATE drops SET trashed_at = ?, trash_reason = 'deleted' WHERE id = ?").run(Date.now(), made.id)
  await assert.rejects(put(made.id, who, { options: [0] }), { status: 400 })
})

test("a single decision takes one answer, its own words included; a multiple one takes several and words too", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  await assert.rejects(put(made.id, who, { options: [0, 1] }), { status: 400 })
  await assert.rejects(put(made.id, who, { options: [0], text: "Both" }), { status: 400 })
  await assert.rejects(put(made.id, who, { options: [], text: "  " }), { status: 400 })
  const own = await put(made.id, who, { options: [], text: " Neither, a rail " })
  assert.deepEqual([own.choices, own.text], [[], "Neither, a rail"])
  const many = (await call(publish, doc({ decision: { ...decision, multiple: true } }))).structuredContent
  const both = await put(many.id, who, { options: [1, 0, 1], text: "and a footer" })
  assert.deepEqual([both.choices.map((choice) => choice.option), both.text], [[0, 1], "and a footer"])
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: many.id })).content[0].text
  assert.match(text, /Which layout\? \(more than one option allowed\)/)
  assert.match(text, /Answered: 1\. Tabs, 2\. Sidebar, in their own words: "and a footer" \(v1/)
})

test("read_drop tells the agent the decision, the pick, and when the pick is older than the version", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  let text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(text, /## Decision\nWhich layout\?\n1\. Tabs - One page\n2\. Sidebar\nNot answered yet\./)
  await put(made.id, who, { options: [1] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const read = await call(readDrop, { id: made.id })
  assert.match(read.content[0].text, /Answered: 2\. Sidebar \(v1, by Owner, /)
  assert.equal(read.structuredContent.decisions[0].pick.choices[0].option, 1)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decision }))
  text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(text, /Answered: 2\. Sidebar \(v1.*older than v2/)
})

test("a drop asks several questions, and each keeps its own answer", async () => {
  const made = (await call(publish, doc({ decision: [decision, second] }))).structuredContent
  assert.deepEqual(JSON.parse(sql.prepare("SELECT decision FROM drops WHERE id = ?").get(made.id).decision), [
    decision,
    second,
  ])
  const answers = [
    await put(made.id, who, { options: [1] }, "?v=1"),
    await put(made.id, who, { question: 1, options: [2, 0], text: "or teal" }, "?v=1"),
  ]
  assert.deepEqual(
    answers.map((answer) => [answer.index, answer.choices.map((choice) => choice.title), answer.text ?? null]),
    [
      [0, ["Sidebar"], null],
      [1, ["Blue", "Green"], "or teal"],
    ],
  )
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 2)
  await assert.rejects(put(made.id, who, { question: 2, options: [0] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 1, options: [3] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 0.5, options: [0] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 0, options: [0, 1] }), { status: 400 })
  await assert.rejects(del(made.id, who, "?v=1&question=x"), { status: 400 })
  assert.deepEqual(await del(made.id, who, "?v=1&question=1"), { ok: true })
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions.map(({ question, pick }) => [question, pick?.choices[0].title ?? null]),
    [
      ["Which layout?", "Sidebar"],
      ["Which colour?", null],
    ],
  )
  await put(made.id, who, { question: 1, options: [0] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const read = await call(readDrop, { id: made.id })
  assert.match(
    read.content[0].text,
    /## Decisions \(2 of 2 answered\)\n### 1\. Which layout\?\n1\. Tabs - One page\n2\. Sidebar\nAnswered: 2\. Sidebar .*\n\n### 2\. Which colour\? \(more than one option allowed\)\n1\. Blue\n2\. Amber\n3\. Green\nAnswered: 1\. Blue /,
  )
  assert.deepEqual(
    read.structuredContent.decisions.map(({ pick }) => pick.index),
    [0, 1],
  )
  assert.equal((await call(publish, doc({ decision: Array.from({ length: 11 }, () => decision) }))).isError, true)
  assert.equal((await call(publish, doc({ decision: [] }))).isError, true)
})

test("a decision saved as one question reads as a list of one", async () => {
  const made = (await call(publish, doc({ decision }))).structuredContent
  sql.prepare("UPDATE drops SET decision = ? WHERE id = ?").run(JSON.stringify(decision), made.id)
  await put(made.id, who, { options: [1] })
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions.map(({ question, pick }) => [question, pick.choices[0].title]),
    [["Which layout?", "Sidebar"]],
  )
})

test("an in-place board edit or link retarget makes the previous answer stale", async () => {
  for (const { source, edit } of [
    {
      source: { board: { items: [] } },
      edit: (row) => writeBoard(row, { who, edit: { add: [{ type: "note", id: "new", text: "Two" }] } }),
    },
    {
      source: { link: { url: "https://first.example/" } },
      edit: (row) => updateDrop(row, who, { url: "https://second.example/" }),
    },
  ]) {
    state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
    const made = (
      await call(publish, { ...source, title: "Plan", note: "First", lifetime: "review", decision: [decision, second] })
    ).structuredContent
    await put(made.id, who, { question: 1, options: [0] }, "?v=1")
    await edit(await findDrop(made.id))
    const row = await findDrop(made.id)
    assert.equal(row.version, 1)
    assert.ok(row.decision[1].revisedAt)
    await assert.rejects(put(made.id, who, { question: 1, options: [1] }, "?v=1"), { status: 409 })
    await assert.rejects(del(made.id, who, "?v=1&question=1"), { status: 409 })
    const read = await call(readDrop, { id: made.id })
    assert.equal(read.structuredContent.decisions[1].pick.beforeEdit, true)
    assert.match(read.content[0].text, /answer was made before the content was edited/)
    const current = `?v=1&revision=${row.decision[1].revisedAt}`
    await put(made.id, who, { question: 1, options: [1] }, current)
    assert.equal((await dropDetail(row, who, "https://drop.example")).decisions[1].pick.beforeEdit, undefined)
    await del(made.id, who, `${current}&question=1`)
    assert.equal((await dropDetail(row, who, "https://drop.example")).decisions[1].pick, null)
  }
})

test("a folder listing shows each item's answers next to the approval text", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const made = (await call(publish, doc({ decision: [decision, second], folder: "folder" }))).structuredContent
  await put(made.id, who, { question: 1, options: [1] })
  await put(made.id, who, { options: [0] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: "folder" })).content[0].text
  assert.match(
    text,
    /; answered 1\. Tabs for "Which layout\?" \(v1, by Owner\); answered 2\. Amber for "Which colour\?"/,
  )
})

test("folder children carry where a linked drop lives, and folder-comments lists them", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  insertDrop("elsewhere", { kind: "folder", blob_key: null, title: "Elsewhere" })
  insertDrop("target", { parent_id: "elsewhere", title: "Target", updated_at: 5 })
  insertDrop("own", { parent_id: "folder", title: "Own", updated_at: 4 })
  insertDrop("link", {
    kind: "link",
    blob_key: null,
    parent_id: "folder",
    title: "Link",
    site_url: "https://drop.example/d/target?v=1",
    updated_at: 3,
  })
  const thread = (id, body, author) =>
    addThread(id, {
      fields: {
        kind: "page",
        selector: "body",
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
      body,
      author,
    })
  await thread(await findDrop("target"), "On the target", { id: "mate", name: "Mate" })
  await call(publish, doc({ previous: "target", markdown: "# New target content" }))
  assert.equal((await findDrop("target")).version, 2)
  await thread(await findDrop("target"), "On v2 only", { id: "mate", name: "Mate" })
  await thread(await findDrop("own"), "On my own", { id: "owner", name: "Owner" })
  state.who = who
  const request = event("/api/drops?folder=folder")
  const children = await listGet(request)
  const link = children.find((child) => child.id === "link")
  assert.deepEqual(link.where, { id: "elsewhere", title: "Elsewhere" })
  assert.equal(children.find((child) => child.id === "own").where, undefined)
  const folderRequest = event("/api/drops/folder/folder-comments")
  folderRequest.context.params = { id: "folder" }
  const { comments } = await folderCommentsGet(folderRequest)
  assert.deepEqual(
    comments
      .map((comment) => [comment.drop.id, comment.drop.linked ?? false, comment.body, comment.author.name])
      .sort(),
    [
      ["own", false, "On my own", "Owner"],
      ["target", true, "On the target", "Mate"],
    ],
  )
  assert.ok(comments.every((comment) => !comment.resolved))
  assert.equal(comments.find((comment) => comment.drop.id === "target").drop.version, 1)
  sql.prepare("UPDATE drops SET quarantined_at = ? WHERE id = 'own'").run(Date.now())
  state.who = who
  folderRequest.context.params = { id: "folder" }
  assert.deepEqual(
    (await folderCommentsGet(folderRequest)).comments.map((comment) => comment.drop.id),
    ["target"],
    "a child the viewer can't open adds no comments",
  )
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'folder'").run()
  state.who = mate
  folderRequest.context.params = { id: "folder" }
  await assert.rejects(folderCommentsGet(folderRequest), { status: 404 })
})

test("a number key from a frame reaches the viewer, up to the ninth option", () => {
  for (const key of ["1", "9"]) assert.equal(parseFrameMessage({ __drop: true, type: "key", key })?.key, key)
  assert.equal(parseFrameMessage({ __drop: true, type: "key", key: "0" }), null)
})
