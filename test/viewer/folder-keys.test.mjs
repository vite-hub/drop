import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"

// The viewer's own folder and frame key handlers, run with plain state in place of the page's.
const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const handlers = transpileModule(
  source.match(/function folderKey\([\s\S]*?\n\}\nfunction frameShortcut\([\s\S]*?\n\}/)[0],
  {},
).outputText
const options = source.match(/const inFolder = useFolderReview\(drop, (\{[\s\S]*?\n\})\)/)[1]
function viewer(inbox = false) {
  const pressed = []
  const state = new Function(
    "pressed",
    "inbox",
    `
    const ref = (value) => ({ value })
    const isApp = ref(false), editing = ref(false), marking = ref(false)
    const draftMode = ref(false), shortcutsOpen = ref(false)
    const trashed = ref(false), older = ref(false), shownVersion = ref(false), me = ref({}), drop = ref({ id: "first", canComment: true })
    const publicView = false
    const inboxStep = inbox ? (by) => pressed.push(by) : undefined
    const live = { opening: ref(false) }, commentsOpen = ref(false), popover = ref(null)
    const notify = { say: (message) => pressed.push(message) }
    const inFolder = { press: (key) => (pressed.push(key), true) }
    const viewerShortcuts = { v: () => pressed.push("browse"), r: () => pressed.push("box"), c: () => pressed.push("comment") }
    const copyLink = () => pressed.push("copy")
    const focusOption = (key) => (pressed.push("focus " + key), true)
    ${handlers}
    return { folderKey, frameShortcut, draftMode, shortcutsOpen, options: ${options} }
  `,
  )(pressed, inbox)
  return { ...state, pressed }
}

test("J, K, [ and L work from the framed page", () => {
  const { frameShortcut, pressed } = viewer()
  for (const key of ["j", "k", "[", "l"]) assert.equal(frameShortcut(key, "browse"), true)
  assert.deepEqual(pressed, ["j", "k", "[", "copy"])
})

test("? from the framed page shows and hides the shortcuts", () => {
  const { frameShortcut, shortcutsOpen, pressed } = viewer(true)
  assert.equal(frameShortcut("?", "browse"), true)
  assert.equal(shortcutsOpen.value, true)
  assert.equal(frameShortcut("?", "browse"), true)
  assert.equal(shortcutsOpen.value, false)
  assert.deepEqual(pressed, [])
})

test("a digit from the framed page only focuses its option, never picks", () => {
  const { frameShortcut, pressed } = viewer()
  assert.equal(frameShortcut("2", "browse"), true)
  assert.deepEqual(pressed, ["focus 2"])
})

test("J and K in an Inbox frame step through Inbox instead of the folder", () => {
  const { frameShortcut, pressed } = viewer(true)
  for (const key of ["j", "k"]) assert.equal(frameShortcut(key, "browse"), true)
  assert.deepEqual(pressed, [1, -1])
})

test("Escape leaves Draft mode when the framed page has focus", () => {
  const { frameShortcut, draftMode } = viewer()
  draftMode.value = true
  assert.equal(frameShortcut("Escape", "browse"), true)
  assert.equal(draftMode.value, false)
})

test("Share starts on the pill, named, while Draft waits in ⋯", async () => {
  const { PILL_DEFAULT } = await import("../../app/utils/pill-layout.ts")
  assert.deepEqual(PILL_DEFAULT.bar, ["copy-prompt", "comments", "share", "done"])
  assert.deepEqual(PILL_DEFAULT.named, ["comments", "share", "done"])
  assert.match(source, /label: "Share", icon: SHARE_ICONS\[d\.share\], \.\.\.pick\("share"/)
  assert.match(source, /id === "share" \? openShare\(event\)/)
})

test("each ⋯ action counts under its own usage id and shows its shortcut", async () => {
  const { UI_CONTROLS } = await import("../../shared/ui-usage.ts")
  const menu = source.match(/const pillActions = computed[\s\S]*?\n\}\)\n/)[0]
  const ids = [...new Set([...menu.matchAll(/pick\(\s*"([^"]+)"/g)].map((match) => match[1]))]
  assert.deepEqual(
    ids.toSorted(),
    [
      "agent",
      "comments",
      "copy-prompt",
      "details",
      "device",
      "download",
      "draft",
      "edit",
      "list",
      "mark",
      "markdown",
      "measure",
      "pin",
      "rearrange",
      "report",
      "rulers",
      "share",
      "trash",
      "width",
      "window",
      "xray",
      "zen",
    ].toSorted(),
  )
  for (const id of ids) assert.ok(UI_CONTROLS.includes(id), `${id} is a counted control`)
  for (const gone of ["home", "style-card", "style-pin", "shape"])
    assert.ok(!UI_CONTROLS.includes(gone), `${gone} is gone`)
  for (const [label, key] of Object.entries({
    "Download original": "Shift\\+D",
    "Copy as Markdown": "M",
    Width: "W",
    Marker: "B",
    "Rulers and guides": "U",
    Measure: "S",
    "Design mode": "M",
    "X-ray": "X",
    "Zen mode": "Z",
    "Human only": "D",
  }))
    assert.match(menu, new RegExp(`label: "${label}",(?:\\n\\s+(?!label:).*){0,4}\\n\\s+kbds: \\["${key}"\\]`), label)
})

test("framed R and unselected C use the viewer handlers", () => {
  const { frameShortcut, pressed } = viewer()
  assert.equal(frameShortcut("r", "browse"), true)
  assert.equal(frameShortcut("c", "browse"), true)
  assert.deepEqual(pressed, ["box", "comment"])
})

test("V in the frame routes through the viewer Browse shortcut", () => {
  const { frameShortcut, pressed } = viewer()
  assert.equal(frameShortcut("v", "comment"), true)
  assert.deepEqual(pressed, ["browse"])
})
