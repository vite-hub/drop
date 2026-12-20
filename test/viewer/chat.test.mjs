import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { chatItems, variantOf } from "../../app/utils/chat.ts"

const comment = (id, createdAt, extra = {}) => ({
  id,
  kind: "page",
  selector: "",
  n: 0,
  createdAt,
  mine: false,
  authorName: "Ana",
  body: id,
  attachments: [],
  replies: [],
  ...extra,
})

const variants = [
  { id: "v-prism", label: "Prism" },
  { id: "v-prism-dark", label: "Prism dark" },
]

test("a pin inside a variant names that variant, and only a whole id matches", () => {
  assert.equal(variantOf("#v-prism > h1", variants)?.label, "Prism")
  assert.equal(variantOf("#v-prism-dark .card", variants)?.label, "Prism dark")
  assert.equal(variantOf("#v-prismatic", variants), undefined)
  assert.equal(variantOf("main p", variants), undefined)
})

test("comments and replies come oldest first, and pins keep a label with their number and variant", () => {
  const items = chatItems({
    comments: [
      comment("pin", 30, {
        kind: "text",
        selector: "#v-prism p",
        n: 1,
        replies: [comment("reply", 40, { mine: true })],
      }),
      comment("general", 10),
      comment("plain-pin", 20, { kind: "text", selector: "main p", n: 2 }),
    ],
    decisions: [],
    askedAt: 0,
    owner: false,
    variants,
  })
  assert.deepEqual(
    items.map((item) => item.id),
    ["general", "plain-pin", "pin", "reply"],
  )
  assert.equal(items[0].ref, undefined)
  assert.equal(items[1].ref.label, "Comment #2")
  assert.equal(items[2].ref.label, "Comment #1 · Prism")
  assert.equal(items[3].ref.label, "Comment #1 · Prism")
  assert.equal(items[3].mine, true)
})

const options = [{ title: "Dark" }, { title: "Light" }]
const pick = (extra = {}) => ({
  id: "p1",
  at: 50,
  by: "Maxi",
  question: "Which theme?",
  choices: [{ option: 1, title: "Light" }],
  ...extra,
})

test("the answer is its own message right below the question, and the question shows the picked option", () => {
  const items = chatItems({
    comments: [comment("later", 60)],
    decisions: [
      { id: "d1", question: "Which theme?", options, decide: true, pick: pick({ text: "brighter" }), thread: [] },
    ],
    askedAt: 20,
    owner: true,
  })
  assert.deepEqual(
    items.map((item) => item.id),
    ["question:d1", "answer:p1:50", "later"],
  )
  assert.deepEqual(items[0].picked, [1])
  assert.equal(items[0].index, 0)
  assert.equal(items[1].body, "Light\nbrighter")
  assert.equal(items[1].mine, true)
})

test("a question answered before it changed shows as replaced, above the new one that waits for an answer", () => {
  const items = chatItems({
    comments: [],
    decisions: [
      {
        id: "d1",
        question: "Which palette?",
        options,
        pick: pick({ at: 15, beforeEdit: true }),
        thread: [],
      },
    ],
    askedAt: 20,
    owner: false,
  })
  assert.deepEqual(
    items.map((item) => [item.kind, item.replaced ?? false]),
    [
      ["question", true],
      ["message", false],
      ["question", false],
    ],
  )
  assert.equal(items[0].question, "Which theme?")
  assert.equal(items[0].index, undefined)
  assert.deepEqual(items[2].picked, [])
})
