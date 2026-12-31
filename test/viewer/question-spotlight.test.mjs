import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { computed, nextTick, ref, watch } from "vue"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const opened = source.match(/const shownQuestion = ref\(0\)[\s\S]*?\{ immediate: true \},\n\)/)[0]
const show = source.match(/function showQuestion\([\s\S]*?\n\}/)[0]
const context = source.match(/const contextQuestion = computed\([\s\S]*?\n\}\)/)[0]
const viewer = new Function(
  "computed",
  "ref",
  "watch",
  transpileModule(
    `
    const drop = ref({ id: "a", kind: "markdown" }), decisions = ref([{ id: "first" }, { id: "second" }])
    const editing = ref(false)
    const currentPicks = ref([null, null]), decisionCollapsed = ref(false), phone = ref(false)
    const inlineQuestion = ref(null), pillFolded = ref(false), peek = ref(false), questionsInChat = ref(false)
    ${opened}
    const shownDecision = computed(() => decisions.value[shownQuestion.value])
    const decisionRef = ref({ open: (index) => { shownQuestion.value = index; decisionCollapsed.value = false } })
    ${show}
    ${context}
    return { contextQuestion, decisionCollapsed, drop, editing, showQuestion, shownQuestion }
    `,
    {},
  ).outputText,
)

test("the doc only dims for a question the reader opened, not for the card that opens with the drop", async () => {
  const view = viewer(computed, ref, watch)
  assert.equal(view.contextQuestion.value, null, "a fresh drop reads at full strength")

  view.showQuestion(0)
  assert.equal(view.contextQuestion.value, "first", "opening the question already shown counts")
  view.editing.value = true
  assert.equal(view.contextQuestion.value, null, "editing hides the spotlight")
  view.editing.value = false
  assert.equal(view.contextQuestion.value, "first", "leaving the editor restores the open question")

  view.shownQuestion.value = 1
  assert.equal(view.contextQuestion.value, "second")

  view.drop.value = { id: "b", kind: "markdown" }
  await nextTick()
  assert.equal(view.contextQuestion.value, null, "the next drop starts at full strength")

  view.decisionCollapsed.value = true
  assert.equal(view.contextQuestion.value, null)
  view.decisionCollapsed.value = false
  assert.equal(view.contextQuestion.value, "first", "opening the folded card counts")
})
