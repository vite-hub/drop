import assert from "node:assert/strict"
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
    "computed",
    "markdownOrigin",
    "absoluteFileLinks",
    "send",
    "copy",
    "dropPath",
    "$fetch",
    `${handlers}\nreturn { sendMarkdown, copyMarkdown }`,
  )(
    computed(() => false),
    drop,
    computed,
    markdownOrigin,
    attachments.absoluteFileLinks,
    (message) => messages.push(message),
    (text, options) => copies.push({ text, ...options }),
    () => "/d/plan",
    async (url) => {
      requests.push(url)
      return expected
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

  drop.value = { ...drop.value, version: 4, content: undefined }
  sendMarkdown()
  assert.deepEqual(messages.at(-1), { type: "doc-markdown", text: null })
  assert.deepEqual(requests, [])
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

function viewerWith(loaded) {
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
    `${choice}\n${handlers}\nreturn { includeComments, exportedComments, clipboardMarkdown }`,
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
  )
  return { drop, publishedComments, ...state }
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
