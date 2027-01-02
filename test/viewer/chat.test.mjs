import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { isEmoji } from "../../shared/emoji.ts"
import { chatItems, chatText, variantOf } from "../../app/utils/chat.ts"

const asker = { name: "Claude", agent: true }
const comment = (id, createdAt, extra = {}) => ({
  id,
  kind: "page",
  selector: "",
  n: 0,
  createdAt,
  mine: false,
  authorName: "Ana",
  authorImage: null,
  agent: null,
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

test("comments and replies come oldest first, a pin names its number and variant, and its replies are its thread", () => {
  const items = chatItems({
    comments: [
      comment("pin", 30, {
        kind: "text",
        selector: "#v-prism p",
        n: 1,
        replies: [comment("reply", 40, { mine: true }), comment("again", 50, { replyTo: "reply" })],
      }),
      comment("general", 10),
      comment("plain-pin", 20, { kind: "text", selector: "main p", n: 2 }),
    ],
    decisions: [],
    askedAt: 0,
    asker,
    owner: false,
    variants,
  })
  assert.deepEqual(
    items.map((item) => item.id),
    ["general", "plain-pin", "pin", "reply", "again"],
  )
  assert.equal(items[0].ref, undefined)
  assert.equal(items[1].ref.label, "Comment #2")
  assert.equal(items[2].ref.label, "Comment #1 · Prism")
  assert.deepEqual([items[2].quotes, items[3].quotes, items[4].quotes], [undefined, undefined, "reply"])
  assert.deepEqual(
    items.map((item) => item.thread),
    [undefined, undefined, undefined, "pin", "pin"],
  )
  assert.deepEqual(items[4].reply, { comment: "pin", message: "again" })
  assert.equal(items[3].mine, true)
})

test("replies to a message stay in the chat until someone starts its thread, and later ones go there", () => {
  const talk = (extra, replies) =>
    chatItems({
      comments: [comment("talk", 10, { ...extra, replies })],
      decisions: [],
      askedAt: 0,
      asker,
      owner: false,
    }).map((item) => [item.id, item.thread, item.quotes])
  const before = comment("before", 20)
  const after = comment("after", 40)
  assert.deepEqual(talk({}, [before, after]), [
    ["talk", undefined, undefined],
    ["before", undefined, "talk"],
    ["after", undefined, "talk"],
  ])
  assert.deepEqual(talk({ threadedAt: 30 }, [before, after]), [
    ["talk", undefined, undefined],
    ["before", undefined, "talk"],
    ["after", "talk", undefined],
  ])
  // Before the server's mark is back, the reply that starts the thread carries it.
  assert.deepEqual(talk({}, [before, comment("first", 30, { replyTo: "talk" }), after]).slice(1), [
    ["before", undefined, "talk"],
    ["first", "talk", undefined],
    ["after", "talk", undefined],
  ])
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

const question = (extra) => ({ id: "d1", question: "Which theme?", options, pick: null, thread: [], ...extra })
const chat = (decision) =>
  chatItems({ comments: [comment("later", 60)], decisions: [question(decision)], askedAt: 20, asker, owner: true })

test("the poll shows the picked option, so only words the thread lacks become a message", () => {
  assert.deepEqual(
    chat({ decide: true, pick: pick() }).map((item) => item.id),
    ["question:d1", "later"],
  )
  const [asked, words] = chat({ decide: true, pick: pick({ text: "brighter" }) })
  assert.deepEqual([asked.from, asked.index], [asker, 0])
  assert.deepEqual([words.body, words.mine, words.quotes], ["brighter", true, "question:d1"])
  const message = { id: "m1", at: 50, by: "Maxi", agent: null, body: "brighter", mine: true }
  assert.deepEqual(
    chat({ pick: pick({ text: "brighter" }), thread: [message] }).map((item) => [item.id, item.quotes]),
    [
      ["question:d1", undefined],
      ["m1", "question:d1"],
      ["later", undefined],
    ],
  )
})

test("what your agent wrote for you is the agent's message, with its quick replies", () => {
  const [item] = chatItems({
    comments: [comment("Ship it?", 10, { mine: true, agent: { name: "Claude" }, quickReplies: ["👍"] })],
    decisions: [],
    askedAt: 0,
    asker,
    owner: true,
  })
  assert.deepEqual([item.mine, item.from, item.quickReplies], [false, { name: "Claude", agent: true }, ["👍"]])
  assert.equal(chatText(item), "Ship it?")
})

test("only a message made of emoji alone is shown big", () => {
  assert.deepEqual(["👍", "👨‍👩‍👧🇪🇸❤️", "👍 ok", "5", ""].map(isEmoji), [true, true, false, false, false])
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
    asker,
    owner: false,
  })
  assert.deepEqual(
    items.map((item) => [item.kind, item.index, Boolean(item.reply)]),
    [
      ["question", undefined, false],
      ["message", undefined, false],
      ["question", 0, true],
    ],
  )
  assert.equal(items[0].question, "Which theme?")
  assert.equal(items[1].body, "Light")
})

test("a message carries the names it mentions, with the username someone typed in an older one", () => {
  const people = [{ id: "marta", name: "Marta Ruiz", username: "marta", image: null }]
  const [stored, older] = chatItems({
    comments: [
      comment("Hi @Marta", 10, { mentions: ["marta"], mentionNames: { marta: "Marta" }, people }),
      comment("Hi @marta", 20, { mentions: ["marta"], people }),
    ],
    decisions: [],
    askedAt: 0,
    asker,
    owner: true,
  })
  assert.deepEqual(
    stored.mentioned.map(({ name }) => name),
    ["Marta", "marta"],
  )
  assert.deepEqual(
    older.mentioned.map(({ name }) => name),
    ["Marta Ruiz", "marta"],
  )
})
