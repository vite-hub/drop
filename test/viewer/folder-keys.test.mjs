import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { parse } from "vue/compiler-sfc"

// The viewer's own folder and frame key handlers, run with plain state in place of the page's.
const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const handlers = transpileModule(
  source.match(/function folderKey\([\s\S]*?\n\}\nfunction frameShortcut\([\s\S]*?\n\}/)[0],
  {},
).outputText
const options = source.match(/const inFolder = useFolderReview\(drop, (\{[\s\S]*?\n\})\)/)[1]
function viewer() {
  const pressed = []
  const state = new Function(
    "pressed",
    `
    const ref = (value) => ({ value })
    const isApp = ref(false), editing = ref(false), marking = ref(false)
    const trashed = ref(false), older = ref(false), shownVersion = ref(false), me = ref({}), drop = ref({ id: "first", canComment: true })
    const publicView = false
    const live = { opening: ref(false) }, commentsOpen = ref(false), popover = ref(null)
    const notify = { say: (message) => pressed.push(message) }
    const inFolder = { press: (key) => (pressed.push(key), true) }
    const copyLink = () => pressed.push("copy")
    const focusOption = (key) => (pressed.push("focus " + key), true)
    ${handlers}
    return { folderKey, frameShortcut, options: ${options} }
  `,
  )(pressed)
  return { ...state, pressed }
}

test("J, K, [ and L work from the framed page", () => {
  const { frameShortcut, pressed } = viewer()
  for (const key of ["j", "k", "[", "l"]) assert.equal(frameShortcut(key, "browse"), true)
  assert.deepEqual(pressed, ["j", "k", "[", "copy"])
})

test("a digit from the framed page only focuses its option, never picks", () => {
  const { frameShortcut, pressed } = viewer()
  assert.equal(frameShortcut("2", "browse"), true)
  assert.deepEqual(pressed, ["focus 2"])
})

test("Share is a button on the pill, editing or not", () => {
  const { template } = parse(source).descriptor
  const button = template.content.match(/<UButton\s[^>]*aria-label="Share drop"[^>]*>/)?.[0]
  assert.ok(button, "a Share button in the toolbar")
  assert.doesNotMatch(button, /v-if=/)
  assert.doesNotMatch(source, /label: "Share…", icon/)
  assert.match(button, /@click="openShare"/)
})

test("each ⋯ action counts under its own usage id and shows its shortcut", async () => {
  const { UI_CONTROLS } = await import("../../shared/ui-usage.ts")
  const menu = source.match(/const moreItems = computed[\s\S]*?\n\}\)\n/)[0]
  const ids = [...new Set([...menu.matchAll(/pick\(\s*"([^"]+)"/g)].map((match) => match[1]))]
  assert.deepEqual(
    ids.toSorted(),
    [
      "details",
      "device",
      "download",
      "edit",
      "list",
      "mark",
      "markdown",
      "measure",
      "pin",
      "report",
      "rulers",
      "shape",
      "trash",
      "width",
      "window",
      "xray",
      "zen",
    ].toSorted(),
  )
  for (const id of ids) assert.ok(UI_CONTROLS.includes(id), `${id} is a counted control`)
  for (const gone of ["home", "style-card", "style-pin"]) assert.ok(!UI_CONTROLS.includes(gone), `${gone} is gone`)
  for (const [label, key] of Object.entries({
    "Download original": "D",
    "Copy as Markdown": "M",
    Width: "W",
    Marker: "B",
    "Rulers and guides": "U",
    Measure: "S",
    "X-ray": "X",
    "Zen mode": "Z",
  }))
    assert.match(menu, new RegExp(`label: "${label}",(?:\\n\\s+(?!label:).*){0,4}\\n\\s+kbds: \\["${key}"\\]`), label)
})
