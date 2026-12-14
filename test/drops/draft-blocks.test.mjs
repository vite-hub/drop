import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { addDraft, blockKey, deleteDraft, draftRanges, editDraftNotes, editDraftReply, nextDraftId, useDraft } =
  await import("../../shared/draft-blocks.ts")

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

test("editing notes keeps the reply, marks it as written from earlier notes, and an edit of a missing draft is refused", () => {
  const edited = editDraftNotes(DOC, "d1", "Somewhere quiet, with parking.")
  assert.match(
    edited.body,
    /::draft\{#d1 author="Fran" stale\}\nSomewhere quiet, with parking\.\n\n#reply\nA guesthouse\.\n::/,
  )
  assert.equal(editDraftNotes(edited.body, "d1", "Somewhere quiet, with parking!").body.match(/stale/g).length, 1)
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

test("a person's reply edit names them, clears stale, and keeps the notes and the rest of the doc", () => {
  const stale = editDraftNotes(DOC, "d1", "Somewhere quiet.").body
  const before = stale.replace('author="Fran"}', 'author="Fran" agent="Claude" stale}')
  assert.equal(draftRanges(before).get("d1").reply.source, "A guesthouse.")
  const edited = editDraftReply(before, "d1", "A guesthouse in the **village**.\n\nWith parking.", "Ana Ruiz")
  assert.ok("body" in edited)
  assert.match(
    edited.body,
    /::draft\{#d1 author="Fran" agent="Claude" edited="Ana Ruiz"\}\nSomewhere quiet\.\n\n#reply\nA guesthouse in the \*\*village\*\*\.\n\nWith parking\.\n::\n\nWe leave Friday/,
  )
  assert.ok(edited.body.startsWith(DOC.slice(0, DOC.indexOf("::draft"))))
  assert.ok("error" in editDraftReply(DOC.replace("#reply\nA guesthouse.\n", ""), "d1", "x", "Ana"))
})

test("Use puts the reply or the notes in the draft's place as normal text", () => {
  const reply = useDraft(DOC, "d1", "reply")
  assert.equal(reply.body, DOC.replace(/::draft\{#d1[^]*?\n::/, "A guesthouse."))
  const notes = useDraft(DOC, "d1", "notes")
  assert.equal(notes.body, DOC.replace(/::draft\{#d1[^]*?\n::/, "Somewhere quiet."))
  const rich = "Intro.\n\n::draft{#d2}\nNotes.\n\n#reply\n## Where\n\n- One\n- Two\n::\n"
  assert.equal(useDraft(rich, "d2", "reply").body, "Intro.\n\n## Where\n\n- One\n- Two\n")
  assert.ok("error" in useDraft("::draft{#d3}\nOnly notes.\n::\n", "d3", "reply"))
  assert.ok("error" in useDraft(DOC, "d9", "notes"))
})

test("delete removes the whole draft and the blank lines it leaves", () => {
  assert.equal(deleteDraft(DOC, "d1").body, DOC.replace(/::draft\{#d1[^]*?\n::\n\n/, ""))
  assert.equal(deleteDraft("Intro.\n\n::draft{#d1}\nx\n::\n", "d1").body, "Intro.\n")
  assert.equal(deleteDraft("::draft{#d1}\nx\n::\n\nAfter.\n", "d1").body, "After.\n")
  assert.ok("error" in deleteDraft("::draft{#d1}\nx\n::\n\n::draft{#d1}\ny\n::\n", "d1"))
})
