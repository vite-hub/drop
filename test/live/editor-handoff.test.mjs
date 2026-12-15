import assert from "node:assert/strict"
import { until } from "@vueuse/core"
import { afterAll, test, vi } from "vite-plus/test"
import { nextTick, ref } from "vue"
import { createEditorHandoff } from "../../app/utils/editor-handoff.ts"

for (const [name, value] of Object.entries({ nextTick, ref, until })) vi.stubGlobal(name, value)
afterAll(() => vi.unstubAllGlobals())

test("pending commands retain the text and caret before each key until insertion", async () => {
  const field = { value: "", selectionStart: 0 }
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
  press("ArrowLeft")
  field.value = "X"
  assert.deepEqual(buffer.commands, [
    { text: "", caret: 0, key: "Backspace" },
    { text: "", caret: 0, key: "Backspace" },
    { text: "abc", caret: 3, key: "ArrowLeft" },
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
