import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { calls, insertDrop, migrate, objects, reset, state, who } from "../cost/harness.mjs"
const { deleteDrafts, ensureDraft, readDraft, unpublishedEdits } = await import("../../server/utils/live-drafts.ts")
state.liveEditing = true
const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")

const ID = { id: "3f1c7a520000", version: 2 }
const PATH = "drafts/3f1c7a520000/v2.md"

migrate()
beforeEach(reset)

test("a draft starts from the published body, and opening it again keeps the room's text", async () => {
  assert.equal(await ensureDraft(ID, async () => "# Plan\n"), PATH)
  assert.equal(await readDraft(ID), "# Plan\n")
  calls.get = calls.head = 0
  await state.blob.put(PATH, "# Plan\n\nEdited.\n")
  await ensureDraft(ID, () => assert.fail("reopening must not read the published version"))
  assert.deepEqual([calls.get, calls.head], [0, 1])
  assert.equal(await readDraft(ID), "# Plan\n\nEdited.\n")
})

test("another editor can save a draft while the published version loads", async () => {
  await ensureDraft(ID, async () => {
    await state.blob.put(PATH, "")
    return "# Plan"
  })
  assert.equal(await readDraft(ID), "")
})

test("publishing deletes the draft", async () => {
  await ensureDraft(ID, async () => "# Plan\n")
  await deleteDrafts([ID])
  assert.equal(await readDraft(ID), null)
  assert.equal(objects.size, 0)
})

test("a draft holds unpublished edits only once its text differs from the published body", async () => {
  assert.equal(await unpublishedEdits(ID, "# Plan\n"), false)
  await ensureDraft(ID, async () => "# Plan\n")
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
