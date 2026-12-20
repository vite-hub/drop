import assert from "node:assert/strict"
import { getSchema } from "@tiptap/core"
import { StarterKit } from "@tiptap/starter-kit"
import { EditorState, TextSelection } from "@tiptap/pm/state"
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
