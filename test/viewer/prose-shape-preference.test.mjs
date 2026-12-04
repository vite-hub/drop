import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { ref } from "vue"
import { useProseShape } from "../../app/composables/useProseShape.ts"

afterEach(() => vi.unstubAllGlobals())

function viewer(legacy, choice = ref(undefined)) {
  vi.stubGlobal("useCookie", (key) => {
    if (key === "drop-prose-shape-choice") return choice
    assert.equal(key, "drop-prose-shape")
    return ref(legacy)
  })
  const fits = ref(true)
  const loaded = ref(false)
  const area = ref(false)
  const drawing = ref(false)
  return {
    fits,
    loaded,
    area,
    drawing,
    ...useProseShape({
      fits,
      commentsLoaded: () => loaded.value,
      hasArea: () => area.value,
      drawingOrDrafting: () => drawing.value,
    }),
  }
}

test("Auto waits for comments and does not reflow area anchors, including drafts", () => {
  const { loaded, area, drawing, proseShape, toggleShape } = viewer(false)
  assert.equal(proseShape.value, false)
  area.value = true
  loaded.value = true
  assert.equal(proseShape.value, false)
  area.value = false
  assert.equal(proseShape.value, true)
  drawing.value = true
  assert.equal(proseShape.value, false)
  toggleShape()
  assert.equal(proseShape.value, true)
})

test("a legacy false leaves Auto unset, but an explicit off persists across viewers", () => {
  const choice = ref(undefined)
  const first = viewer(false, choice)
  first.loaded.value = true
  assert.equal(first.proseShape.value, true)
  assert.equal(choice.value, undefined)
  first.toggleShape()
  assert.equal(choice.value, false)
  const next = viewer(true, choice)
  next.loaded.value = true
  assert.equal(next.proseShape.value, false)
})

test("a legacy true remains an opt-in on eligible documents", () => {
  const { fits, proseShape } = viewer(true)
  assert.equal(proseShape.value, true)
  fits.value = false
  assert.equal(proseShape.value, false)
})
