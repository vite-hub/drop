import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { insertDrop, migrate, objects, reset, sql, state, who } from "../cost/harness.mjs"
import { mcpClient } from "../mcp/client.mjs"

const { default: dropPatch } = await import("../../server/api/drops/[id].patch.ts")
const { default: updateDrop } = await import("../../server/mcp/tools/update_drop.ts")
const { updateDrop: applyChange } = await import("../../server/utils/drop-update.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { writeBoard } = await import("../../server/utils/boards.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = who
})

const resources = [{ url: "https://github.com/a/b/pull/1" }]
const box = {
  id: "a",
  type: "rectangle",
  x: 0,
  y: 0,
  width: 9,
  height: 9,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
}

const row = (id = "doc") => sql.prepare("SELECT * FROM drops WHERE id = ?").get(id)
const lines = () =>
  sql
    .prepare("SELECT kind FROM drop_actions ORDER BY id")
    .all()
    .map((line) => line.kind)

async function patch(body, id = "doc") {
  const event = new H3Event(
    new Request("https://drop.example/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  const value = await Promise.resolve()
    .then(() => dropPatch(event))
    .catch((error) => error)
  return (await toResponse(value, event)).ok
}

async function tool(input) {
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const { result, error } = await mcpClient([updateDrop])(updateDrop, input)
  return !error && !result.isError
}

function board() {
  insertDrop("board", { kind: "board", filename: "b.excalidraw" })
  const empty = JSON.stringify({ type: "excalidraw", elements: [], files: {} })
  objects.set("board.md", { body: new Blob([empty]), uploadedAt: new Date() })
}
const draw = async () =>
  writeBoard(await findDrop("board"), { who, elements: [box] }).then(
    () => true,
    () => false,
  )

async function withoutHistory(change) {
  const prepare = sql.prepare.bind(sql)
  sql.prepare = (query) => {
    if (query.startsWith('insert into "drop_actions"')) throw new Error("history refused")
    return prepare(query)
  }
  try {
    return await change()
  } finally {
    delete sql.prepare
  }
}

const changes = {
  rename: [() => insertDrop("doc"), () => patch({ title: "New" }), "update"],
  move: [
    () => {
      insertDrop("box", { kind: "folder", blob_key: null })
      insertDrop("doc")
    },
    () => patch({ folder: "box" }),
    "update",
  ],
  "move and rename": [
    () => {
      insertDrop("box", { kind: "folder", blob_key: null })
      insertDrop("doc")
    },
    () => patch({ folder: "box", title: "New" }),
    "update",
  ],
  "move with position": [
    () => {
      insertDrop("box", { kind: "folder", blob_key: null })
      insertDrop("anchor", { parent_id: "box" })
      insertDrop("doc")
    },
    () => patch({ folder: "box", position: "bottom" }),
    "update",
  ],
  "folder order": [
    () => {
      insertDrop("doc", { kind: "folder", blob_key: null })
      insertDrop("first", { parent_id: "doc", placed_at: 20 })
      insertDrop("second", { parent_id: "doc", placed_at: 10 })
    },
    () => patch({ order: ["second", "first"] }),
    "update",
  ],
  trash: [() => insertDrop("doc"), () => patch({ trashed: true }), "trash"],
  restore: [() => insertDrop("doc", { trashed_at: 5 }), () => patch({ trashed: false }), "restore"],
  "restore after expiry": [
    () => insertDrop("doc", { last_accessed_at: 1 }),
    () => patch({ trashed: false }),
    "restore",
  ],
  resources: [() => insertDrop("doc"), () => tool({ id: "doc", resources }), "resources"],
  "board save": [board, draw, "board"],
}

for (const [name, [prepare, change, kind]] of Object.entries(changes)) {
  const id = name === "board save" ? "board" : "doc"

  test(`${name}: a refused history line refuses the change`, async () => {
    prepare()
    const before = row(id)
    assert.equal(await withoutHistory(change), false)
    assert.deepEqual(row(id), before)
    if (name === "board save") {
      const queued = sql
        .prepare("SELECT blob_key FROM blob_cleanup")
        .all()
        .map((entry) => entry.blob_key)
      assert.deepEqual(
        [...objects.keys()].filter((key) => key !== before.blob_key),
        queued,
      )
    }
    assert.deepEqual(lines(), [])
  })

  test(`${name}: sending it again adds no second line`, async () => {
    prepare()
    await change()
    await change()
    assert.deepEqual(lines(), [kind])
  })

  test(`${name}: delivered twice at once, it leaves one line`, async () => {
    prepare()
    await Promise.all([change(), change()])
    assert.deepEqual(lines(), [kind])
  })
}

test("one request that changes several things leaves one line", async () => {
  insertDrop("box", { kind: "folder", blob_key: null })
  insertDrop("doc")
  assert.equal(await patch({ folder: "box", title: "New" }), true)
  assert.deepEqual(lines(), ["update"])
})

test("new links beside a title that stays the same leave a line", async () => {
  insertDrop("doc", { slug: "doc" })
  assert.equal(await tool({ id: "doc", title: row().title, resources }), true)
  assert.deepEqual(lines(), ["resources"])
})

test("expiry cleanup between read and restore still restores the drop", async () => {
  insertDrop("doc", { last_accessed_at: 1 })
  const before = await findDrop("doc")
  sql.exec("UPDATE drops SET trashed_at = 5, trash_reason = 'expired' WHERE id = 'doc'")
  await applyChange(before, who, { trashed: false })
  assert.equal(row().trashed_at, null)
  assert.deepEqual(lines(), ["restore"])
})

test("a rename records the version current at write time", async () => {
  insertDrop("doc")
  const before = await findDrop("doc")
  sql.exec("UPDATE drops SET version = 2 WHERE id = 'doc'")
  await applyChange(before, who, { title: "New" })
  assert.equal(sql.prepare("SELECT version FROM drop_actions").get().version, 2)
})

test("two renewals at the same timestamp leave one line", async () => {
  insertDrop("doc")
  const before = await findDrop("doc")
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000)
  try {
    await applyChange(before, who, { renew: true })
    await applyChange(before, who, { renew: true })
    assert.deepEqual(lines(), ["update"])
  } finally {
    clock.mockRestore()
  }
})

test("repeating a board item update leaves one edit in history", async () => {
  board()
  await draw()
  const edit = { update: [{ id: "a", x: 42, text: "Hello" }] }
  await writeBoard(await findDrop("board"), { who, edit })
  const before = row("board")
  const retry = await writeBoard(await findDrop("board"), { who, edit })
  assert.equal(retry.changed, 0)
  assert.deepEqual(row("board"), before)
  const clear = { update: [{ id: "a", text: "" }] }
  const cleared = await writeBoard(await findDrop("board"), { who, edit: clear })
  assert.equal(cleared.board.elements.find((element) => element.containerId === "a").text, "")
  assert.equal((await writeBoard(await findDrop("board"), { who, edit: clear })).changed, 0)
  assert.deepEqual(lines(), ["board", "board", "board"])
})

test("a lost save response never queues an archived board for deletion", async () => {
  board()
  const previous = row("board").blob_key
  const batch = state.db.batch.bind(state.db)
  const spy = vi.spyOn(state.db, "batch").mockImplementationOnce(async (queries) => {
    await batch(queries)
    sql.exec(`
      INSERT INTO drop_versions (drop_id, version, kind, title, filename, blob_key, actor_kind, actor_name, created_at)
      SELECT id, version, kind, title, filename, blob_key, actor_kind, actor_name, created_at FROM drops WHERE id = 'board';
      UPDATE drops SET blob_key = 'next', version = version + 1 WHERE id = 'board'
    `)
    throw new Error("response lost")
  })
  try {
    assert.equal(await draw(), false)
    assert.equal(row("board").blob_key, "next")
    assert.deepEqual(
      sql
        .prepare("SELECT blob_key FROM blob_cleanup")
        .all()
        .map((row) => row.blob_key),
      [previous],
    )
  } finally {
    spy.mockRestore()
  }
})

test("a stale restore reports a conflict when the drop was trashed again", async () => {
  insertDrop("doc", { trashed_at: 5 })
  const before = await findDrop("doc")
  sql.exec("UPDATE drops SET trashed_at = 10 WHERE id = 'doc'")
  await assert.rejects(applyChange(before, who, { trashed: false }), { status: 409 })
  assert.equal(row().trashed_at, 10)
  assert.deepEqual(lines(), [])
})

test("replaying logical text preserves browser wrapping and height", async () => {
  board()
  const measured = { ...box, type: "text", originalText: "two words", text: "two\nwords", height: 57 }
  await writeBoard(await findDrop("board"), { who, elements: [measured] })
  const edit = { update: [{ id: "a", text: "two words" }] }
  const retry = await writeBoard(await findDrop("board"), { who, edit })
  assert.equal(retry.changed, 0)
  assert.deepEqual(lines(), ["board"])
})

test("a lost response after commit still indexes the board and queues its predecessor", async () => {
  board()
  const before = row("board")
  const batch = state.db.batch.bind(state.db)
  const spy = vi.spyOn(state.db, "batch").mockImplementationOnce(async (queries) => {
    await batch(queries)
    throw new Error("response lost")
  })
  try {
    const change = { who, elements: [{ ...box, type: "text", text: "Hello" }] }
    await writeBoard(await findDrop("board"), change)
    await writeBoard(await findDrop("board"), change)
    assert.deepEqual(lines(), ["board"])
    assert.ok(sql.prepare("SELECT 1 FROM blob_cleanup WHERE blob_key = ?").get(before.blob_key))
    assert.equal(sql.prepare("SELECT text FROM drop_texts WHERE drop_id = 'board'").get().text, "Hello")
  } finally {
    spy.mockRestore()
  }
})

test("replaying saved elements repairs stale search text without another board write", async () => {
  board()
  const change = { who, elements: [{ ...box, type: "text", text: "Hello" }] }
  await writeBoard(await findDrop("board"), change)
  const before = row("board")
  sql.exec("UPDATE drop_texts SET text = 'old' WHERE drop_id = 'board'")
  await writeBoard(await findDrop("board"), change)
  assert.equal(sql.prepare("SELECT text FROM drop_texts WHERE drop_id = 'board'").get().text, "Hello")
  assert.deepEqual(row("board"), before)
  assert.deepEqual(lines(), ["board"])
})
