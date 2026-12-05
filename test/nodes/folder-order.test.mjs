import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { sql, state, migrate, reset, who } from "../cost/harness.mjs"
const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: updateTool } = await import("../../server/mcp/tools/update_drop.ts")
const { default: createFolder } = await import("../../server/mcp/tools/create_folder.ts")
const { default: listHandler } = await import("../../server/api/drops/index.get.ts")
const { default: uploadPut } = await import("../../server/api/uploads/[ticket].put.ts")
const { folderOrder, placeInFolder, arrangeFolder } = await import("../../shared/folder-order.ts")

migrate()
const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
let clock = 0
beforeEach(() => {
  reset()
  state.who = agent
  clock = 1_800_000_000_000
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(clock)
})
afterEach(() => vi.useRealTimers())
const tick = () => vi.setSystemTime((clock += 60_000))

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, updateTool, createFolder],
})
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
  const result = body.result
  return result.isError
    ? { isError: true, message: result.content.map((block) => block.text).join(" ") }
    : { ...result.structuredContent, text: result.content[0].text }
}
const ok = (result) => {
  assert.ok(!result.isError, result.message)
  return result
}

async function folderWith(...titles) {
  const folder = ok(await call(createFolder, { title: "Review", lifetime: "review" }))
  const ids = []
  for (const title of titles) {
    tick()
    ids.push(ok(await call(publish, { markdown: `# ${title}`, note: "Draft", folder: folder.id })).id)
  }
  return { folder: folder.id, ids }
}
const shown = async (folder) => {
  const request = new H3Event(new Request(`https://drop.example/api/drops?folder=${folder}`))
  request.context.log = { set() {}, error() {} }
  return (await listHandler(request)).map((drop) => drop.id)
}
/** The order the J/K review of `id` walks, which is the folder page's order for the same items. */
async function reviewed(id) {
  const detail = await dropDetail(await findDrop(id), agent, "https://drop.example")
  return detail.folderReview.items.map((item) => item.id)
}

test("a new drop lands on top of its folder", async () => {
  const { folder, ids } = await folderWith("A", "B", "C")
  assert.deepEqual(await shown(folder), [ids[2], ids[1], ids[0]])
})

test("a new version keeps its place, and a comment or an edit of the title does not move it", async () => {
  const { folder, ids } = await folderWith("A", "B", "C")
  tick()
  const next = ok(await call(publish, { markdown: "# A again", note: "Second", previous: ids[0], base: 1 }))
  assert.equal(next.id, ids[0])
  assert.equal(next.version, 2)
  assert.deepEqual(await shown(folder), [ids[2], ids[1], ids[0]])
  tick()
  ok(await call(updateTool, { id: ids[1], title: "B, renamed" }))
  assert.deepEqual(await shown(folder), [ids[2], ids[1], ids[0]])
})

test("a new drop goes where position says when it is published", async () => {
  const { folder, ids } = await folderWith("A", "B", "C")
  tick()
  const bottom = ok(await call(publish, { markdown: "# D", note: "Draft", folder, position: "bottom" })).id
  tick()
  const under = ok(await call(publish, { markdown: "# E", note: "Draft", folder, position: { after: ids[2] } })).id
  assert.deepEqual(await shown(folder), [ids[2], under, ids[1], ids[0], bottom])
})

test("placement is checked against the destination before a publish or move changes anything", async () => {
  const source = await folderWith("Source")
  const destination = await folderWith("Anchor", "Other")
  const [id] = source.ids
  const [anchor, other] = destination.ids
  const folder = destination.folder
  const moved = ok(
    await call(publish, {
      previous: id,
      folder,
      position: { after: anchor },
      markdown: "# Version 2",
      note: "Draft",
    }),
  )
  assert.equal(moved.version, 2)
  assert.deepEqual(await shown(folder), [other, anchor, id])
  ok(await call(updateTool, { id: anchor, folder: source.folder }))
  const invalid = { folder, position: { before: anchor }, markdown: "# Rejected", note: "Draft" }
  assert.equal((await call(publish, invalid)).isError, true)
  assert.equal((await call(publish, { ...invalid, previous: id })).isError, true)
  assert.equal((await findDrop(id)).version, 2)
  assert.equal((await call(updateTool, { id: anchor, folder, position: { before: source.folder } })).isError, true)
  assert.deepEqual(await shown(source.folder), [anchor])
  assert.deepEqual(await shown(folder), [other, id])
})

test("an insertion or move goes ahead of promoted drops even at the same clock time", async () => {
  const { folder, ids } = await folderWith("A", "B", "C")
  ok(await call(updateTool, { id: folder, order: ids.slice(0, 2) }))
  const first = ok(await call(publish, { folder, markdown: "# First", note: "Draft" })).id
  const second = ok(await call(publish, { folder, markdown: "# Second", note: "Draft" })).id
  const moved = ok(await call(publish, { lifetime: "review", markdown: "# Move", note: "Draft" })).id
  ok(await call(updateTool, { id: moved, folder }))
  assert.deepEqual(await shown(folder), [moved, second, first, ...ids])
})

test("a signed upload rejects an anchor moved after signing without creating a drop", async () => {
  const {
    folder,
    ids: [anchor],
  } = await folderWith("Anchor")
  const ticket = ok(
    await call(publish, { folder, position: { after: anchor }, file: { name: "upload.md" }, note: "Draft" }),
  )
  const put = () => {
    const body = "# Uploaded\n"
    const event = new H3Event(
      new Request(ticket.uploadUrl, {
        method: "PUT",
        body,
        headers: { "content-length": String(body.length) },
      }),
    )
    event.context.log = { set() {}, error() {}, warn() {} }
    event.context.params = { ticket: new URL(ticket.uploadUrl).pathname.split("/").pop() }
    return uploadPut(event)
  }
  ok(await call(updateTool, { id: anchor, folder: "" }))
  await assert.rejects(put(), /that's in Review/)
  assert.deepEqual(await shown(folder), [])
  ok(await call(updateTool, { id: anchor, folder }))
  const uploaded = await put()
  assert.deepEqual(await shown(folder), [anchor, uploaded.id])
})

test("update_drop puts a drop on top, at the bottom, before or after another", async () => {
  const { folder, ids } = await folderWith("A", "B", "C", "D")
  const [a, b, c, d] = ids
  assert.deepEqual(await shown(folder), [d, c, b, a])
  ok(await call(updateTool, { id: a, position: "top" }))
  assert.deepEqual(await shown(folder), [a, d, c, b])
  ok(await call(updateTool, { id: a, position: "bottom" }))
  assert.deepEqual(await shown(folder), [d, c, b, a])
  ok(await call(updateTool, { id: d, position: { after: b } }))
  assert.deepEqual(await shown(folder), [c, b, d, a])
  ok(await call(updateTool, { id: a, position: { before: c } }))
  assert.deepEqual(await shown(folder), [a, c, b, d])
})

test("a position that names a drop outside the folder, or a drop with no folder, is refused", async () => {
  const { ids } = await folderWith("A", "B")
  const other = await folderWith("X")
  assert.match((await call(updateTool, { id: ids[0], position: { before: other.ids[0] } })).message, /that's in Review/)
  const loose = ok(await call(publish, { markdown: "# Loose", note: "Draft", lifetime: "review" })).id
  assert.equal((await call(updateTool, { id: loose, position: "top" })).isError, true)
  assert.equal((await call(publish, { markdown: "# Loose", note: "Draft", position: "top" })).isError, true)
})

test("order sets the order of the whole folder, and ids it leaves out stay below", async () => {
  const { folder, ids } = await folderWith("A", "B", "C", "D")
  const [a, b, c, d] = ids
  tick()
  ok(await call(updateTool, { id: folder, order: [b, a, c, d] }))
  assert.deepEqual(await shown(folder), [b, a, c, d])
  ok(await call(updateTool, { id: folder, order: [d, c] }))
  assert.deepEqual(await shown(folder), [d, c, b, a])
  assert.equal((await call(updateTool, { id: folder, order: [d, d] })).isError, true)
  assert.equal((await call(updateTool, { id: folder, order: ["nope"] })).isError, true)
  assert.deepEqual(await shown(folder), [d, c, b, a])
})

test("the folder page and J/K walk a folder in the same order, whatever moved", async () => {
  const { folder, ids } = await folderWith("A", "B", "C", "D")
  ok(await call(updateTool, { id: ids[0], position: "top" }))
  ok(await call(updateTool, { id: ids[3], position: { after: ids[1] } }))
  const page = await shown(folder)
  assert.deepEqual(page, [ids[0], ids[2], ids[1], ids[3]])
  for (const id of ids) assert.deepEqual(await reviewed(id), page)
})

test("a folder whose gaps are used up renumbers when a drop goes between two drops", async () => {
  const { folder, ids } = await folderWith("A", "B", "C")
  const [a, b, c] = ids
  sql.exec(`UPDATE drops SET placed_at = 100 WHERE id = '${c}'`)
  sql.exec(`UPDATE drops SET placed_at = 99 WHERE id = '${b}'`)
  sql.exec(`UPDATE drops SET placed_at = 5 WHERE id = '${a}'`)
  assert.deepEqual(await shown(folder), [c, b, a])
  ok(await call(updateTool, { id: a, position: { after: c } }))
  assert.deepEqual(await shown(folder), [c, a, b])
})

test("placeInFolder puts one drop between its neighbours, or renumbers the folder when none fits", () => {
  const rows = [
    { id: "a", placedAt: 3000 },
    { id: "b", placedAt: 2000 },
    { id: "c", placedAt: 1000 },
  ]
  assert.deepEqual(placeInFolder(rows, "c", { before: "b" }, 9000), new Map([["c", 2500]]))
  assert.deepEqual(placeInFolder(rows, "a", "bottom", 9000), new Map([["a", 0]]))
  assert.deepEqual(placeInFolder(rows, "c", "top", 9000), new Map([["c", 9000]]))
  assert.equal(placeInFolder(rows, "a", { before: "zzz" }, 9000), undefined)
  const tight = [
    { id: "a", placedAt: 11 },
    { id: "b", placedAt: 10 },
    { id: "c", placedAt: 1 },
  ]
  const spread = placeInFolder(tight, "c", { before: "b" }, 9000)
  assert.deepEqual(
    folderOrder(tight.map((row) => ({ ...row, placedAt: spread.get(row.id) ?? row.placedAt }))).map((row) => row.id),
    ["a", "c", "b"],
  )
})

test("arrangeFolder puts the named ids first, in order, above the rest", () => {
  const rows = [
    { id: "a", placedAt: 3000 },
    { id: "b", placedAt: 2000 },
    { id: "c", placedAt: 1000 },
  ]
  const places = arrangeFolder(rows, ["c", "b"], 500)
  const placed = rows.map((row) => ({ ...row, placedAt: places.get(row.id) ?? row.placedAt }))
  assert.deepEqual(
    folderOrder(placed).map((row) => row.id),
    ["c", "b", "a"],
  )
})
