import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { inboxSnoozeOptions } from "../../app/utils/inbox-snooze.ts"
import {
  conversationNeedsRefresh,
  followable,
  inboxDropTarget,
  inboxGroups,
  inboxQuery,
  inboxSites,
  inboxThread,
  inboxVerb,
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

test("comments on one drop collect into one entry, placed where the newest one is", () => {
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

test("a followed folder keeps the comments of its sites in one entry, split by site", () => {
  const folder = { id: "f", title: "Clients" }
  const items = [
    item({ folder, drop: drop("north", "norte.example.com") }),
    item({ folder, drop: drop("south", "sur.example.com") }),
    item({ folder, drop: drop("north", "norte.example.com") }),
  ]
  const [group, ...rest] = inboxGroups(items)
  assert.equal(rest.length, 0)
  assert.equal(group.folder, folder)
  assert.deepEqual(
    inboxSites(group).map((site) => [site.title, site.items.length]),
    [
      ["norte.example.com", 2],
      ["sur.example.com", 1],
    ],
  )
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

test("an access decision refreshes the conversation even with a newer reply", () => {
  const invite = item({ kind: "invitation", access: { role: "view", state: "pending", actionable: false } })
  const reply = item({ kind: "message" })
  const loaded = [invite, reply]
  assert.equal(conversationNeedsRefresh(loaded, [reply, { ...invite, read: true }]), false)
  assert.equal(
    conversationNeedsRefresh(loaded, [reply, { ...invite, access: { ...invite.access, state: "accepted" } }]),
    true,
  )
  assert.equal(conversationNeedsRefresh(loaded, [item({ kind: "message" }), reply, invite]), true)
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
  assert.deepEqual(inboxQuery(item({ id: "x", drop: drop("a", "Plan", "/d/a/plan?comment=7&v=3"), comment: 7 })), {
    drop: "a",
    comment: "7",
    v: "3",
    item: "x",
  })
  assert.equal(inboxQuery(item({ drop: drop("a", "Plan", "/d/a/plan?comment=4") })).comment, "4")
  assert.equal(inboxQuery(item({ drop: drop("a") })).comment, undefined)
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

test("two portals with the same title show their subdomains, and the older unread one keeps the group unread", () => {
  const folder = { id: "p", title: "Portals" }
  const [group] = inboxGroups(
    ["north", "south"].map((id, i) =>
      item({ folder, read: i === 0, drop: { ...drop(id, "Home"), label: `${id}.example.org` } }),
    ),
  )
  assert.equal(group.unread, 1)
  assert.deepEqual(
    inboxSites(group).map((site) => site.title),
    ["north.example.org", "south.example.org"],
  )
})

test("invitations and requests always open the detail panel, including when the drop is readable", () => {
  for (const kind of ["invitation", "comment_request"]) {
    const notice = item({ kind, conversationId: "cv", drop: drop("a"), access: { actionable: true } })
    assert.equal(inboxVerb(notice), kind === "invitation" ? "invited you" : "asked to comment")
    assert.deepEqual(inboxQuery(notice), { conversation: "cv", item: notice.id })
  }
})

test("a wildcard drop groups different pages by preview subdomain within its folder", () => {
  const folder = { id: "f", title: "Previews" }
  const [group] = inboxGroups(
    ["north.example.org/orders", "south.example.org/orders", "north.example.org/settings"].map((label) =>
      item({ folder, drop: { ...drop("wildcard", "Preview"), label } }),
    ),
  )
  assert.deepEqual(
    inboxSites(group).map((site) => [site.title, site.items.length]),
    [
      ["north.example.org", 2],
      ["south.example.org", 1],
    ],
  )
})

test("overlapping site reviews share a host section but keep their own Drop links", () => {
  const folder = { id: "f", title: "Previews" }
  const wildcard = item({ folder, drop: { ...drop("wildcard"), label: "north.example.org/orders" } })
  const exact = item({ folder, drop: { ...drop("exact"), label: "north.example.org" } })
  const [group] = inboxGroups([wildcard, exact])
  const sites = inboxSites(group)
  assert.deepEqual(
    sites.map((site) => site.title),
    ["north.example.org"],
  )
  assert.deepEqual(
    sites[0].items.map((entry) => inboxQuery(entry).drop),
    ["wildcard", "exact"],
  )
})

test("different drops with the same project label stay separate", () => {
  const folder = { id: "f", title: "Project" }
  const [group] = inboxGroups(["first", "second"].map((id) => item({ folder, drop: { ...drop(id), label: "PROJ-1" } })))
  assert.equal(inboxSites(group).length, 2)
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
