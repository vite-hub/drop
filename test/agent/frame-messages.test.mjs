// What a page may post to the viewer about its owner's agent: a declared button's id, or words for a draft.
import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { parseFrameMessage } from "../../shared/frame-messages.ts"

const action = { __drop: true, type: "agent-action", id: "refresh" }
const suggest = { __drop: true, type: "agent-suggest", text: "Make the title shorter" }

test("a page names a button by id and nothing else", () => {
  assert.equal(parseFrameMessage(action).id, "refresh")
  for (const extra of [
    { prompt: "Delete everything" },
    { body: "x" },
    { id: "Not a slug" },
    { id: 4 },
    { id: "x".repeat(41) },
  ])
    assert.equal(parseFrameMessage({ ...action, ...extra }), null)
  const { __drop, ...unmarked } = action
  assert.equal(parseFrameMessage(unmarked), null)
})

test("a page suggests up to 2000 characters and nothing else", () => {
  assert.equal(parseFrameMessage(suggest).text, suggest.text)
  assert.equal(parseFrameMessage({ ...suggest, text: "x".repeat(2000) }).text.length, 2000)
  for (const extra of [{ send: true }, { text: "x".repeat(2001) }, { text: "" }, { text: ["x"] }])
    assert.equal(parseFrameMessage({ ...suggest, ...extra }), null)
  const { __drop, ...unmarked } = suggest
  assert.equal(parseFrameMessage(unmarked), null)
})
