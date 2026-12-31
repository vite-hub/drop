import assert from "node:assert/strict"
import { getSchema } from "@tiptap/core"
import { EditorState } from "@tiptap/pm/state"
import { startUploads, uploadKey, uploadPlugin } from "comark-ui/editor"
import { test, vi } from "vite-plus/test"

const { liveEditor } = await import("../../server/utils/live-editor.ts")
const { parseMarkdown } = await import("../../server/utils/markdown-document.ts")

// What a reader sees: Drop's own parse, without source positions.
const page = async (markdown) =>
  JSON.stringify((await parseMarkdown(markdown)).nodes, (key, value) => (key === "position" ? undefined : value))
const save = async (body) => liveEditor.toMarkdown(await liveEditor.fromMarkdown(body))

const report = `A note on the harbour. :cite[Diary, 1665]{href="https://example.com/diary"} Prices ran [min–max] by week.

See https://example.com/ledger for the ledger.[^1]

::chart{type="stacked" title="Barrels by week"}
| week | ale | wine |
| --- | --: | --: |
| 1 | 4 | 2 |
| 2 | 6 | 1 |

:::annotation{at="2" mark="circle"}
The fleet came in.
:::
::

::steps
### Count
Count the barrels.

### Record
Write it {++down++} in the ledger.
::

::details{summary="Sources"}
- The diary
::

[^1]: Kept at the office.
`

test("the live editor opens a doc with components, footnotes and suggested edits, and a save keeps what readers see", async () => {
  assert.deepEqual(await liveEditor.verify(report), { writable: true, canonical: await save(report) })
  const saved = await save(report)
  assert.equal(await page(saved), await page(report))
  assert.equal(await save(saved), saved)
})

// The plain-Markdown editor before wrote a bare URL as `[url](url)`, a chip with the URL as its text, and escaped
// `[min–max]` to `\\[min–max\\]`, a display formula.
test("a bare URL stays the same link and a bracketed span stays a span", async () => {
  const body = "See https://example.com/ledger, and prices ran [min–max] by week.\n"
  assert.equal(await page(await save(body)), await page(body))
  assert.match(await save(body), /\[min–max\]/)
})

// The editor reads TeX as text, so `}{2}` reads as attributes and a save would drop it.
test("a doc a save would change opens read-only", async () => {
  const body = "Each pair shares one roll:\n\n$$\n\\frac{n(n-1)}{2}\n$$\n"
  assert.equal((await liveEditor.verify(body)).writable, false)
})

test("the upload placeholder stays pending until the image is inserted or the upload fails", async () => {
  const upload = Promise.withResolvers()
  const failure = Promise.withResolvers()
  const image = new File(["image"], "chart.png", { type: "image/png" })
  const broken = new File(["image"], "broken.png", { type: "image/png" })
  const options = { accept: () => true, upload: (file) => (file === image ? upload.promise : failure.promise) }
  const view = {
    state: EditorState.create({ schema: getSchema(liveEditor.extensions()), plugins: [uploadPlugin(options)] }),
    dispatch(transaction) {
      this.state = this.state.apply(transaction)
    },
  }
  const pending = () => uploadKey.getState(view.state).find().length
  const [imageDone, failedDone] = startUploads(view, [image, broken], 1, options)
  assert.equal(pending(), 2)
  upload.resolve("/f/chart.png")
  await imageDone
  assert.equal(pending(), 1)
  assert.equal(view.state.doc.firstChild.firstChild.attrs.src, "/f/chart.png")
  failure.reject(new Error("Upload failed"))
  await failedDone
  assert.equal(pending(), 0)
  assert.equal(view.state.doc.firstChild.childCount, 1)
})

test("a click in the second matching paragraph edits that occurrence and reopens with Comark intact", async () => {
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const schema = getSchema(liveEditor.extensions())
  const source = "The **harbour**.\n\nArrival\n\nThe **harbour**.\n"
  const state = EditorState.create({ schema, doc: schema.nodeFromJSON(await liveEditor.fromMarkdown(source)) })
  const blocks = [
    ["p", "The harbour."],
    ["p", "Arrival"],
    ["p", "The harbour."],
  ]
  const pos = editorPosition(state.doc, { blocks, index: 2, offset: 4 }, state.doc)
  assert.equal(typeof pos, "number")
  const edited = state.tr.insertText("old ", pos).doc
  const saved = await liveEditor.toMarkdown(edited.toJSON())
  assert.equal(await save(saved), saved)
  assert.equal(await page(saved), await page(source.replace(/The \*\*harbour\*\*\.\n$/, "The old **harbour**.\n")))
})

test("a bare table cell and a hard break occupy their own reader positions", async () => {
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const schema = getSchema(liveEditor.extensions())
  const source = "| Status |\n| --- |\n| Pending |\n\nPending\n\nHere  \nNow\n"
  const doc = schema.nodeFromJSON(await liveEditor.fromMarkdown(source))
  const blocks = [
    ["th/p", "Status"],
    ["td/p", "Pending"],
    ["p", "Pending"],
    ["p", "Here\nNow"],
  ]
  const point = { blocks, index: 2, offset: 0 }
  const start = editorPosition(doc, point, doc)
  assert.equal(doc.resolve(start).parent, doc.child(1))
  const line = editorPosition(doc, { blocks, index: 3, offset: 5 }, doc)
  assert.equal(doc.resolve(line).nodeAfter.text, "Now")
  const saved = schema.nodeFromJSON(await liveEditor.fromMarkdown(source.replace("\nPending\n", "\nUpdated\n")))
  assert.equal(editorPosition(saved, point, doc), undefined)
  assert.equal(editorPosition(saved, { ...point, index: 1 }, doc), undefined)
})

test("a unique paragraph moved in a saved draft cannot receive buffered typing", async () => {
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const schema = getSchema(liveEditor.extensions())
  const published = schema.nodeFromJSON(await liveEditor.fromMarkdown("First stop.\n\nSecond stop."))
  const draft = schema.nodeFromJSON(await liveEditor.fromMarkdown("Meet at noon.\n\nFirst stop."))
  const blocks = [
    ["p", "First stop."],
    ["p", "Second stop."],
  ]
  assert.equal(editorPosition(draft, { blocks, index: 0, offset: 0 }, published), undefined)
})

test("an unrelated image does not prevent typing in a unique paragraph", async () => {
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const schema = getSchema(liveEditor.extensions())
  const doc = schema.nodeFromJSON(await liveEditor.fromMarkdown("![Map](map.png)\n\nSecond stop."))
  const point = {
    blocks: [
      ["p", ""],
      ["p", "Second stop."],
    ],
    index: 1,
    offset: 7,
  }
  const pos = editorPosition(doc, point, doc)
  assert.equal(typeof pos, "number")
  assert.equal(doc.resolve(pos).nodeAfter.text, "stop.")
  assert.equal(editorPosition(doc, { ...point, index: 0, offset: 0 }, doc), undefined)
})

test("a draft with the same number of matches can still have changed the clicked block", async () => {
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const schema = getSchema(liveEditor.extensions())
  const published = schema.nodeFromJSON(await liveEditor.fromMarkdown("Pending\n\nPending\n\nUpdated\n"))
  const draft = schema.nodeFromJSON(await liveEditor.fromMarkdown("Pending\n\nUpdated\n\nPending\n"))
  const point = {
    blocks: [
      ["p", "Pending"],
      ["p", "Pending"],
      ["p", "Updated"],
    ],
    index: 1,
    offset: 0,
  }
  assert.equal(published.resolve(editorPosition(published, point, published)).index(0), 1)
  assert.equal(editorPosition(draft, point, published), undefined)
  const differentKind = schema.nodeFromJSON(await liveEditor.fromMarkdown("Pending\n\n> Pending\n\nUpdated\n"))
  assert.equal(editorPosition(differentKind, point, published), undefined)
})

test("restoring a repeated paragraph scans siblings only a linear number of times", async () => {
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const schema = getSchema(liveEditor.extensions())
  const blocks = Array.from({ length: 128 }, () => ["p", "Pending"])
  const doc = schema.nodeFromJSON(await liveEditor.fromMarkdown("Pending\n\n".repeat(blocks.length)))
  const read = vi.spyOn(doc.content, "child")
  const point = { blocks, index: blocks.length - 1, offset: 3 }
  const pos = editorPosition(doc, point, doc)
  assert.equal(pos, doc.content.size - doc.lastChild.nodeSize + 4)
  assert.ok(read.mock.calls.length < 4 * blocks.length, `read siblings ${read.mock.calls.length} times`)
  blocks[0] = ["blockquote/p", "Pending"]
  assert.equal(editorPosition(doc, point, doc), undefined)
})
