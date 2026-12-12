import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { calls, objects, state } from "../cost/harness.mjs"
const { deleteDrafts, ensureDraft, readDraft } = await import("../../server/utils/live-drafts.ts")

const ID = { id: "3f1c7a520000", version: 2 }
const PATH = "drafts/3f1c7a520000/v2.md"

beforeEach(() => objects.clear())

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
