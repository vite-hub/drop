import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { addDraft, blockKey, draftRanges, editDraftNotes, nextDraftId } = await import("../../shared/draft-blocks.ts")

const DOC = `# Weekend trip

We leave **Friday** after work, see [the map](https://example.com/map).

- Towels
- Sunscreen

\`\`\`sh
echo "a"

echo "b"
\`\`\`

::draft{#d1 author="Fran"}
Somewhere quiet.

#reply
A guesthouse.
::

We leave Friday after work, see the map.
`

const block = (text, nth = 0, index = 0, count = 1) => ({ kind: "block", key: blockKey(text), nth, index, count })

test("a draft lands under the paragraph its rendered text names, with the next free id and its author", () => {
  const added = addDraft(DOC, block("We leave Friday after work, see the map."), "Where do we park?", 'Fran "G"')
  assert.equal(added.id, "d2")
  assert.match(
    added.body,
    /see \[the map\]\(https:\/\/example\.com\/map\)\.\n\n::draft\{#d2 author="Fran G"\}\nWhere do we park\?\n::\n\n- Towels/,
  )
})

test("the same words twice pick the occurrence the reader clicked", () => {
  const added = addDraft(DOC, block("We leave Friday after work, see the map.", 1), "Second.", "Fran")
  assert.ok(added.body.endsWith('see the map.\n\n::draft{#d2 author="Fran"}\nSecond.\n::\n'))
})

test("a code block with blank lines and a list count as one block each", () => {
  const afterCode = addDraft(DOC, block('echo "a" echo "b"'), "Explain.", "Fran")
  assert.match(afterCode.body, /echo "b"\n```\n\n::draft\{#d2/)
  const afterList = addDraft(DOC, block("Towels Sunscreen"), "More.", "Fran")
  assert.match(afterList.body, /- Sunscreen\n\n::draft\{#d2/)
})

test("a draft can go under another draft, and lines that would end the block are escaped", () => {
  const added = addDraft(DOC, { kind: "draft", id: "d1" }, "one\n::\n#reply\ntwo", "Fran")
  assert.match(added.body, /A guesthouse\.\n::\n\n::draft\{#d2 author="Fran"\}\none\n\\::\n\\#reply\ntwo\n::/)
})

test("an unknown paragraph is refused even when counts agree", () => {
  assert.ok("error" in addDraft(DOC, block("Not in the doc"), "x", "Fran"))
  const byIndex = addDraft("One.\n\nTwo.\n", { kind: "block", key: "zzz", nth: 0, index: 0, count: 2 }, "x", "F")
  assert.ok("error" in byIndex)
})

test("exact paragraphs win over joined text and split from adjacent headings", () => {
  for (const [body, key, index] of [
    ["Alpha\n\nBeta\n\nAlphabeta.", "Alphabeta.", 2],
    ["# Trip\nLeave Friday.", "Leave Friday.", 1],
  ]) {
    const added = addDraft(body, block(key, 0, index, index + 1), "x", "")
    assert.equal(added.body, `${body}\n\n::draft{#d1}\nx\n::`)
  }
})

test("indented markers stay in notes", () => {
  const added = addDraft("One", block("One"), "A\n  ::\n  #reply\nB", "")
  assert.equal(added.body, "One\n\n::draft{#d1}\nA\n  \\::\n  \\#reply\nB\n::")
})

test("editing notes keeps the reply, and an edit of a missing draft is refused", () => {
  const edited = editDraftNotes(DOC, "d1", "Somewhere quiet, with parking.")
  assert.match(
    edited.body,
    /::draft\{#d1 author="Fran"\}\nSomewhere quiet, with parking\.\n\n#reply\nA guesthouse\.\n::/,
  )
  assert.ok("error" in editDraftNotes(DOC, "d9", "x"))
  assert.equal(nextDraftId("::draft{#d1}\nx\n::\n\n::draft{#d3}\ny\n::"), "d2")
})

test("notes written in the editor keep their paragraphs, lists and links, and edit again as written", () => {
  const notes = "Somewhere **quiet**, near [the map](https://example.com/map).\n\n- Parking\n- A kitchen"
  const added = addDraft(DOC, block("We leave Friday after work, see the map."), notes, "Fran")
  assert.ok("body" in added)
  assert.match(
    added.body,
    /::draft\{#d2 author="Fran"\}\nSomewhere \*\*quiet\*\*, near \[the map\]\(https:\/\/example\.com\/map\)\.\n\n- Parking\n- A kitchen\n::/,
  )
  const edited = editDraftNotes(added.body, "d2", `${notes}\n\nAsk the host about the second car.`)
  assert.ok("body" in edited)
  assert.match(edited.body, /- A kitchen\n\nAsk the host about the second car\.\n::/)
  assert.match(edited.body, /#reply\nA guesthouse\./)
})

test("a code block in the notes keeps its text and edits again in place", () => {
  const notes = "Try this:\n\n```md\n::draft{#x}\n#reply\n::\n```\n\n::not a block"
  const added = addDraft(DOC, block("We leave Friday after work, see the map."), notes, "Fran")
  assert.ok("body" in added)
  assert.match(added.body, /```md\n::draft\{#x\}\n#reply\n::\n```\n\n\\::not a block\n::/)
  const range = draftRanges(added.body).get("d2")
  assert.equal(range?.source, notes.replace("::not a block", "\\::not a block"))
  const edited = editDraftNotes(added.body, "d2", `${notes}\n\nMore.`)
  assert.ok("body" in edited)
  assert.match(edited.body, /\\::not a block\n\nMore\.\n::/)
  assert.equal(draftRanges("::draft{#d1}\n```\nopen fence\n::\n").get("d1"), undefined)
})
