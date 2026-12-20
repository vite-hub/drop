import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "vite-plus/test"
import { computed, ref } from "vue"

test("the Drops page accepts files only where it shows the drop target", () => {
  const page = readFileSync(new URL("../../app/pages/drops/index.vue", import.meta.url), "utf8")
  const setup = page.split("\n\n").find((block) => block.includes("useUploads("))
  const start = new Function(
    "place",
    "computed",
    "useUploads",
    `
    const wide = {}, selected = {}, useTemplateRef = () => null
    ${setup}
    return dropping
  `,
  )
  const place = ref(null)
  let enabled
  const dropping = start(place, computed, (_, options) => {
    enabled = options.enabled
    return { isOverDropZone: ref(true) }
  })
  for (const tab of ["trash", "with-me", null]) {
    place.value = tab
    assert.equal(dropping.value, tab === null)
    assert.equal(enabled?.() !== false, dropping.value)
  }
})
