import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { addDraft, blockKey, editDraftNotes, nextDraftId } = await import("../../shared/draft-blocks.ts")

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

test("an unknown paragraph is refused unless the block count lets the index decide", () => {
  assert.ok("error" in addDraft(DOC, block("Not in the doc"), "x", "Fran"))
  const byIndex = addDraft("One.\n\nTwo.\n", { kind: "block", key: "zzz", nth: 0, index: 0, count: 2 }, "x", "F")
  assert.equal(byIndex.body, 'One.\n\n::draft{#d1 author="F"}\nx\n::\n\nTwo.\n')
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
