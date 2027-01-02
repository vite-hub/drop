import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { mcpClient } from "../mcp/client.mjs"
import { sql, state, migrate, reset, who, objects } from "../cost/harness.mjs"
const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { default: boardFile } = await import("../../server/api/drops/[id]/board/index.get.ts")
const { readBoard, writeBoard } = await import("../../server/utils/boards.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")

migrate()
const owner = { ...who, actorKind: "agent", actorName: "Claude Code" }
beforeEach(() => {
  reset()
  state.who = owner
})

async function createBoard() {
  const body = await mcpClient([publish])(publish, {
    board: { items: [{ id: "first", type: "note", text: "First" }] },
    title: "Board",
    note: "Draft",
    lifetime: "review",
  })
  const { id } = body.result.structuredContent
  return findDrop(id)
}

test("two people saving a board at the same moment both keep their change", async () => {
  const drop = await createBoard()
  const { id } = drop

  // Both saves read the stored board before either writes, as two requests in different Workers do.
  const { get } = state.blob
  let reads = 0
  let release
  const bothRead = new Promise((resolve) => (release = resolve))
  state.blob.get = async (key) => {
    const found = await get(key)
    if (++reads === 2) release()
    if (reads <= 2) await bothRead
    return found
  }
  try {
    const saves = await Promise.all(
      ["ana", "ben"].map((name) =>
        writeBoard(drop, {
          who: { ...owner, actorName: name },
          edit: { add: [{ type: "note", id: name, text: name }] },
        }),
      ),
    )
    assert.deepEqual(
      saves.map((save) => save.changed > 0),
      [true, true],
    )
  } finally {
    state.blob.get = get
  }

  const saved = await findDrop(id)
  const ids = new Set((await readBoard(saved)).elements.map((element) => element.id))
  assert.ok(ids.has("first") && ids.has("ana") && ids.has("ben"), [...ids].join(" "))
  assert.equal(sql.prepare("SELECT text FROM drop_texts WHERE drop_id = ?").get(id).text, "First ana ben")
  assert.notEqual(saved.blobKey, drop.blobKey)
  const boards = [...objects.keys()].filter((key) => key.endsWith(".excalidraw"))
  const queued = sql
    .prepare("SELECT blob_key FROM blob_cleanup")
    .all()
    .map((row) => row.blob_key)
  assert.deepEqual(
    queued.toSorted(),
    boards.filter((key) => key !== saved.blobKey).toSorted(),
    "the two boards that were replaced are queued for cleanup, and the losing upload is gone",
  )
  assert.equal(queued.length, 2)
})

/** Runs `instead` in place of the next batch that writes search text. A save's other batches run as they are. */
function onSearchBatch(instead) {
  const batch = state.db.batch.bind(state.db)
  let seen = false
  return vi.spyOn(state.db, "batch").mockImplementation(async (queries) => {
    if (seen || !queries.some((query) => query.toSQL().sql.includes("drop_texts"))) return batch(queries)
    seen = true
    return instead(() => batch(queries))
  })
}

test("a delayed search update cannot overwrite a newer board", async () => {
  const drop = await createBoard()
  const spy = onSearchBatch(async (write) => {
    await writeBoard(await findDrop(drop.id), {
      who: owner,
      edit: { add: [{ type: "note", id: "ben", text: "ben" }] },
    })
    return write()
  })
  try {
    await writeBoard(drop, { who: owner, edit: { add: [{ type: "note", id: "ana", text: "ana" }] } })
    assert.equal(sql.prepare("SELECT text FROM drop_texts WHERE drop_id = ?").get(drop.id).text, "First ana ben")
  } finally {
    spy.mockRestore()
  }
})

test("a failed search batch still answers with the saved board and queues the replaced one for cleanup", async () => {
  const drop = await createBoard()
  const spy = onSearchBatch(async () => {
    throw new Error("index failed")
  })
  try {
    const saved = await writeBoard(drop, { who: owner, edit: { add: [{ type: "note", id: "ana", text: "ana" }] } })
    assert.ok(saved.changed)
    const board = await readBoard(await findDrop(drop.id))
    assert.ok(board.elements.some(({ id }) => id === "ana"))
    assert.ok(sql.prepare("SELECT 1 FROM blob_cleanup WHERE blob_key = ?").get(drop.blobKey))
  } finally {
    spy.mockRestore()
  }
})

test("the download link an open page holds still gives the board after someone saves", async () => {
  const drop = await createBoard()
  const { url } = await dropDetail(drop, owner, "https://drop.example")
  await writeBoard(drop, { who: owner, edit: { add: [{ type: "note", id: "ana", text: "ana" }] } })
  const event = new H3Event(new Request(url))
  event.context.params = { id: drop.id }
  const file = await (await boardFile(event)).json()
  assert.deepEqual(
    file.elements.map((element) => element.id).filter((id) => ["first", "ana"].includes(id)),
    ["first", "ana"],
  )
})
