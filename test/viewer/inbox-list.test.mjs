import assert from "node:assert/strict"
import { test, vi } from "vite-plus/test"
import { inboxDropPreview } from "../../app/components/viewer/question-markdown.ts"
import { inboxSnoozeOptions } from "../../app/utils/inbox-snooze.ts"
import {
  conversationNeedsRefresh,
  followable,
  inboxDayLabel,
  inboxDropTarget,
  inboxGroups,
  inboxPreview,
  inboxPreviewBodies,
  inboxQuery,
  inboxRowUpdates,
  inboxSource,
  inboxSwipeBodies,
  inboxTrail,
  inboxThread,
  phoneBar,
} from "../../app/utils/inbox.ts"

const author = { id: "dani", name: "Dani" }
let serial = 0
const item = (extra = {}) => ({
  id: `i${++serial}`,
  kind: "comment",
  createdAt: 1_000 - serial,
  read: false,
  author,
  subject: "Comment",
  body: "Looks good",
  ...extra,
})
const drop = (id, title = id, url = `/d/${id}/${title}`) => ({ id, title, url })

test("Inbox rows omit repeated titles and generated subjects but keep a distinct message", () => {
  const card = item({ kind: "task", drop: drop("a", "Plan review"), body: "Plan  review\n" })
  assert.deepEqual(inboxPreview(card), { title: "Plan review", excerpt: "" })
  const body = "Here is the revised plan. ".repeat(5)
  const message = item({ conversationId: "c", subject: body.slice(0, 80), body })
  assert.equal(inboxPreview(message).excerpt, "")
  assert.deepEqual(inboxPreview({ ...message, subject: "Plan" }), { title: "Plan", excerpt: body })
  assert.equal(inboxPreview(item({ drop: drop("a", "Plan review") })).excerpt, "Looks good")
})

test("only explicit queue sources select a project mark or look up an X handle", () => {
  const task = (subject) => inboxSource(item({ kind: "task", subject }), author.id)
  assert.equal(task("Q-42 · ViteHub Auth: sign in").project, "ViteHub")
  assert.equal(task("X: @_somebody (topic)").handle, "_somebody")
  assert.equal(task("X: @name.example").handle, undefined)
  assert.equal(task("Ask @somebody about X").handle, undefined)
  const subject = "X: @somebody"
  assert.equal(inboxSource(item({ kind: "message", subject }), author.id).handle, undefined)
  assert.equal(inboxSource(item({ kind: "task", subject }), "another-user").handle, undefined)
})

test("drop completion follows the active thread rather than the original Inbox row", () => {
  const first = item({ threadId: "first" })
  const otherDelivery = item({ threadId: "first" })
  const second = item({ threadId: "second" })
  const review = item({ kind: "review" })
  const loaded = [otherDelivery, first, second, review]
  assert.equal(inboxDropTarget(loaded, first, "first"), first)
  assert.equal(inboxDropTarget(loaded, first, "second"), second)
  assert.equal(inboxDropTarget([first, review], first, "second"), undefined)
  assert.equal(inboxDropTarget(loaded, first), undefined)
  assert.equal(inboxDropTarget(loaded, review), review)
  assert.equal(inboxDropTarget(loaded, review, "second"), second)
  assert.equal(inboxDropTarget(loaded, review, "unlisted"), undefined)
})

test("comments on one drop are a row per thread, so opening one never reads or finishes another", () => {
  const rows = inboxGroups([
    item({ drop: drop("a"), threadId: "t1" }),
    item({ drop: drop("a"), threadId: "t2", kind: "mention" }),
    item({ drop: drop("a"), threadId: "t1", kind: "reply" }),
    item({ drop: drop("a"), kind: "share" }),
  ])
  assert.deepEqual(
    rows.map((row) => row.items.length),
    [2, 1, 1],
  )
})

test("updates of one drop outside a thread collect into one entry, placed where the newest one is", () => {
  const items = [
    item({ drop: drop("a") }),
    item({ drop: drop("b") }),
    item({ drop: drop("a"), read: true }),
    item({ drop: drop("c") }),
  ]
  const groups = inboxGroups(items)
  assert.deepEqual(
    groups.map((group) => group.items.length),
    [2, 1, 1],
  )
  assert.equal(groups[0].head, items[0])
  assert.equal(groups[0].unread, 1)
})

test("a folder does not group its drops: each drop is a row, in the order of its newest update", () => {
  const folder = { id: "f", title: "Clients" }
  const items = [
    item({ folder, drop: drop("north") }),
    item({ folder, drop: drop("south"), read: true }),
    item({ folder, drop: drop("north"), read: true }),
    item({ folder, drop: drop("east") }),
  ]
  const rows = inboxGroups(items)
  assert.deepEqual(
    rows.map((row) => [row.head.drop.id, row.items.length, row.unread]),
    [
      ["north", 2, 1],
      ["south", 1, 0],
      ["east", 1, 1],
    ],
  )
  assert.equal("folder" in rows[0], false)
})

test("an older unread update keeps its row unread behind a read newer one", () => {
  const [row] = inboxGroups([item({ drop: drop("a"), read: true }), item({ drop: drop("a") })])
  assert.equal(row.unread, 1)
  assert.equal(row.items.length, 2)
})

test("Done or Snooze on a row with several updates covers all of them, read or not", () => {
  const updates = [item({ drop: drop("a") }), item({ drop: drop("a"), read: true }), item({ drop: drop("a") })]
  const [row] = inboxGroups([...updates, item({ drop: drop("b") })])
  assert.deepEqual(inboxRowUpdates(row.items), updates)
  const [talk] = inboxGroups([item({ conversationId: "cv" }), item({ conversationId: "cv" })])
  assert.equal(inboxRowUpdates(talk.items), undefined, "a conversation is loaded whole before it is finished")
})

test("the phone comment bar is only for a signed-in reader who can comment, and never over a tool that needs the pill", () => {
  const reader = { phone: true, canComment: true, signedIn: true, pillOnly: false }
  assert.equal(phoneBar(reader), true)
  for (const without of [{ canComment: false }, { signedIn: false }, { phone: false }, { pillOnly: true }])
    assert.equal(phoneBar({ ...reader, ...without }), false, JSON.stringify(without))
})

test("an item that leaves the list while it is open keeps its place between its neighbours", () => {
  const [a, b, c] = ["a", "b", "c"].map((id) => {
    const row = item({ drop: drop(id) })
    return { key: `drop:${id}`, row, items: [row] }
  })
  const before = [a, b, c]
  assert.deepEqual(inboxTrail([a, c], before, b.row.id, false), [a, b, c])
  assert.deepEqual(inboxTrail([c], before, b.row.id, true), [a, b, c], "a phone keeps the rows passed on the way")
  assert.deepEqual(inboxTrail([c], before, b.row.id, false), [b, c], "beside the list only the open row stays")
  assert.deepEqual(inboxTrail([a], [a, b], undefined, false), [a])
  const newer = { key: "drop:new", row: item({ drop: drop("new") }), items: [] }
  assert.deepEqual(inboxTrail([newer, a, c], before, b.row.id, true), [newer, a, b, c])
  const reply = item({ drop: drop("b"), kind: "reply" })
  assert.deepEqual(
    inboxTrail([a, { key: b.key, row: reply, items: [reply] }, c], before, b.row.id, true),
    [a, { ...b, items: [b.row, reply] }, c],
    "another update of the same drop is the same row",
  )
})

test("rows are headed Today, Yesterday, then the date", () => {
  const label = inboxDayLabel(new Date(2026, 5, 10, 9))
  assert.equal(label(new Date(2026, 5, 10, 0, 1).getTime()), "Today")
  assert.equal(label(new Date(2026, 5, 9, 23, 59).getTime()), "Yesterday")
  assert.match(label(new Date(2026, 5, 3, 12).getTime()), /3/)
  assert.doesNotMatch(label(new Date(2026, 5, 3, 12).getTime()), /2026/)
  assert.match(label(new Date(2025, 5, 3, 12).getTime()), /2025/)
})

test("older headings reuse one formatter per year style only within a list update", () => {
  const formatters = vi.spyOn(Intl, "DateTimeFormat")
  try {
    const now = new Date(2026, 0, 4)
    const label = inboxDayLabel(now)
    label(now.getTime())
    label(new Date(2026, 0, 3).getTime())
    assert.equal(formatters.mock.calls.length, 0)
    for (const year of [2026, 2025, 2024]) {
      for (const day of [1, 2]) {
        const date = new Date(year, 0, day)
        assert.equal(
          label(date.getTime()),
          date.toLocaleDateString(undefined, {
            weekday: "short",
            day: "numeric",
            month: "short",
            ...(year === 2026 ? {} : { year: "numeric" }),
          }),
        )
      }
    }
    assert.equal(formatters.mock.calls.length, 2)
    inboxDayLabel(now)(new Date(2026, 0, 1).getTime())
    assert.equal(formatters.mock.calls.length, 3)
  } finally {
    formatters.mockRestore()
  }
})

test("messages group by conversation, whatever they attach", () => {
  const items = [
    item({ kind: "message", conversationId: "c1", drop: drop("a") }),
    item({ kind: "message", conversationId: "c2" }),
    item({ kind: "message", conversationId: "c1" }),
  ]
  assert.deepEqual(
    inboxGroups(items).map((group) => group.items.length),
    [2, 1],
  )
})

test("a conversation refreshes when the feed holds a message it has not loaded", () => {
  const first = item({ kind: "message" })
  const reply = item({ kind: "message" })
  const loaded = [first, reply]
  assert.equal(conversationNeedsRefresh(loaded, [reply, { ...first, read: true }]), false)
  assert.equal(conversationNeedsRefresh(loaded, [item({ kind: "message" }), reply, first]), true)
})

test("opening an item reads its thread and conversation, and nothing else", () => {
  const items = [
    item({ threadId: "t1" }),
    item({ threadId: "t2" }),
    item({ threadId: "t1" }),
    item({ kind: "message", conversationId: "c" }),
    item({ kind: "message", conversationId: "c" }),
    item(),
  ]
  assert.deepEqual(
    inboxThread(items, items[0]).map((other) => other.id),
    [items[0].id, items[2].id],
  )
  assert.equal(inboxThread(items, items[3]).length, 2)
  assert.deepEqual(inboxThread(items, items[5]), [items[5]])
})

test("a comment opens the viewer on its exact thread", () => {
  assert.deepEqual(
    inboxQuery(item({ id: "x", drop: drop("a", "Plan", "/d/a/plan?comment=7&v=3&reply=r1"), comment: 7 })),
    {
      drop: "a",
      comment: "7",
      reply: "r1",
      v: "3",
      item: "x",
    },
  )
  assert.equal(inboxQuery(item({ drop: drop("a", "Plan", "/d/a/plan?comment=4") })).comment, "4")
  assert.equal(inboxQuery(item({ drop: drop("a") })).comment, undefined)
})

test("question mentions open and group by the specific question and version", () => {
  const question = (id, name, version) =>
    item({
      id,
      kind: "mention",
      question: name,
      drop: drop("a", "Plan", `/d/a/plan?v=${version}&question=${name}&reply=${id.slice(2)}`),
    })
  const head = question("p:1", "layout", 3)
  const next = question("p:2", "layout", 3)
  const items = [head, question("p:3", "theme", 3), question("p:4", "layout", 2), next]
  assert.deepEqual(inboxQuery(head), { drop: "a", question: "layout", reply: "1", v: "3", item: "p:1" })
  assert.equal(inboxGroups(items).length, 3)
  assert.deepEqual(inboxThread(items, head), [head, next])
})

test("a message opens its conversation, and an item with no drop selects only itself", () => {
  assert.deepEqual(inboxQuery(item({ id: "m", kind: "message", conversationId: "c9", drop: drop("a") })), {
    conversation: "c9",
    item: "m",
  })
  assert.deepEqual(inboxQuery(item({ id: "s", kind: "share" })), { item: "s" })
})

test("only shared, live folders can be followed", () => {
  const folder = { kind: "folder", share: "team", trashedAt: null }
  assert.equal(followable(folder), true)
  assert.equal(followable({ ...folder, share: "private" }), false)
  assert.equal(followable({ ...folder, trashedAt: 1 }), false)
  assert.equal(followable({ ...folder, kind: "markdown" }), false)
  assert.equal(followable({ ...folder, role: "notes-folder" }), false)
})

test("review notifications open the reviewed drop even with a conversation id", () => {
  const review = item({ kind: "review", conversationId: "self", drop: drop("a") })
  assert.deepEqual(inboxQuery(review), { item: review.id, drop: "a" })
})

test("each queued document has its own row beside comments from the same folder", () => {
  const folder = { id: "q", title: "Work" }
  const tasks = ["a", "b"].map((id) => item({ folder, kind: "task", drop: drop(id) }))
  const rows = inboxGroups([...tasks, item({ folder, drop: drop("a") })])
  assert.equal(rows.length, 3)
  assert.deepEqual(inboxQuery(rows[1].head), { item: tasks[1].id, drop: "b" })
})

test("snooze options use elapsed hours and local calendar mornings across the weekend", () => {
  const friday = new Date(2026, 2, 27, 19, 30)
  const options = inboxSnoozeOptions(friday)
  assert.deepEqual(
    options.map(({ at }) => at),
    [
      friday.getTime() + 3600000,
      friday.getTime() + 10800000,
      new Date(2026, 2, 27, 20).getTime(),
      new Date(2026, 2, 28, 8).getTime(),
      new Date(2026, 2, 28, 8).getTime(),
      new Date(2026, 2, 30, 8).getTime(),
    ],
  )
  const saturday = new Date(2026, 2, 28, 20)
  const late = inboxSnoozeOptions(saturday)
  assert.ok(late.every(({ at }) => at > saturday.getTime()))
  assert.ok(!late.some(({ label }) => label === "Tonight"))
  assert.equal(late.find(({ label }) => label === "Saturday").at, new Date(2026, 3, 4, 8).getTime())
  assert.equal(inboxSnoozeOptions(new Date(2026, 2, 30, 7)).at(-1).at, new Date(2026, 3, 6, 8).getTime())
})

test("swipe previews keep the last three Markdown bodies separate within the excerpt limit", () => {
  const bodies = ["older", "```js", "**reply**", "x".repeat(3000)]
  const preview = inboxPreviewBodies(bodies.map((body) => item({ body })))
  assert.deepEqual(preview.slice(0, 2), bodies.slice(1, 3))
  assert.equal(preview.join("\n\n").length, 3000)
})

test("swipe previews omit a title-only task before and after loading its Markdown", () => {
  const task = item({ kind: "task", drop: drop("a", "Plan"), body: "Plan" })
  assert.deepEqual(inboxSwipeBodies(task), [])
  assert.deepEqual(inboxSwipeBodies(task, [inboxDropPreview("Plan", "Plan")]), [])
  assert.deepEqual(inboxSwipeBodies(task, ["Plan\nDetails"]), ["Plan\nDetails"])
  assert.deepEqual(inboxSwipeBodies(task, [inboxDropPreview("Plan", "# **Plan**")]), [])
  assert.deepEqual(inboxSwipeBodies(task, [inboxDropPreview("Plan", "**Plan**")]), [])
  assert.deepEqual(inboxSwipeBodies(task, [inboxDropPreview("Plan", "## Plan")]), [])
  const expanded = "**Plan**\n\nDetails"
  assert.equal(inboxDropPreview("Plan", expanded), expanded)
  assert.deepEqual(inboxSwipeBodies(task, ["Details"]), ["Details"])
  assert.deepEqual(inboxSwipeBodies(item(), []), ["Looks good"])
})

test("drop previews keep Markdown after frontmatter and a repeated title", () => {
  const body = "- **First**\n- [Second](https://example.com)"
  assert.equal(inboxDropPreview("Plan", `---\ntitle: Plan\n---\n# Plan\n\n${body}`, "First Second"), body)
  assert.equal(inboxDropPreview("Plan", `# **Plan**\n\n${body}`), body)
  assert.equal(inboxDropPreview("Plan  review", `# Plan review\n\n${body}`), body)
  assert.equal(inboxDropPreview("plan_v2", `# plan_v2\n\n${body}`), body)
  assert.equal(inboxDropPreview("Plan", `# Plan #\r\n\r\n${body}`), body)
  assert.equal(inboxDropPreview("Plan", "# 1. Plan\nText"), "# 1. Plan\nText")
  assert.equal(inboxDropPreview("plan_v2", `# **plan_v2**\n\n${body}`), body)
  assert.equal(inboxDropPreview("Plan", "# Details\nText"), "# Details\nText")
  assert.equal(inboxDropPreview("Plan", undefined, "Summary"), "Summary")
  assert.equal(inboxDropPreview("Plan", "a".repeat(3001)).length, 3000)
})
