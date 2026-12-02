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
  latest = () => Promise.resolve({ id: "first", version: 2 }),
} = {}) {
  const pressed = []
  const state = new Function(
    "pressed",
    "route",
    "confirm",
    "latest",
    `
    const ref = (value) => ({ value })
    const isApp = ref(false), editing = ref(false), marking = ref(false), queueDoc = ref(${queue})
    const trashed = ref(false), older = ref(false), shownVersion = ref(false), me = ref({}), drop = ref({ id: "first", canComment: true })
    const $fetch = (url, options) => (pressed.push(\`fetch \${url} in=\${options.query.in}\`), latest())
    const publicView = false
    const state = {
      drop: { data: { set value(detail) { pressed.push(\`show v\${detail.version}\`) } } },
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
    const focusOption = (key) => (pressed.push("focus " + key), true)
    ${handlers}
    ${recovery}
    return { folderKey, frameShortcut, openLatestRevision, options: ${options}, pageDrafts, editing, live, siteRef, queueDrafts }
  `,
  )(pressed, route, confirm, latest)
  return { ...state, pressed }
}

test("opening the latest revision keeps the linked folder context", async () => {
  const current = viewer()
  current.openLatestRevision()
  await vi.waitFor(() => assert.equal(current.pressed.length, 3))
  assert.deepEqual(current.pressed, ["fetch /api/drops/first in=folder", "show v2", "refresh comments"])

  const pinned = viewer({ route: { path: "/d/link/title", query: { in: "folder", v: "1" }, hash: "#section" } })
  pinned.openLatestRevision()
  assert.deepEqual(pinned.pressed, [{ path: "/d/link/title", query: { in: "folder" }, hash: "#section" }])
})

test("Open latest asks before replacing draft comments and never closes a live editor", async () => {
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { openLatestRevision, pageDrafts, editing, live, pressed } = viewer({ confirm })
  pageDrafts.add("cached-page")
  openLatestRevision()
  await vi.waitFor(() => assert.equal(confirm.mock.calls.length, 1))
  assert.deepEqual(pressed.splice(0), ["fetch /api/drops/first in=folder"])
  assert.equal(pageDrafts.size, 1)

  editing.value = true
  openLatestRevision()
  editing.value = false
  live.opening.value = true
  openLatestRevision()
  assert.deepEqual(pressed.splice(0), Array(2).fill("Close the editor before opening the latest revision"))
  assert.equal(confirm.mock.calls.length, 1)

  live.opening.value = false
  openLatestRevision()
  await vi.waitFor(() => assert.equal(pressed.length, 3))
  assert.equal(confirm.mock.calls.length, 2)
  assert.deepEqual(pressed, ["fetch /api/drops/first in=folder", "show v2", "refresh comments"])
})

test("Open latest asks about a draft started during the fetch", async () => {
  let arrive
  const confirm = vi.fn().mockResolvedValue(false)
  const { openLatestRevision, queueDrafts, pressed } = viewer({
    confirm,
    latest: () => new Promise((resolve) => (arrive = resolve)),
  })
  openLatestRevision()
  await vi.waitFor(() => assert.ok(arrive))
  queueDrafts.value = true
  arrive({ id: "first", version: 2 })
  await vi.waitFor(() => assert.equal(confirm.mock.calls.length, 1))
  assert.deepEqual(pressed, ["fetch /api/drops/first in=folder"])
  assert.equal(queueDrafts.value, true)
})

test("Open latest asks about drafts only after the latest revision arrives", async () => {
  let arrive
  const confirm = vi.fn().mockResolvedValue(false)
  const { openLatestRevision, pageDrafts, queueDrafts, pressed } = viewer({
    confirm,
    latest: () => new Promise((resolve) => (arrive = resolve)),
  })
  pageDrafts.add("cached-page")
  openLatestRevision()
  assert.equal(confirm.mock.calls.length, 0)
  assert.ok(arrive)
  queueDrafts.value = true
  openLatestRevision()
  arrive({ id: "first", version: 2 })
  await vi.waitFor(() => assert.equal(confirm.mock.calls.length, 1))
  assert.deepEqual(pressed, ["fetch /api/drops/first in=folder"])
  assert.equal(pageDrafts.size, 1)
  assert.equal(queueDrafts.value, true)
})

test("Open latest asks before dropping a site screenshot that waits to be sent", async () => {
  const confirm = vi.fn().mockResolvedValue(false)
  const { openLatestRevision, siteRef, pressed } = viewer({ confirm })
  siteRef.value = { pending: true }
  openLatestRevision()
  await vi.waitFor(() => assert.equal(confirm.mock.calls.length, 1))
  assert.deepEqual(pressed, ["fetch /api/drops/first in=folder"])
})

test("Open latest asks before dropping a queue task's unsent draft", async () => {
  const confirm = vi.fn().mockResolvedValue(false)
  const { openLatestRevision, queueDrafts, pressed } = viewer({ confirm })
  queueDrafts.value = true
  openLatestRevision()
  await vi.waitFor(() => assert.equal(confirm.mock.calls.length, 1))
  assert.deepEqual(pressed, ["fetch /api/drops/first in=folder"])
})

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
    Marker: "B",
    "Rulers and guides": "U",
    Measure: "S",
    "X-ray": "X",
    "Zen mode": "Z",
  }))
    assert.match(menu, new RegExp(`label: "${label}",(?:\\n\\s+(?!label:).*){0,4}\\n\\s+kbds: \\["${key}"\\]`), label)
})
