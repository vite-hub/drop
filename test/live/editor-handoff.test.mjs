import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { createEditorHandoff } from "../../app/utils/editor-handoff.ts"

test("queued movement suppresses speculative cuts until the next handoff", () => {
  const field = { value: "", selectionStart: 0, selectionEnd: 0 }
  const cuts = []
  const buffer = createEditorHandoff(
    () => field,
    (erase) => {
      if (erase) cuts.push(erase)
    },
  )
  const press = (key) => buffer.keydown({ key, preventDefault() {} })
  press("ArrowLeft")
  press("Backspace")
  press("Delete")
  assert.deepEqual(cuts, [])
  assert.deepEqual(
    buffer.commands.map(({ key }) => key),
    ["ArrowLeft", "Backspace", "Delete"],
  )
  buffer.finish(true)
  press("Backspace")
  assert.deepEqual(cuts, ["Backspace"])
})

test("pending commands retain the text and caret before each key until insertion", async () => {
  const field = { value: "", selectionStart: 0, selectionEnd: 0 }
  const buffer = createEditorHandoff(
    () => field,
    () => {},
  )
  const press = (key) => buffer.keydown({ key, preventDefault() {} })
  press("Backspace")
  const navigation = buffer.wait()
  press("Backspace")
  field.value = "abc"
  field.selectionStart = 3
  field.selectionEnd = 3
  press("End")
  field.value = "X"
  assert.deepEqual(buffer.commands, [
    { text: "", caret: 0, key: "Backspace" },
    { text: "", caret: 0, key: "Backspace" },
    { text: "abc", caret: 3, key: "End" },
  ])
  assert.equal(buffer.finish(true), "abcX")
  assert.equal(await navigation, true)
  assert.equal(buffer.pending(), false)
})

test("failed placement cancels waiting transitions even when the editor becomes visible", async () => {
  const field = { value: "word" }
  const buffer = createEditorHandoff(
    () => field,
    () => {},
  )
  const navigation = buffer.wait()
  const comments = buffer.wait()
  assert.equal(buffer.finish(false), "word")
  assert.equal(await navigation, false)
  assert.equal(await comments, false)
  assert.equal(await buffer.wait(), true)
})
