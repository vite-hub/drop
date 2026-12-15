import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { createEditorHandoff } from "../../app/utils/editor-handoff.ts"

test("the preview gets every queued movement and deletion in replay order", () => {
  const field = { value: "", selectionStart: 0, selectionEnd: 0 }
  const preview = []
  const buffer = createEditorHandoff(
    () => field,
    (key) => preview.push(key),
  )
  const keys = ["ArrowLeft", "Backspace", "Delete"]
  for (const key of keys) buffer.keydown({ key, preventDefault() {} })
  assert.deepEqual(preview, keys)
  assert.deepEqual(
    buffer.commands.map(({ key }) => key),
    keys,
  )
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
