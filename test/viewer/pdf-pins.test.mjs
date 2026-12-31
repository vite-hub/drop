import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { computed, reactive, ref } from "vue"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { needsLook } from "../../app/utils/comment-threads.ts"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const eligibility = source.slice(source.indexOf("const onPage ="), source.indexOf("let listBefore"))
const pdfPins = source.slice(source.indexOf("const pdfComments ="), source.indexOf("function showPage("))

test("PDF pins respect resolved threads and hidden-comment exceptions", () => {
  const open = { id: "open", kind: "image", pdfPage: 1, resolved: false, resolvedAt: null, replies: [] }
  const resolved = { id: "resolved", kind: "image", pdfPage: 2, resolved: true, resolvedAt: 1, replies: [] }
  const state = new Function(
    "computed",
    "ref",
    "reactive",
    "needsLook",
    `
    const pageComments = ref(${JSON.stringify([open, resolved])})
    const pdf = ref(true), popover = ref(null), overlays = reactive({ pins: true })
    const shownWhileHidden = ref([]), replaced = () => false, writing = ref(null), located = ref()
    ${transpileModule(eligibility, {}).outputText}
    ${pdfPins}
    return { pdfComments, popover, overlays, shownWhileHidden }
  `,
  )(computed, ref, reactive, needsLook)
  assert.deepEqual(
    state.pdfComments.value.map((c) => c.id),
    ["open"],
  )
  state.popover.value = { type: "thread", id: "resolved" }
  assert.deepEqual(
    state.pdfComments.value.map((c) => c.id),
    ["open", "resolved"],
  )
  state.overlays.pins = false
  assert.deepEqual(state.pdfComments.value, [])
  state.shownWhileHidden.value = ["resolved"]
  assert.deepEqual(
    state.pdfComments.value.map((c) => c.id),
    ["resolved"],
  )
  state.popover.value = null
  assert.deepEqual(state.pdfComments.value, [])
  state.shownWhileHidden.value = ["open"]
  assert.deepEqual(
    state.pdfComments.value.map((c) => c.id),
    ["open"],
  )
})
