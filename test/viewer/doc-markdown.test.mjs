import assert from "node:assert/strict"
import { resolveObjectURL } from "node:buffer"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { computed, nextTick, ref, watch } from "vue"
import * as attachments from "../../shared/embedded-images.ts"
import { markdownWithComments, openComments } from "../../shared/feedback.ts"

const viewer = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const handlers = transpileModule(
  viewer.match(/^(?:let markdownLoad|const clipboardMarkdown)[\s\S]*?(?=^watch\(\n  \(\) => copied)/m)[0],
  {},
).outputText
const choice = transpileModule(viewer.match(/^const includeComments[\s\S]*?^const withComments .*$/m)[0], {}).outputText

test("the idle frame receives the loaded version's Markdown without an export request", async () => {
  const markdownOrigin = "https://drop.example"
  const file = "/f/11111111-1111-4111-8111-111111111111.png"
  const drop = ref({ id: "plan", version: 2, kind: "markdown", content: `# Earlier\n\n![Plan](${file}?raw)` })
  const expected = `# Earlier\n\n![Plan](${markdownOrigin}${file})`
  const messages = []
  const copies = []
  const requests = []
  const { sendMarkdown, copyMarkdown } = new Function(
    "withComments",
    "drop",
    "ref",
    "computed",
    "markdownOrigin",
    "absoluteFileLinks",
    "send",
    "copy",
    "copyLoading",
    "notify",
    "dropPath",
    "$fetch",
    `${handlers}\nreturn { sendMarkdown, copyMarkdown }`,
  )(
    computed(() => false),
    drop,
    ref,
    computed,
    markdownOrigin,
    attachments.absoluteFileLinks,
    (message) => messages.push(message),
    (text, options) => copies.push({ text, ...options }),
    async (text, options) => copies.push({ text: await text, ...options }),
    { alert: () => {} },
    () => "/d/plan",
    async (url, options) => {
      requests.push({ url, options })
      return `# Fetched\n\n![Plan](${file}?raw)`
    },
  )

  await sendMarkdown()
  assert.deepEqual(requests, [])
  assert.deepEqual(messages, [{ type: "doc-markdown", text: expected }])
  await copyMarkdown("Markdown copied")
  assert.deepEqual(copies, [{ text: expected, key: "markdown", announce: "Markdown copied" }])

  drop.value = { ...drop.value, version: 3, content: "" }
  sendMarkdown()
  assert.deepEqual(messages.at(-1), { type: "doc-markdown", text: "" })

  // When content is omitted (?omit=content), raw markdown is fetched on demand and cached per version.
  drop.value = { ...drop.value, version: 4, content: undefined, url: "/f/v4.md?raw" }
  await sendMarkdown()
  assert.deepEqual(requests, [{ url: "/f/v4.md?raw", options: { responseType: "text" } }])
  assert.deepEqual(messages.at(-1), { type: "doc-markdown", text: `# Fetched\n\n![Plan](${markdownOrigin}${file})` })
  await copyMarkdown("Markdown copied")
  assert.equal(requests.length, 1, "reuses the cached on-demand fetch")
  assert.deepEqual(copies.at(-1), {
    text: `# Fetched\n\n![Plan](${markdownOrigin}${file})`,
    key: "markdown",
    announce: "Markdown copied",
  })

  // Non-markdown drops send null without fetching.
  drop.value = { id: "img", version: 1, kind: "image", content: undefined }
  await sendMarkdown()
  assert.deepEqual(messages.at(-1), { type: "doc-markdown", text: null })
  assert.equal(requests.length, 1)
})

test("live edit fetches raw Markdown on demand when content is omitted", async () => {
  const editAtSource = transpileModule(viewer.match(/async function editAt\([\s\S]*?\n\}/)[0], {}).outputText
  const startEditSource = transpileModule(
    viewer.match(/let editSourceStarting[\s\S]*?async function startEdit\([\s\S]*?\n\}/)[0],
    {},
  ).outputText
  const drop = ref({ id: "plan", version: 2, kind: "markdown", content: undefined, url: "/f/raw.md?raw" })
  const clickedSource = ref(undefined)
  const editPoint = ref(undefined)
  let opened = 0
  const fetched = []
  const pending = Promise.withResolvers()
  const { editAt, startEdit } = new Function(
    "drop",
    "ref",
    "computed",
    "nextTick",
    "clickedSource",
    "editPoint",
    "live",
    "editing",
    "canEditDocument",
    "writing",
    "commentMode",
    "popover",
    "detailsPop",
    "firstKeys",
    "withComments",
    "markdownOrigin",
    "absoluteFileLinks",
    "dropPath",
    "$fetch",
    "hideComments",
    "closeComments",
    "closeChanges",
    "finishEditAt",
    "preloadEditor",
    `
    let editPreview
    const chatBeside = ref(false)
    const annotations = { clearSelection() {} }
    ${handlers}
    ${editAtSource}
    ${startEditSource}
    return { editAt, startEdit }
    `,
  )(
    drop,
    ref,
    computed,
    nextTick,
    clickedSource,
    editPoint,
    { opening: ref(false), open: () => opened++ },
    ref(false),
    ref(true),
    ref(false),
    ref(false),
    ref(null),
    ref(false),
    ref({ focus: () => {} }),
    computed(() => false),
    "https://drop.example",
    attachments.absoluteFileLinks,
    () => "/d/plan",
    async (url) => {
      fetched.push(url)
      return pending.promise
    },
    () => {},
    () => {},
    () => {},
    () => {},
    () => {},
  )

  const point = () => ({})
  await editAt(point, () => {})
  assert.deepEqual(fetched, ["/f/raw.md?raw"])
  assert.equal(clickedSource.value, undefined)
  const starting = startEdit(point)
  assert.equal(opened, 0, "waits for raw markdown before opening the editor")
  pending.resolve("# Loaded on demand")
  await starting
  assert.equal(clickedSource.value, "# Loaded on demand")
  assert.equal(opened, 1)
  assert.equal(fetched.length, 1, "deduplicates the in-flight markdown load")
})

const thread = (n, body, extra = {}) => ({
  n,
  kind: "text",
  selector: "p",
  quote: "Launch",
  suggestion: null,
  body,
  authorName: "Ada",
  version: 2,
  resolved: false,
  attachments: [],
  replies: [],
  ...extra,
})

const downloadHandler = transpileModule(viewer.match(/async function download\([\s\S]*?\n\}/)[0], {}).outputText

function viewerWith(loaded, fetchSource) {
  const anchor = {
    click() {
      this.file = resolveObjectURL(this.href)
    },
  }

  const drop = ref({ id: "plan", version: 2, kind: "markdown", content: "# Plan" })
  const publishedComments = ref(loaded)
  const state = new Function(
    "drop",
    "ref",
    "computed",
    "watch",
    "copiesMarkdown",
    "publishedComments",
    "openComments",
    "markdownWithComments",
    "markdownOrigin",
    "absoluteFileLinks",
    "$fetch",
    "copyLoading",
    "document",
    "promiseTimeout",
    `${choice}\n${handlers}\n${downloadHandler}\nreturn { includeComments, exportedComments, clipboardMarkdown, copyMarkdown, download }`,
  )(
    drop,
    ref,
    computed,
    watch,
    computed(() => true),
    publishedComments,
    openComments,
    markdownWithComments,
    "https://drop.example",
    attachments.absoluteFileLinks,
    fetchSource,
    (text) => text,
    { createElement: () => anchor },
    () => Promise.resolve(),
  )
  return { drop, publishedComments, ...state, anchor }
}

test("the Markdown takes the open threads and their replies only when asked, and starts off again on another drop", async () => {
  const { drop, includeComments, clipboardMarkdown } = viewerWith([
    thread(3, "Third", {
      replies: Array.from({ length: 30 }, (_, i) => ({ authorName: "Bob", body: `Reply ${i + 1}`, attachments: [] })),
    }),
    thread(2, "Settled", { resolved: true }),
    thread(1, "First", { version: 1 }),
  ])
  assert.equal(clipboardMarkdown.value, "# Plan")

  includeComments.value = true
  const text = clipboardMarkdown.value
  assert.match(
    text,
    /^# Plan\n\n## Open comments\n\n1\. \[text selector: `p`\]\n {3}> Launch\n {3}First \(Ada, on v1\)\n3\. /,
  )
  assert.match(text, /↳ Bob: Reply 30$/)
  assert.doesNotMatch(text, /Settled/)

  drop.value = { ...drop.value, id: "other" }
  await nextTick()
  assert.equal(includeComments.value, false)
  assert.equal(clipboardMarkdown.value, "# Plan")
})

test("a viewer who loaded no comments exports none, whatever the switch says", () => {
  const { includeComments, exportedComments, clipboardMarkdown } = viewerWith([])
  includeComments.value = true
  assert.deepEqual(exportedComments.value, [])
  assert.equal(clipboardMarkdown.value, "# Plan")
})

function delayedExport() {
  const source = Promise.withResolvers()
  const viewer = viewerWith([thread(1, "Earlier comment")], () => source.promise)
  const { drop, publishedComments, includeComments } = viewer
  drop.value = { ...drop.value, content: undefined, url: "/f/earlier.md", filename: "earlier.md" }
  includeComments.value = true
  const changeVersion = () => {
    drop.value = { ...drop.value, version: 3, url: "/f/later.md", filename: "later.md" }
    publishedComments.value = [thread(2, "Later comment", { version: 3 })]
  }
  return { ...viewer, changeVersion, source }
}

test("a delayed copy and download stay on the version the reader chose", async () => {
  const { copyMarkdown, download, changeVersion, source, anchor } = delayedExport()
  const copying = copyMarkdown()
  const downloading = download()
  changeVersion()
  source.resolve("# Earlier")
  const text = await copying
  await downloading
  assert.match(text, /^# Earlier\n/)
  assert.match(text, /Earlier comment \(Ada\)/)
  assert.doesNotMatch(text, /Later comment/)
  assert.equal(await anchor.file.text(), text)
  assert.equal(anchor.download, "earlier.md")
})

test("a failed Markdown export falls back to the original file", async () => {
  const { download, changeVersion, source, anchor } = delayedExport()
  const downloading = download()
  changeVersion()
  source.reject(new Error("offline"))
  await downloading
  assert.equal(anchor.href, "/f/earlier.md")
  assert.equal(anchor.download, "earlier.md")
})
