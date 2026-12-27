import assert from "node:assert/strict"
import { getSchema } from "@tiptap/core"
import { StarterKit } from "@tiptap/starter-kit"
import { EditorState, TextSelection } from "@tiptap/pm/state"
import { Decoration } from "@tiptap/pm/view"
import { test, vi } from "vite-plus/test"
import { loadHighlighter } from "../../shared/highlighter.ts"

const { CodeHighlight, decorate, prepareLanguage } = await import("../../app/utils/code-highlight.ts")

const schema = getSchema([StarterKit])
const BLOCKS = 30
const doc = () =>
  schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "intro" }] },
      ...Array.from({ length: BLOCKS }, (_, i) => ({
        type: "codeBlock",
        attrs: { language: "js" },
        content: [{ type: "text", text: `const value${i} = ${i} // block ${i}` }],
      })),
    ],
  })

const shown = (set, node) =>
  set
    .find(0, node.content.size)
    .map((d) => ({ from: d.from, to: d.to, ...d.type.attrs }))
    .sort((a, b) => a.from - b.from || a.to - b.to)

const firstCodeBlock = (state) => {
  let found
  state.doc.descendants((node, pos) => {
    if (!found && node.type.name === "codeBlock") found = pos
  })
  return found
}

test("only the code blocks a transaction touches are tokenised again, and the decorations match a full pass", async () => {
  const { shiki } = await loadHighlighter("js", ["github-light", "github-dark"])
  await prepareLanguage("javascript")
  const spy = vi.spyOn(shiki, "codeToTokens")

  let state = EditorState.create({ doc: doc() })
  const fresh = (d) => {
    // A new document of equal text has new nodes, so nothing is cached: the full re-decorate.
    return shown(decorate(schema.nodeFromJSON(d.toJSON())), d)
  }
  const check = () => assert.deepEqual(shown(decorate(state.doc), state.doc), fresh(state.doc))

  assert.ok(decorate(state.doc))
  assert.equal(spy.mock.calls.length, BLOCKS, "first render highlights every block")
  spy.mockClear()
  check()
  assert.equal(spy.mock.calls.length, BLOCKS, "the reference pass tokenises every block")

  spy.mockClear()
  state = state.apply(state.tr.insertText(" more", 3))
  decorate(state.doc)
  assert.equal(spy.mock.calls.length, 0, "typing in a paragraph tokenises nothing")

  spy.mockClear()
  state = state.apply(state.tr.insert(1, schema.nodes.paragraph.create(null, schema.text("a line above"))))
  decorate(state.doc)
  assert.equal(spy.mock.calls.length, 0, "inserting a line above shifts offsets only")

  spy.mockClear()
  const at = firstCodeBlock(state) + 1
  state = state.apply(state.tr.insertText("let ", at))
  decorate(state.doc)
  assert.equal(spy.mock.calls.length, 1, "editing one of 30 blocks tokenises one")

  spy.mockClear()
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)))
  state = state.apply(state.tr.insertText("x", 2))
  decorate(state.doc)
  assert.equal(spy.mock.calls.length, 0)

  spy.mockRestore()
  check()
})

test("typing and deleting in prose shifts existing colors without rebuilding code decorations", async () => {
  await prepareLanguage("javascript")
  const [plugin] = CodeHighlight.config.addProseMirrorPlugins()
  let state = EditorState.create({ doc: doc(), plugins: [plugin] })
  const check = () => assert.deepEqual(shown(plugin.getState(state), state.doc), shown(decorate(state.doc), state.doc))
  assert.ok(plugin.getState(state).find().length)

  const inline = vi.spyOn(Decoration, "inline")
  try {
    state = state.apply(state.tr.insertText(" more", 3))
    state = state.apply(state.tr.delete(2, 4))
    assert.equal(inline.mock.calls.length, 0)
  } finally {
    inline.mockRestore()
  }
  check()

  state = state.apply(state.tr.insertText("let ", firstCodeBlock(state) + 1))
  check()
  const block = schema.nodes.codeBlock.create({ language: "js" }, schema.text("return 42"))
  state = state.apply(state.tr.insert(2, block))
  check()
})

test("the editor checks for new code languages on edits but not on cursor moves", async () => {
  await prepareLanguage("javascript")
  const [plugin] = CodeHighlight.config.addProseMirrorPlugins()
  const view = { state: EditorState.create({ doc: doc() }) }
  const initial = view.state
  const scans = vi.spyOn(initial.doc, "descendants")
  const listener = plugin.spec.view(view)
  assert.equal(scans.mock.calls.length, 1)

  view.state = initial.apply(initial.tr.setSelection(TextSelection.create(initial.doc, 3)))
  listener.update(view, initial)
  assert.equal(scans.mock.calls.length, 1)
  scans.mockRestore()

  const previous = view.state
  view.state = previous.apply(previous.tr.insertText("a"))
  const edits = vi.spyOn(view.state.doc, "descendants")
  listener.update(view, previous)
  assert.equal(edits.mock.calls.length, 1)
  edits.mockRestore()
})

test("switching documents while a language loads highlights the new editor", async () => {
  const block = schema.nodes.codeBlock.create({ language: "python" }, schema.text("return 42"))
  const document = schema.nodes.doc.create(null, [block, block])
  const [plugin] = CodeHighlight.config.addProseMirrorPlugins()
  const open = () => {
    const view = { state: EditorState.create({ doc: document, plugins: [plugin] }), dispatch: vi.fn() }
    plugin.spec.view(view)
    return view
  }
  const first = open()
  first.isDestroyed = true
  const next = open()
  await prepareLanguage("python")
  assert.equal(first.dispatch.mock.calls.length, 0)
  assert.equal(next.dispatch.mock.calls.length, 1)
  const updated = next.state.apply(next.dispatch.mock.calls[0][0])
  assert.ok(plugin.getState(updated).find().length)
})

test("a failed language load can be retried on the next edit", async () => {
  const { shiki } = await loadHighlighter("js", ["github-light", "github-dark"])
  const load = vi.spyOn(shiki, "loadLanguage").mockRejectedValueOnce(new Error("offline"))
  vi.stubGlobal("reportClientError", vi.fn())
  try {
    const block = schema.nodes.codeBlock.create({ language: "sql" }, schema.text("SELECT 1"))
    const initial = EditorState.create({ doc: schema.nodes.doc.create(null, block) })
    const [plugin] = CodeHighlight.config.addProseMirrorPlugins()
    const view = { state: initial, dispatch: vi.fn() }
    const listener = plugin.spec.view(view)
    await prepareLanguage("sql")
    assert.equal(view.dispatch.mock.calls.length, 0)
    view.state = initial.apply(initial.tr.insertText("0", 9))
    listener.update(view, initial)
    await prepareLanguage("sql")
    assert.equal(load.mock.calls.length, 2)
    assert.equal(view.dispatch.mock.calls.length, 1)
  } finally {
    load.mockRestore()
    vi.unstubAllGlobals()
  }
})

test("typing in multiline code resumes both themes at a complete line and invalidates earlier edits", async () => {
  await prepareLanguage("javascript")
  const { shiki } = await loadHighlighter("js", ["github-light", "github-dark"])
  const [plugin] = CodeHighlight.config.addProseMirrorPlugins()
  const block = schema.node(
    "codeBlock",
    { language: "js" },
    schema.text("const a = 1\r\n/* 🦊\ncomment\n*/ const b = 2"),
  )
  let state = EditorState.create({ doc: schema.node("doc", null, [block, block]), plugins: [plugin] })
  const edit = (text, offset, remove = 0) => {
    const pos = state.doc.firstChild.nodeSize + 1 + offset
    state = state.apply(state.tr.insertText(text, pos, pos + remove))
    const fresh = schema.nodeFromJSON(state.doc.toJSON())
    assert.deepEqual(shown(plugin.getState(state), state.doc), shown(decorate(fresh), fresh))
  }
  const cursor = block.textContent.indexOf("comment")
  edit("a", cursor)
  const spy = vi.spyOn(shiki, "codeToTokens")
  try {
    edit("b", cursor + 1)
    assert.equal(spy.mock.calls[0][0], "abcomment\n*/ const b = 2")
  } finally {
    spy.mockRestore()
  }
  edit("*/\n", cursor)
  edit("`", block.textContent.indexOf("/*"), 2)
  edit("`", cursor)
  edit("", 0, cursor)
  edit("\n", 0)
  edit("x", 0)
})
