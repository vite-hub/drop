import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"
import { parse } from "vue/compiler-sfc"

// The viewer's own folder and frame key handlers, run with plain state in place of the page's.
const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const handlers = transpileModule(
  source.match(/function folderKey\([\s\S]*?\n\}\nfunction frameShortcut\([\s\S]*?\n\}/)[0],
  {},
).outputText
const options = source.match(/const inFolder = useFolderReview\(drop, (\{[\s\S]*?\n\})\)/)[1]
const recovery = transpileModule(
  (source.match(/const confirmRecovery[\s\S]*?(?=const inFolder)/)?.[0] ?? "").replaceAll(
    "import.meta.server",
    "false",
  ),
  {},
).outputText

function viewer({
  queue = false,
  route = { path: "/drops/first", query: { in: "folder" }, hash: "" },
  confirm = vi.fn(),
} = {}) {
  const pressed = []
  const state = new Function(
    "pressed",
    "route",
    "confirm",
    `
    const ref = (value) => ({ value })
    const isApp = ref(false), editing = ref(false), marking = ref(false), queueDoc = ref(${queue})
    const trashed = ref(false), older = ref(false), shownVersion = ref(false), me = ref({}), drop = ref({ canComment: true })
    const publicView = false
    const presence = { approvalNotices: ref(0) }
    const state = {
      drop: { refresh: () => pressed.push("refresh detail") },
      comments: { refresh: () => pressed.push("refresh comments") },
    }
    const router = { currentRoute: ref({ fullPath: route.path }), resolve: (location) => ({ fullPath: location }) }
    const window = { location: { assign: (location) => pressed.push(location), reload: () => pressed.push("reload") } }
    const useConfirm = () => confirm, getCurrentScope = () => ({ active: true })
    const live = { opening: ref(false) }, commentsOpen = ref(false), popover = ref(null)
    const pageDrafts = new Set(), reviewDraft = { images: { picks: ref([]) } }, siteRef = ref(null)
    const queueDrafts = ref(false), queue = { unsent: () => queueDrafts.value }
    const notify = { say: (message) => pressed.push(message) }
    const inFolder = { press: (key) => (pressed.push(key), true) }
    const copyLink = () => pressed.push("copy")
    ${handlers}
    ${recovery}
    return { folderKey, frameShortcut, options: ${options}, pageDrafts, editing, live, siteRef, queueDrafts }
  `,
  )(pressed, route, confirm)
  return { ...state, pressed }
}

test("opening the latest revision keeps the linked folder context", () => {
  const current = viewer()
  current.options.openLatest()
  assert.deepEqual(current.pressed, ["refresh detail", "refresh comments"])

  const pinned = viewer({ route: { path: "/d/link/title", query: { in: "folder", v: "1" }, hash: "#section" } })
  pinned.options.openLatest()
  assert.deepEqual(pinned.pressed, [{ path: "/d/link/title", query: { in: "folder" }, hash: "#section" }])
})

test("Open latest asks before replacing draft comments and never closes a live editor", async () => {
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { options, pageDrafts, editing, live, pressed } = viewer({ confirm })
  pageDrafts.add("cached-page")
  options.openLatest()
  await Promise.resolve()
  assert.equal(confirm.mock.calls.length, 1)
  assert.deepEqual(pressed, [])
  assert.equal(pageDrafts.size, 1)

  editing.value = true
  options.openLatest()
  editing.value = false
  live.opening.value = true
  options.openLatest()
  assert.deepEqual(pressed.splice(0), Array(2).fill("Close the editor before opening the latest revision"))
  assert.equal(confirm.mock.calls.length, 1)

  live.opening.value = false
  options.openLatest()
  await Promise.resolve()
  assert.equal(confirm.mock.calls.length, 2)
  assert.deepEqual(pressed, ["refresh detail", "refresh comments"])
})

test("Open latest asks before dropping a site screenshot that waits to be sent", async () => {
  const confirm = vi.fn().mockResolvedValue(false)
  const { options, siteRef, pressed } = viewer({ confirm })
  siteRef.value = { pending: true }
  options.openLatest()
  await Promise.resolve()
  assert.equal(confirm.mock.calls.length, 1)
  assert.deepEqual(pressed, [])
})

test("Open latest asks before dropping a queue task's unsent draft", async () => {
  const confirm = vi.fn().mockResolvedValue(false)
  const { options, queueDrafts, pressed } = viewer({ confirm })
  queueDrafts.value = true
  options.openLatest()
  await Promise.resolve()
  assert.equal(confirm.mock.calls.length, 1)
  assert.deepEqual(pressed, [])
})

test("a key the framed page sends never approves, while J, K, [ and L still work from it", () => {
  const { frameShortcut, pressed } = viewer()
  assert.equal(frameShortcut("a", "browse"), false, "A goes on to the arrow tool")
  for (const key of ["j", "k", "[", "l"]) assert.equal(frameShortcut(key, "browse"), true)
  assert.deepEqual(pressed, ["j", "k", "[", "copy"])
})

test("a queue doc in a folder keeps the folder nav, and leaves J and K to the queue", () => {
  const { options, folderKey, frameShortcut, pressed } = viewer({ queue: true })
  assert.equal(options.available(), true)
  assert.equal(folderKey("j"), false)
  assert.equal(frameShortcut("k", "browse"), false)
  assert.equal(folderKey("["), true)
  assert.deepEqual(pressed, ["["])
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
    Highlight: "B",
    "Rulers and guides": "U",
    Measure: "S",
    "X-ray": "X",
    "Zen mode": "Z",
  }))
    assert.match(menu, new RegExp(`label: "${label}",(?:\\n\\s+(?!label:).*){0,4}\\n\\s+kbds: \\["${key}"\\]`), label)
})
