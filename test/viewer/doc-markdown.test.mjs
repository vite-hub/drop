import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { computed, ref } from "vue"
import * as attachments from "../../shared/embedded-images.ts"

const viewer = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const handlers = transpileModule(
  viewer.match(/^(?:let markdownLoad|const clipboardMarkdown)[\s\S]*?(?=^watch\(\n  \(\) => copied)/m)[0],
  {},
).outputText

test("the idle frame receives the loaded version's Markdown without an export request", async () => {
  const markdownOrigin = "https://drop.example"
  const file = "/f/11111111-1111-4111-8111-111111111111.png"
  const drop = ref({ id: "plan", version: 2, kind: "markdown", content: `# Earlier\n\n![Plan](${file}?raw)` })
  const expected = `# Earlier\n\n![Plan](${markdownOrigin}${file})`
  const messages = []
  const copies = []
  const requests = []
  const { sendMarkdown, copyMarkdown } = new Function(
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
