import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "h3"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { event, sql, state, migrate, reset, who } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: listDrops } = await import("../../server/mcp/tools/list_drops.ts")
const { default: createFolder } = await import("../../server/mcp/tools/create_folder.ts")
const { default: labelsGet } = await import("../../server/api/labels/index.get.ts")
const { default: labelPatch } = await import("../../server/api/labels/[key].patch.ts")
const { createDocDrop, dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { createSiteDrop } = await import("../../server/utils/review.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, readDrop, listDrops, createFolder],
})
async function requestMcp(method, params) {
  const request = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  )
  request.context.log = { set() {}, error() {}, warn() {} }
  const text = await (await toResponse(await server(request), request)).text()
  return JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
}
async function call(tool, input) {
  const body = await requestMcp("tools/call", { name: tool.name, arguments: input })
  if (body.error) return { isError: true, message: body.error.message }
  const result = body.result
  return result.isError ? { isError: true, message: result.content.map((block) => block.text).join(" ") } : result
}
const doc = (extra = {}) => ({ markdown: "# Plan\n\nOne", note: "First", lifetime: "review", ...extra })
const from = (project, extra = {}) => doc({ agent: { model: "m", session: { project } }, ...extra })
const idOf = async (tool, input) => (await call(tool, input)).structuredContent

test("a drop from no project takes MISC, created lazily, and numbers count up", async () => {
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_labels").get().n, 0)
  const first = await idOf(publish, doc())
  const second = await idOf(publish, doc())
  assert.equal(first.label.id, "MISC-1")
  assert.equal(second.label.id, "MISC-2")
  assert.equal(first.label.definitionId, second.label.definitionId)
  assert.equal(sql.prepare("SELECT locked FROM drop_labels WHERE key = 'MISC'").get().locked, 1)
  assert.match((await call(publish, doc())).content[0].text, /MISC-3 /)
})

test("a drop made in the browser, with no project, takes MISC too", async () => {
  state.who = who
  const made = await createDocDrop(who, { filename: "note.md", bytes: new TextEncoder().encode("# Note") }, event("/"))
  assert.equal(sql.prepare("SELECT label_key, label_number FROM drops WHERE id = ?").get(made.id).label_key, "MISC")
})

test("ordinary browser site reviews get an ID; browser notes do not", async () => {
  state.who = who
  const site = await createSiteDrop(who, { url: "https://preview.example.com", lifetime: "temporary" }, event("/"))
  const notes = await createSiteDrop(
    who,
    { url: "https://notes.example.com", lifetime: "temporary", role: "notes" },
    event("/"),
  )
  assert.equal((await dropDetail(await findDrop(site.id), who, "https://drop.example")).label.id, "MISC-1")
  assert.ok(!(await dropDetail(await findDrop(notes.id), who, "https://drop.example")).label)
})

test("the same display ID from another owner gets a different filter identity", async () => {
  const first = await idOf(publish, doc())
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  state.who = { ...state.who, userId: "mate", email: "mate@example.com" }
  const second = await idOf(publish, doc())
  assert.equal(first.label.id, second.label.id)
  assert.notEqual(first.label.definitionId, second.label.definitionId)
})

test("a project gets a label once: key from label.key or the project, then it never changes", async () => {
  const first = await idOf(publish, from("vitehub-drop", { label: { key: "vhub", color: "#112233", name: "ViteHub" } }))
  assert.equal(first.label.id, "VHUB-1")
  assert.equal(first.label.color, "#112233")
  const again = await idOf(publish, from("vitehub-drop", { label: { key: "othr", color: "#445566" } }))
  assert.equal(again.label.id, "VHUB-2")
  assert.equal(again.label.key, "VHUB")
  assert.equal(again.label.color, "#445566")
  assert.equal(again.label.name, "ViteHub")
  const derived = await idOf(publish, from("Linear Sync"))
  assert.equal(derived.label.key, "LINE")
  const clash = await idOf(publish, from("Linear Other"))
  assert.notEqual(clash.label.key, "LINE")
  assert.match(clash.label.key, /^[A-Z]{4}$/)
  const renamedLookalike = await idOf(publish, from("ViteHub"))
  assert.notEqual(renamedLookalike.label.key, "VHUB", "a project only matches its own reference, never a label's name")
})

test("numbers are never reused, a new version keeps its ID, and concurrent publishes get distinct numbers", async () => {
  const [a, b, c] = await Promise.all([1, 2, 3].map(() => idOf(publish, from("drop-app", { label: { key: "DROP" } }))))
  assert.deepEqual([a, b, c].map((item) => item.label.id).sort(), ["DROP-1", "DROP-2", "DROP-3"])
  const next = await idOf(
    publish,
    from("drop-app", { previous: a.id, markdown: "# Plan\n\nTwo", label: { key: "OTHR", color: "#112233" } }),
  )
  assert.equal(next.version, 2)
  assert.equal(next.label.id, a.label.id)
  assert.equal(next.label.definitionId, a.label.definitionId)
  assert.equal(next.label.color, "#112233")
  sql.prepare("DELETE FROM drops WHERE id = ?").run(c.id)
  const later = await idOf(publish, from("drop-app"))
  assert.equal(later.label.id, "DROP-4", "a deleted drop's number stays spent")
  assert.equal(sql.prepare("SELECT next FROM drop_labels WHERE key = 'DROP'").get().next, 5)
  assert.throws(() => sql.prepare("UPDATE drops SET label_number = 1 WHERE id = ?").run(later.id))
})

test("folders and links to outside get no label; a link to a drop shows its target's", async () => {
  const target = await idOf(publish, from("vitehub-drop", { label: { key: "VHUB" } }))
  const folder = await idOf(createFolder, { title: "Reviews", lifetime: "review" })
  assert.equal(folder.label, undefined)
  const inside = await idOf(publish, {
    link: { url: `https://drop.example/d/${target.id}` },
    folder: folder.id,
    note: "link",
  })
  const outside = await idOf(publish, {
    link: { url: "https://github.com/acme/app/pull/1" },
    folder: folder.id,
    note: "pr",
  })
  assert.equal(outside.label, undefined)
  assert.equal(sql.prepare("SELECT next FROM drop_labels WHERE key = 'VHUB'").get().next, 2)
  assert.equal(sql.prepare("SELECT label_key FROM drops WHERE id = ?").get(inside.id).label_key, null)
  const listed = (await call(listDrops, { folder: folder.id })).structuredContent.drops
  assert.equal(listed.find((item) => item.id === inside.id).label.id, "VHUB-1")
  assert.equal(listed.find((item) => item.id === outside.id).label, undefined)
})

test("read_drop and list_drops show the ID before the title", async () => {
  const made = await idOf(publish, from("vitehub-drop", { label: { key: "VHUB" } }))
  const read = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(read, /^VHUB-1 Plan \(markdown v1/)
  assert.match((await call(listDrops, {})).content[0].text, /- VHUB-1 Plan \(markdown v1/)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.equal(detail.label.id, "VHUB-1")
  assert.equal(detail.label.name, "vitehub-drop")
})

test("labels list and edit through the API, never the key", async () => {
  await idOf(publish, from("vitehub-drop", { label: { key: "VHUB" } }))
  state.who = who
  const list = await labelsGet(event("/api/labels"))
  assert.deepEqual(list.map((label) => label.key).sort(), ["VHUB"])
  const patch = (key, body) => {
    const request = new H3Event(
      new Request(`https://drop.example/api/labels/${key}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    )
    request.context.params = { key }
    request.context.log = { set() {}, error() {}, warn() {} }
    return labelPatch(request)
  }
  const edited = await patch("VHUB", {
    name: "Hub",
    color: "#abcdef",
    icon: "https://example.com/i.png",
    description: "d",
  })
  assert.deepEqual(
    [edited.name, edited.color, edited.icon, edited.description],
    ["Hub", "#abcdef", "https://example.com/i.png", "d"],
  )
  await assert.rejects(patch("VHUB", { key: "NEWK" }))
  await assert.rejects(patch("VHUB", { color: "red" }))
  await assert.rejects(patch("NOPE", { name: "x" }), { status: 404 })
  state.who = { ...who, actorKind: "agent" }
  await assert.rejects(patch("VHUB", { name: "x" }), { status: 403 })
})
