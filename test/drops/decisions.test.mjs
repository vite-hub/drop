import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "h3"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { event, sql, state, migrate, reset, insertDrop, who } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: unpick } = await import("../../server/api/drops/[id]/decision.delete.ts")
const { default: boardGet } = await import("../../server/api/drops/[id]/board/index.get.ts")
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
  const made = (await call(publish, doc({ decisions: [decision] }))).structuredContent
  assert.deepEqual(JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions), [
    decision,
  ])
  const app = (
    await call(publish, {
      files: { "index.html": "<h1>x</h1>" },
      note: "app",
      lifetime: "review",
      decisions: [decision],
    })
  ).structuredContent
  assert.ok(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(app.id).decisions)
  const site = (
    await call(publish, {
      site: { url: "https://pr1.example.com" },
      note: "s",
      lifetime: "temporary",
      decisions: [decision],
    })
  ).structuredContent
  assert.ok(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(site.id).decisions)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo" }))
  assert.equal(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions, null)
  for (const bad of [
    [],
    Array.from({ length: 6 }, () => decision),
    [{ question: "q", options: [{ title: "only" }] }],
    [{ question: "q", options: Array.from({ length: 10 }, (_, i) => ({ title: `o${i}` })) }],
    [{ question: "x".repeat(161), options: [{ title: "a" }, { title: "b" }] }],
    [{ question: "q", options: [{ title: "a" }, { title: "b", detail: "x".repeat(401) }] }],
  ])
    assert.equal((await call(publish, doc({ decisions: bad }))).isError, true)
})

test("a person picks, changes and clears; the pick follows the drop's versions", async () => {
  const made = (await call(publish, doc({ decisions: [decision] }))).structuredContent
  const first = await put(made.id, who, { question: 0, options: [1] }, "?v=1&question=0")
  assert.deepEqual([first.choices, first.version, first.by], [[{ option: 1, title: "Sidebar" }], 1, "Owner"])
  assert.deepEqual((await put(made.id, who, { question: 0, options: [0] })).choices, [{ option: 0, title: "Tabs" }])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 1)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions[0].pick && [detail.decisions[0].pick.choices[0].option, detail.decisions[0].pick.by],
    [0, "Owner"],
  )
  assert.equal(detail.decisions[0].question, "Which layout?")
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: [decision] }))
  await assert.rejects(put(made.id, who, { question: 0, options: [1] }, "?v=1&question=0"), { status: 409 })
  assert.equal((await dropDetail(await findDrop(made.id), who, "https://drop.example")).decisions[0].pick.version, 1)
  await assert.rejects(del(made.id, who, "?v=1&question=0"), { status: 409 })
  await assert.rejects(del(made.id, who), { status: 400 })
  // Clearing at the new revision leaves the older revision's pick alone, and the version is required.
  assert.deepEqual(await del(made.id, who, "?v=2&question=0"), { ok: true })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 1)
  await put(made.id, who, { question: 0, options: [0] }, "?v=2&question=0")
  assert.deepEqual(await del(made.id, who, "?v=2&question=0"), { ok: true })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 0)
})

test("a pick keeps the question and option it answered when a later version reorders the options", async () => {
  const made = (await call(publish, doc({ decisions: [decision] }))).structuredContent
  await put(made.id, who, { question: 0, options: [1] })
  const reordered = { question: "Which nav?", options: [{ title: "Sidebar" }, { title: "Tabs" }, { title: "Rail" }] }
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: [reordered] }))
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const {
    decisions: [read],
  } = (await call(readDrop, { id: made.id })).structuredContent
  assert.deepEqual([read.pick.choices[0].title, read.pick.question], ["Sidebar", "Which layout?"])
})

test("only people who can comment pick; no decision, a missing option or the Trash is a 400", async () => {
  const made = (await call(publish, doc({ decisions: [decision] }))).structuredContent
  await assert.rejects(put(made.id, { ...who, actorKind: "agent" }, { question: 0, options: [0] }), { status: 403 })
  await assert.rejects(put(made.id, mate, { question: 0, options: [0] }), { status: 404 })
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  assert.equal((await put(made.id, mate, { question: 0, options: [1] })).by, "Mate")
  await assert.rejects(put(made.id, who, { question: 0, options: [2] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 0, options: [-1] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 0, options: ["1"] }), { status: 400 })
  insertDrop("plain")
  await assert.rejects(put("plain", who, { question: 0, options: [0] }), { status: 400 })
  sql.prepare("UPDATE drops SET trashed_at = ?, trash_reason = 'deleted' WHERE id = ?").run(Date.now(), made.id)
  await assert.rejects(put(made.id, who, { question: 0, options: [0] }), { status: 400 })
})

test("a single decision takes one answer, its own words included; a multiple one takes several and words too", async () => {
  const made = (await call(publish, doc({ decisions: [decision] }))).structuredContent
  await assert.rejects(put(made.id, who, { question: 0, options: [0, 1] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 0, options: [0], text: "Both" }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: 0, options: [], text: "  " }), { status: 400 })
  const own = await put(made.id, who, { question: 0, options: [], text: " Neither, a rail " })
  assert.deepEqual([own.choices, own.text], [[], "Neither, a rail"])
  const many = (await call(publish, doc({ decisions: [{ ...decision, multiple: true }] }))).structuredContent
  const both = await put(many.id, who, { question: 0, options: [1, 0, 1], text: "and a footer" })
  assert.deepEqual([both.choices.map((choice) => choice.option), both.text], [[0, 1], "and a footer"])
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: many.id })).content[0].text
  assert.match(text, /Which layout\? \(more than one option allowed\)/)
  assert.match(text, /Answered: 1\. Tabs, 2\. Sidebar, in their own words: "and a footer" \(v1/)
})

test("read_drop tells the agent the decision, the pick, and when the pick is older than the version", async () => {
  const made = (await call(publish, doc({ decisions: [decision] }))).structuredContent
  let text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(text, /## Decision\nWhich layout\?\n1\. Tabs - One page\n2\. Sidebar\nNot answered yet\./)
  await put(made.id, who, { question: 0, options: [1] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const read = await call(readDrop, { id: made.id })
  assert.match(read.content[0].text, /Answered: 2\. Sidebar \(v1, by Owner, /)
  assert.equal(read.structuredContent.decisions[0].pick.choices[0].option, 1)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: [decision] }))
  text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(text, /Answered: 2\. Sidebar \(v1.*older than v2/)
})

test("read_drop preserves answers to removed questions separately from current questions", async () => {
  const removed = { ...decision, question: "What should go in the footer?", multiple: true }
  const made = (await call(publish, doc({ decisions: [decision, removed] }))).structuredContent
  await put(made.id, who, { question: 1, options: [1], text: "and contact details" })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  for (const decisions of [[decision], undefined]) {
    await call(publish, doc({ previous: made.id, decisions }))
    const read = await call(readDrop, { id: made.id })
    assert.equal(read.structuredContent.decisions?.length, decisions?.length)
    if (decisions) assert.equal(read.structuredContent.decisions[0].pick, null)
    const [answer] = read.structuredContent.previousDecisionAnswers
    assert.deepEqual(
      [answer.index, answer.question, answer.version, answer.text],
      [1, removed.question, 1, "and contact details"],
    )
    assert.match(
      read.content[0].text,
      /## Answers to earlier questions\n.*footer.*2\. Sidebar.*and contact details.*v1/,
    )
  }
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
      await call(publish, { ...source, title: "Plan", note: "First", lifetime: "review", decisions: [decision] })
    ).structuredContent
    await put(made.id, who, { question: 0, options: [0] }, "?v=1")
    await edit(await findDrop(made.id))
    const row = await findDrop(made.id)
    assert.equal(row.version, 1)
    assert.ok(row.decisionsRevisedAt)
    await assert.rejects(put(made.id, who, { question: 0, options: [1] }, "?v=1"), { status: 409 })
    await assert.rejects(del(made.id, who, "?v=1&question=0"), { status: 409 })
    const read = await call(readDrop, { id: made.id })
    assert.equal(read.structuredContent.decisions[0].pick.beforeEdit, true)
    assert.match(read.content[0].text, /answer was made before the content was edited/)
    const current = `?v=1&revision=${row.decisionsRevisedAt}`
    await put(made.id, who, { question: 0, options: [1] }, current)
    assert.equal((await dropDetail(row, who, "https://drop.example")).decisions[0].pick.beforeEdit, undefined)
    await del(made.id, who, `${current}&question=0`)
    assert.equal((await dropDetail(row, who, "https://drop.example")).decisions[0].pick, null)
  }
})

test("the live board snapshot carries the token needed to answer the scene it displays", async () => {
  const made = (
    await call(publish, {
      board: { items: [] },
      title: "Board",
      note: "First",
      lifetime: "review",
      decisions: [decision],
    })
  ).structuredContent
  const load = () => {
    const request = event(`/api/drops/${made.id}/board?v=1`)
    request.context.params = { id: made.id }
    return boardGet(request)
  }
  state.who = who
  const before = await load()
  assert.deepEqual(before.snapshot.elements, [])
  assert.equal(before.decisionRevision, 0)
  await put(made.id, who, { question: 0, options: [0] }, `?v=1&revision=${before.decisionRevision}`)
  await writeBoard(await findDrop(made.id), { who, edit: { add: [{ type: "note", id: "new", text: "Two" }] } })
  const after = await load()
  assert.equal(after.snapshot.elements[0].id, "new")
  assert.ok(after.decisionRevision > before.decisionRevision)
  await assert.rejects(put(made.id, who, { question: 0, options: [1] }, `?v=1&revision=${before.decisionRevision}`), {
    status: 409,
  })
  const saved = await put(made.id, who, { question: 0, options: [1] }, `?v=1&revision=${after.decisionRevision}`)
  assert.deepEqual(saved.choices, [{ option: 1, title: "Sidebar" }])
})

test("a drop asks several questions, each answered and cleared on its own", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const second = { question: "Which color?", options: [{ title: "Red" }, { title: "Blue" }], multiple: true }
  const made = (await call(publish, doc({ decisions: [decision, second], folder: "folder" }))).structuredContent
  await assert.rejects(put(made.id, who, { question: 2, options: [0] }), { status: 400 })
  await assert.rejects(put(made.id, who, { options: [0] }), { status: 400 })
  assert.deepEqual((await put(made.id, who, { question: 1, options: [0, 1] })).index, 1)
  await put(made.id, who, { question: 0, options: [], text: "A rail" })
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions.map(({ question, pick }) => [question, pick.index, pick.choices.length, pick.text ?? null]),
    [
      ["Which layout?", 0, 0, "A rail"],
      ["Which color?", 1, 2, null],
    ],
  )
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  let text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(
    text,
    /## Decisions\n### 1\. Which layout\?\n1\. Tabs - One page\n2\. Sidebar\nAnswered: in their own words: "A rail"/,
  )
  assert.match(
    text,
    /### 2\. Which color\? \(more than one option allowed\)\n1\. Red\n2\. Blue\nAnswered: 1\. Red, 2\. Blue/,
  )
  text = (await call(readDrop, { id: "folder" })).content[0].text
  assert.match(
    text,
    /; answered in their own words: "A rail" for "Which layout\?" \(v1, by Owner\); answered 1\. Red, 2\. Blue for "Which color\?"/,
  )
  assert.deepEqual(await del(made.id, who, "?v=1&question=1"), { ok: true })
  assert.deepEqual(
    sql
      .prepare("SELECT question_index AS i FROM drop_picks WHERE drop_id = ?")
      .all(made.id)
      .map((row) => row.i),
    [0],
  )
})

test("a folder listing shows each item's pick next to the approval text", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const made = (await call(publish, doc({ decisions: [decision], folder: "folder" }))).structuredContent
  await put(made.id, who, { question: 0, options: [0] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: "folder" })).content[0].text
  assert.match(text, /; answered 1\. Tabs for "Which layout\?" \(v1, by Owner\)/)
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
