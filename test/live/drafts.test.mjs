import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, migrate, objects, reset, state, who } from "../cost/harness.mjs"
const { deleteDrafts, readDraft, unpublishedEdits } = await import("../../server/utils/live-drafts.ts")
state.liveEditing = true
const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")

const ID = { id: "3f1c7a520000", version: 2 }
const PATH = "drafts/3f1c7a520000/v2.md"

migrate()
beforeEach(reset)

test("publishing deletes the draft", async () => {
  await state.blob.put(PATH, "# Plan\n")
  await deleteDrafts([ID])
  assert.equal(await readDraft(ID), null)
  assert.equal(objects.size, 0)
})

test("a draft holds unpublished edits only once its text differs from the published body", async () => {
  assert.equal(await unpublishedEdits(ID, "# Plan\n"), false)
  await state.blob.put(PATH, "# Plan\n")
  assert.equal(await unpublishedEdits(ID, "# Plan\n"), false)
  await state.blob.put(PATH, "# Plan\n\nEdited.\n")
  assert.equal(await unpublishedEdits(ID, "# Plan\n"), true)
})

test("a draft the editor only rewrote the way it saves holds no unpublished edits", async () => {
  const { liveEditor } = await import("../../server/utils/live-editor.ts")
  const body = "* one\n* two\n"
  const { canonical } = await liveEditor.verify(body)
  assert.notEqual(canonical, body)
  await state.blob.put(PATH, canonical)
  assert.equal(await unpublishedEdits(ID, body), false)
})

test("an editor can still read the published document when draft storage fails", async () => {
  const { id } = ID
  insertDrop(id, { version: ID.version })
  const get = state.blob.get
  const failure = new Error("Draft storage unavailable")
  const read = vi.spyOn(state.blob, "get").mockImplementation(async (key) => (key === PATH ? [failure] : get(key)))
  try {
    const detail = await dropDetail(await findDrop(id), who, "https://drop.example")
    assert.equal(detail.canEdit, true)
    assert.equal(detail.content, "# Source")
    assert.equal(detail.unpublishedEdits, undefined)
    assert.ok(read.mock.calls.some(([key]) => key === PATH))
    await assert.rejects(readDraft(ID), failure)
  } finally {
    read.mockRestore()
  }
})
