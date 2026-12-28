import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { mcpClient } from "../mcp/client.mjs"
import { sql, state, migrate, reset, who, objects } from "../cost/harness.mjs"
const { findDrop } = await import("../../server/utils/drops.ts")
const { readBoard, writeBoard } = await import("../../server/utils/boards.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")

migrate()
const owner = { ...who, actorKind: "agent", actorName: "Claude Code" }
beforeEach(() => {
  reset()
  state.who = owner
})

test("two people saving a board at the same moment both keep their change", async () => {
  const body = await mcpClient([publish])(publish, {
    board: { items: [{ id: "first", type: "note", text: "First" }] },
    title: "Board",
    note: "Draft",
    lifetime: "review",
  })
  const { id } = body.result.structuredContent
  const drop = await findDrop(id)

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
