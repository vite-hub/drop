import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { insertDrop, migrate, planOf, queries, reset, sql, state, who } from "../cost/harness.mjs"

const { default: comments } = await import("../../server/comments.ts")
const { default: listGet } = await import("../../server/api/inbox/index.get.ts")
const { default: taskPost } = await import("../../server/api/inbox/tasks.post.ts")
const { default: sendPost } = await import("../../server/api/inbox/index.post.ts")
const { default: readPut } = await import("../../server/api/inbox/read.put.ts")
const { default: followPut } = await import("../../server/api/inbox/follow.put.ts")
const { default: conversationGet } = await import("../../server/api/inbox/conversation.get.ts")
const { addThread, editMessage, findThread, replyTo } = await import("../../server/utils/comments.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { publishApp } = await import("../../server/utils/drops/write.ts")
const { planFolderOrder } = await import("../../server/utils/folders.ts")
const { sendInbox } = await import("../../server/utils/inbox.ts")

const person = (id, extra = {}) => ({
  ...who,
  userId: id,
  name: id[0].toUpperCase() + id.slice(1),
  email: `${id}@example.com`,
  actorName: id,
  ...extra,
})
const owner = who
const ada = person("ada")
const bob = person("bob")
const cy = person("cy")
const author = (one) => ({ id: one.userId, name: one.name })

migrate()
beforeEach(() => {
  reset()
  state.burstCounts = new Map()
  for (const one of [ada, bob, cy])
    sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run(one.userId, one.name, one.email)
  state.identities = { owner, ada, bob, cy }
  state.who = owner
})

function request(path, { method = "GET", body } = {}) {
  const event = new H3Event(
    new Request(`https://drop.example${path}`, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  return event
}
/** The handler's answer as a response, whatever it threw. */
async function answer(handler, event) {
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  return toResponse(value, event)
}
const asking = async (handler, event, as = state.who) => {
  state.who = as
  const response = await answer(handler, event)
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}
const inbox = async (as, cursor = "") =>
  (await asking(listGet, request(`/api/inbox${cursor ? `?cursor=${cursor}` : ""}`), as)).body
const send = (as, body) => asking(sendPost, request("/api/inbox", { method: "POST", body }), as)
const markRead = (as, ids) => asking(readPut, request("/api/inbox/read", { method: "PUT", body: { ids } }), as)
const subscription = (as, body) => asking(followPut, request("/api/inbox/follow", { method: "PUT", body }), as)
const follow = (as, folderId, on = true) => subscription(as, { folderId, follow: on })
const followSite = (as, dropId, on = true) => subscription(as, { dropId, follow: on })
const conversation = (as, id) =>
  asking(conversationGet, request(`/api/inbox/conversation?id=${encodeURIComponent(id)}`), as)

const shared = (id, extra = {}) => insertDrop(id, { share: "public_comment", ...extra })
const folder = (id, extra = {}) =>
  insertDrop(id, { kind: "folder", filename: id, blob_key: null, share: "public_comment", ...extra })

const page = {
  kind: "page",
  selector: "",
  ox: 0,
  oy: 0,
  ow: 0,
  oh: 0,
  quote: null,
  label: null,
  page: null,
  elementX: null,
  elementY: null,
}
let clock = 1_000_000
async function say(id, as, body = "Look at this", mentions = [], fields = page) {
  const thread = await addThread(await findDrop(id), { fields, body, author: author(as), mentions })
  await comments.flush()
  return thread
}
async function answerThread(thread, as, body = "Right", mentions = []) {
  const message = await replyTo(thread, author(as), body, { mentions })
  await comments.flush()
  return message
}
/** Puts people on a drop's comment circle, which is who a comment may mention. */
async function known(id, ...people) {
  for (const one of people) await say(id, one, "Hello")
}
const notifications = () => state.notices.filter(({ definition }) => definition === "inbox").map(({ users }) => users)
const kinds = (page) => page.items.map((item) => [item.kind, item.author.id])

test("the migration adds the tables, and deleting a drop, a message or an account takes their rows with them", () => {
  const tables = sql
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inbox_%' ORDER BY name")
    .all()
    .map((row) => row.name)
  assert.deepEqual(tables, ["inbox_deliveries", "inbox_follows", "inbox_messages", "inbox_task_receipts"])
  const indexes = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name LIKE 'inbox_%'").all()
  assert.ok(indexes.length >= 8)

  shared("doc")
  folder("dir")
  sql.prepare("INSERT INTO inbox_follows (user_id, folder_id, at) VALUES ('ada', 'dir', 1)").run()
  sql
    .prepare(
      "INSERT INTO inbox_messages (id, conversation_id, sender_id, recipient_id, kind, subject, body, drop_id, created_at) VALUES ('m1', 'cv', 'ada', 'bob', 'share', 's', 'b', 'doc', 1)",
    )
    .run()
  sql.prepare("INSERT INTO inbox_task_receipts (user_id, drop_id, version) VALUES ('ada', 'doc', 1)").run()
  sql.prepare("DELETE FROM drops WHERE id = 'doc'").run()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_task_receipts").get().n, 0)
  assert.equal(sql.prepare("SELECT drop_id FROM inbox_messages WHERE id = 'm1'").get().drop_id, null)
  sql.prepare("DELETE FROM drops WHERE id = 'dir'").run()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_follows").get().n, 0)
  sql.prepare("DELETE FROM user WHERE id = 'ada'").run()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_messages").get().n, 0)
})

test("an unknown view is refused instead of listing everything", async () => {
  assert.equal((await asking(listGet, request("/api/inbox?view=sideways"), ada)).status, 400)
})

test("a mention reaches the person, with the drop and comment to open, and never the author", async () => {
  shared("doc")
  await known("doc", ada)
  const thread = await say("doc", owner, "Please check, @Ada", ["ada"])
  const page_ = await inbox(ada)
  assert.equal(page_.items.length, 1)
  const [item] = page_.items
  assert.equal(item.id, `c:${thread.messages[0].id}`)
  assert.equal(item.kind, "mention")
  assert.equal(item.read, false)
  assert.equal(item.author.id, "owner")
  assert.equal(item.body, "Please check, @Ada")
  assert.equal(item.drop.id, "doc")
  assert.match(item.drop.url, /^\/d\/doc(\/[\w-]+)?\?comment=2$/)
  assert.equal(item.threadId, thread.id)
  assert.equal(item.comment, 2)
  assert.deepEqual((await inbox(owner)).items, [])
  assert.deepEqual((await inbox(bob)).items, [])
})

test("a reply reaches the author of the thread and of the comment before it, once, and not the replier", async () => {
  shared("doc")
  const thread = await say("doc", ada)
  await answerThread(thread, bob, "First")
  assert.deepEqual(kinds(await inbox(ada)), [["reply", "bob"]])
  const last = await findThread(thread.id)
  await answerThread(last, cy, "Second")
  assert.deepEqual(
    notifications().map((ids) => ids.toSorted()),
    [["ada"], ["ada", "bob"]],
  )
  assert.deepEqual(kinds(await inbox(ada)), [
    ["reply", "cy"],
    ["reply", "bob"],
  ])
  assert.deepEqual(kinds(await inbox(bob)), [["reply", "cy"]])
  assert.deepEqual((await inbox(cy)).items, [])
  // The author answering their own thread is told of nothing, and the one who was told isn't told twice.
  const again = await findThread(thread.id)
  await answerThread(again, ada, "Thanks")
  assert.deepEqual(kinds(await inbox(ada)).length, 2)
  assert.deepEqual(kinds(await inbox(bob)), [["reply", "cy"]])
  assert.deepEqual(kinds(await inbox(cy)), [["reply", "ada"]])
})

test("a mention in a reply wins over the reply, in one item", async () => {
  shared("doc")
  const thread = await say("doc", ada)
  await answerThread(thread, bob, "Hey @Ada", ["ada"])
  assert.deepEqual(kinds(await inbox(ada)), [["mention", "bob"]])
})

test("a mention added by editing a comment delivers it then", async () => {
  shared("doc")
  await known("doc", ada)
  const thread = await say("doc", owner, "Look")
  sql.prepare("INSERT INTO drop_seen (user_id, message_id) VALUES ('ada', ?)").run(thread.messages[0].id)
  assert.deepEqual((await inbox(ada)).items, [])
  await new Promise((resolve) => setTimeout(resolve, 5))
  const edited = Date.now()
  await editMessage(thread.messages[0], "Look, @Ada", ["ada"])
  await comments.flush()
  const page = await inbox(ada)
  assert.deepEqual(kinds(page), [["mention", "owner"]])
  assert.ok(page.items[0].createdAt >= edited)
  assert.equal(page.items[0].read, false)
})

test("adding a mention back refreshes the same item even if it was already seen", async () => {
  shared("doc")
  await known("doc", ada)
  const thread = await say("doc", owner, "Look, @Ada", ["ada"])
  const [message] = thread.messages
  const [original] = (await inbox(ada)).items
  await markRead(ada, [original.id])
  sql.prepare("INSERT INTO drop_seen (user_id, message_id) VALUES ('ada', ?)").run(message.id)
  await editMessage(message, "Look", [])
  await comments.flush()
  const current = await findThread(thread.id)
  await editMessage(current.messages[0], "Look again, @Ada", ["ada"])
  await comments.flush()
  const { items } = await inbox(ada)
  assert.equal(items.length, 1)
  assert.equal(items[0].id, original.id)
  assert.ok(items[0].createdAt > original.createdAt)
  assert.equal(items[0].read, false)
})

test("people who can't open the drop get nothing, and lose what they had when access is revoked", async () => {
  shared("doc")
  await known("doc", ada, bob)
  await say("doc", owner, "For @Ada and @Bob", ["ada", "bob"])
  const priv = () => sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'doc'").run()
  const open = () => sql.prepare("UPDATE drops SET share = 'public_comment' WHERE id = 'doc'").run()
  assert.equal((await inbox(ada)).items.length, 1)
  priv()
  assert.deepEqual((await inbox(ada)).items, [])
  open()
  assert.equal((await inbox(ada)).items.length, 1)
  // A reply written while the reader can't open the drop is never delivered to them.
  const thread = (await say("doc", ada, "Question")).id
  priv()
  await answerThread(await findThread(thread), owner, "Answer")
  open()
  assert.deepEqual(kinds(await inbox(ada)), [["mention", "owner"]])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_deliveries WHERE user_id = 'ada'").get().n, 1)
})

test("a drop in browser notes is private: comments on it reach nobody", async () => {
  folder("notes-dir", { role: "notes-folder", share: "public_comment" })
  shared("note", { role: "notes", parent_id: "notes-dir" })
  shared("inside", { parent_id: "notes-dir" })
  folder("follow-me")
  sql.prepare("INSERT INTO inbox_follows (user_id, folder_id, at) VALUES ('ada', 'notes-dir', 1)").run()
  await answerThread(await say("note", ada, "Ada's note"), bob, "Bob answers")
  await answerThread(await say("inside", ada, "Ada inside"), cy, "Cy answers")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_deliveries").get().n, 0)
  assert.deepEqual((await inbox(ada)).items, [])
  // Following a notes folder is refused as if it did not exist.
  assert.equal((await follow(ada, "notes-dir")).status, 404)
})

test("a folder keeps each thread addressable when several comments arrive on the same drop", async () => {
  folder("dir")
  shared("a", { parent_id: "dir" })
  shared("b", { parent_id: "dir" })
  await say("a", owner, "Before following")
  assert.deepEqual(await follow(ada, "dir"), { status: 200, body: { ok: true } })
  assert.deepEqual((await inbox(ada)).following, ["dir"])
  assert.deepEqual((await inbox(ada)).items, [])
  await new Promise((resolve) => setTimeout(resolve, 5))
  await say("a", bob, "One")
  await say("a", cy, "Two")
  await say("b", cy, "Other")
  const { items } = await inbox(ada)
  assert.equal(items.length, 3)
  assert.ok(items.every((item) => item.folder.id === "dir" && !item.read && item.kind === "comment"))
  const docs = items.filter((item) => item.drop.id === "a")
  assert.equal(docs.length, 2)
  assert.notEqual(docs[0].threadId, docs[1].threadId)
  assert.notEqual(docs[0].drop.url, docs[1].drop.url)
  await say("b", ada, "Mine")
  assert.equal((await inbox(ada)).items.length, 3)
  assert.deepEqual((await markRead(ada, [docs[0].id])).body, { ok: true })
  assert.deepEqual(
    (await inbox(ada)).items.filter((item) => item.read).map((item) => item.id),
    [docs[0].id],
  )
  await say("b", owner, "@Ada look", ["ada"])
  const mixed = await inbox(ada)
  assert.equal(mixed.items.filter((item) => item.kind === "mention").length, 1)
  assert.equal(mixed.items.filter((item) => item.kind === "comment").length, 3)
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'dir'").run()
  const remaining = await inbox(ada)
  assert.deepEqual(remaining.following, [])
  assert.deepEqual(
    remaining.items.map((item) => item.kind),
    ["mention"],
  )
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'b'").run()
  assert.deepEqual(await inbox(ada), { items: [], following: [], followedFolders: [] })
})

test("following one preview delivers new threads and screenshot replies with links to that preview", async () => {
  folder("dir")
  shared("preview", { kind: "site", parent_id: "dir", site_url: "https://pr1.example.com" })
  shared("other", { kind: "site", parent_id: "dir", site_url: "https://pr2.example.com" })
  insertDrop("shot", { kind: "image", parent_id: "preview", share: "private" })
  await say("preview", bob, "Before")
  assert.equal((await followSite(ada, "preview")).status, 200)
  await say("other", bob)
  await say("preview", ada)
  const thread = await say("shot", bob, "Alignment")
  await answerThread(thread, cy)
  const page = await inbox(ada)
  assert.deepEqual(page.following, ["preview"])
  assert.deepEqual(page.followedFolders, [])
  assert.equal(page.items.length, 2)
  for (const item of page.items) {
    assert.equal(item.drop.id, "preview")
    assert.equal(item.threadId, thread.id)
    assert.ok(item.drop.url.endsWith(`?comment=${thread.n}`))
    assert.equal(item.folder, undefined)
  }
  await say("preview", bob, "@Ada", ["ada"])
  assert.equal((await followSite(ada, "preview", false)).status, 200)
  await say("preview", cy)
  assert.deepEqual(kinds(await inbox(ada)), [["mention", "bob"]])
})

test("a folder and a preview share one delivery until both subscriptions stop", async () => {
  folder("dir")
  shared("site", { kind: "site", parent_id: "dir", site_url: "https://*.example.com" })
  for (const reader of [ada, cy]) {
    await follow(reader, "dir")
    await followSite(reader, "site")
  }
  await say("site", bob, "Checkout", [], { ...page, page: "https://pr1.example.com/cart" })
  const { items } = await inbox(ada)
  assert.equal(items.length, 1)
  assert.equal(items[0].folder.id, "dir")
  assert.equal(items[0].drop.label, "pr1.example.com/cart")
  await markRead(ada, [items[0].id])
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'dir'").run()
  assert.equal((await inbox(ada)).items[0].folder, undefined)
  sql.prepare("UPDATE drops SET share = 'public_comment' WHERE id = 'dir'").run()
  await follow(ada, "dir", false)
  await followSite(cy, "site", false)
  const [retained] = (await inbox(ada)).items
  assert.equal(retained.id, items[0].id)
  assert.equal(retained.read, true)
  assert.equal(retained.folder, undefined)
  assert.equal((await inbox(cy)).items[0].folder.id, "dir")
  await say("site", bob, "Payment", [], { ...page, page: "https://pr2.example.com/pay" })
  for (const reader of [ada, cy]) assert.equal((await inbox(reader)).items.length, 2)
  await followSite(ada, "site", false)
  await follow(cy, "dir", false)
  for (const reader of [ada, cy]) assert.deepEqual((await inbox(reader)).items, [])
})

test("following a preview needs access and never makes a queue", async () => {
  shared("site", { kind: "site", site_url: "https://preview.example.com" })
  assert.equal((await subscription(ada, { follow: true })).status, 400)
  assert.equal((await subscription(ada, { dropId: "site", folderId: "dir", follow: true })).status, 400)
  assert.equal((await subscription(owner, { dropId: "site", queue: true, follow: true })).status, 404)
  await followSite(ada, "site")
  await say("site", bob, "Public")
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'site'").run()
  assert.equal((await followSite(cy, "site")).status, 404)
  await say("site", owner, "Private")
  assert.deepEqual(await inbox(ada), { items: [], following: [], followedFolders: [] })
  sql.prepare("UPDATE drops SET share = 'public_comment' WHERE id = 'site'").run()
  assert.deepEqual(
    (await inbox(ada)).items.map((item) => item.body),
    ["Public"],
  )
})

test("the Inbox lists followed subfolders that inherit sharing from a parent", async () => {
  folder("parent")
  folder("child", { parent_id: "parent", share: "private" })
  assert.equal((await follow(ada, "child")).status, 200)
  const page = await inbox(ada)
  assert.deepEqual(page.following, ["child"])
  assert.deepEqual(
    page.followedFolders.map(({ id }) => id),
    ["child"],
  )

  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'parent'").run()
  assert.deepEqual((await inbox(ada)).followedFolders, [])
  sql.prepare("UPDATE drops SET share = 'public_comment' WHERE id = 'parent'").run()
  assert.equal((await follow(ada, "child", false)).status, 200)
  assert.deepEqual((await inbox(ada)).followedFolders, [])
})

test("everyone following a busy folder receives a comment once", async () => {
  folder("dir")
  shared("doc", { parent_id: "dir" })
  const addUser = sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)")
  const subscribe = sql.prepare("INSERT INTO inbox_follows (user_id, folder_id, at) VALUES (?, 'dir', 1)")
  for (let index = 0; index < 205; index++) {
    const id = `reader-${index}`
    addUser.run(id, id, `${id}@example.com`)
    subscribe.run(id)
  }
  await say("doc", owner, "One change")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_deliveries").get().n, 205)
})

test("unfollowing removes the folder's items, and following again doesn't bring them back", async () => {
  folder("dir")
  folder("inner", { parent_id: "dir" })
  shared("doc", { parent_id: "inner" })
  await follow(ada, "dir")
  await new Promise((resolve) => setTimeout(resolve, 5))
  await say("doc", bob, "Nested")
  assert.equal((await inbox(ada)).items.length, 1)
  assert.equal((await inbox(ada)).items[0].folder.id, "dir")
  assert.deepEqual((await follow(ada, "dir", false)).body, { ok: true })
  assert.deepEqual(await inbox(ada), { items: [], following: [], followedFolders: [] })
  await new Promise((resolve) => setTimeout(resolve, 5))
  await follow(ada, "dir")
  assert.deepEqual((await inbox(ada)).items, [])
  // Unfollowing what you never followed is fine.
  assert.equal((await follow(bob, "dir", false)).status, 200)
})

test("following needs a folder you can open", async () => {
  folder("hidden", { share: "private" })
  shared("doc")
  assert.equal((await follow(ada, "hidden")).status, 404)
  assert.equal((await follow(ada, "doc")).status, 404)
  assert.equal((await follow(ada, "missing")).status, 404)
  assert.equal((await follow(ada, "")).status, 400)
})

test("comments seen in the viewer count as read, and reading is yours alone", async () => {
  shared("doc")
  await known("doc", ada)
  const thread = await say("doc", owner, "@Ada", ["ada"])
  const [message] = thread.messages
  sql.prepare("INSERT INTO drop_seen (user_id, message_id) VALUES ('ada', ?)").run(message.id)
  assert.equal((await inbox(ada)).items[0].read, true)
  await new Promise((resolve) => setTimeout(resolve, 5))
  const other = await say("doc", owner, "@Ada again", ["ada"])
  const id = `c:${other.messages[0].id}`
  await markRead(bob, [id])
  assert.equal((await inbox(ada)).items[0].read, false)
  await markRead(ada, [id])
  assert.equal((await inbox(ada)).items[0].read, true)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_seen WHERE message_id = ?").get(other.messages[0].id).n, 0)
})

test("read ids are checked", async () => {
  assert.equal((await markRead(ada, ["nope"])).status, 400)
  assert.equal(
    (
      await markRead(
        ada,
        Array.from({ length: 101 }, (_, i) => `c:${i}`),
      )
    ).status,
    400,
  )
  assert.equal((await asking(readPut, request("/api/inbox/read", { method: "PUT", body: {} }), ada)).status, 400)
  assert.equal((await markRead(ada, [])).status, 400)
  assert.equal((await markRead(ada, ["c:missing"])).status, 200)
})

test("the Inbox needs a signed-in account", async () => {
  state.who = null
  for (const [handler, path, method] of [
    [listGet, "/api/inbox", "GET"],
    [conversationGet, "/api/inbox/conversation?id=x", "GET"],
  ])
    assert.equal((await answer(handler, request(path, { method }))).status, 401)
})

test("messages arrive at the addressed account and failed delivery is reported", async () => {
  const sent = await send(ada, { to: "BOB@example.com", subject: "Hi", body: "  Hello Bob  " })
  assert.equal(sent.status, 200)
  assert.match(sent.body.conversationId, /^cv_/)
  const missing = await send(ada, { to: "nobody@example.com", body: "Hello?" })
  assert.equal(missing.status, 404)
  assert.ok(!missing.body.conversationId)
  assert.deepEqual(state.notices, [
    { definition: "inbox", room: "items", body: { type: "inbox" }, users: ["bob", "ada"] },
  ])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_messages").get().n, 1)
  const [item] = (await inbox(bob)).items
  assert.deepEqual(
    { id: item.id, kind: item.kind, subject: item.subject, body: item.body, read: item.read, author: item.author.id },
    { id: `m:${sent.body.id}`, kind: "message", subject: "Hi", body: "Hello Bob", read: false, author: "ada" },
  )
  assert.equal(item.conversationId, sent.body.conversationId)
  assert.deepEqual((await inbox(ada)).items, [])
  await markRead(bob, [item.id])
  assert.equal((await inbox(bob)).items[0].read, true)
  await markRead(bob, [item.id])
  assert.deepEqual(notifications(), [["bob", "ada"], ["bob"]])
})

test("a missing or unreachable realtime driver leaves delivered messages in the Inbox", async () => {
  try {
    state.realtime = false
    assert.equal((await send(ada, { to: bob.email, body: "Offline" })).status, 200)
    assert.deepEqual(notifications(), [])
    state.realtime = true
    state.failRealtimeDelivery = true
    assert.equal((await send(ada, { to: bob.email, body: "Unreachable" })).status, 200)
    assert.deepEqual(notifications(), [["bob", "ada"]])
    assert.equal((await inbox(bob)).items.length, 2)
  } finally {
    delete state.realtime
    delete state.failRealtimeDelivery
  }
})

test("the web feed can reopen sent conversations without marking the delivery read", async () => {
  const { body: sent } = await send(ada, { to: bob.email, body: "Hello Bob" })
  const [item] = await feed(ada)
  assert.equal(item.conversationId, sent.conversationId)
  assert.equal(item.read, true)
  assert.equal(item.recipientName, "Bob")
  assert.equal((await conversation(ada, item.conversationId)).body.items[0].body, "Hello Bob")
  assert.deepEqual(await feed(cy), [])
  assert.deepEqual(await feed(ada, "done"), [])
  await markRead(ada, [item.id])
  assert.equal((await feed(bob))[0].read, false)
  await finish(bob, [item.id])
  assert.deepEqual(await feed(bob), [])
  assert.deepEqual(
    (await feed(bob, "done")).map(({ id }) => id),
    [item.id],
  )
  assert.deepEqual(
    (await feed(ada)).map(({ id }) => id),
    [item.id],
  )
  assert.deepEqual(await feed(ada, "done"), [])
})

test("Done hides sent replies for me until I restore the conversation or receive a reply", async () => {
  const { body: first } = await send(bob, { to: ada.email, body: "Question?" })
  const { conversationId } = first
  const { body: reply } = await send(ada, { conversationId, body: "Answer" })
  const received = `m:${first.id}`
  const sent = `m:${reply.id}`
  const ids = async (as, view) => (await feed(as, view)).map((item) => item.id).sort()
  const both = [received, sent].sort()
  assert.deepEqual(await ids(ada), both)
  const bobsInbox = await feed(bob)
  assert.equal((await finish(ada, [received])).status, 200)
  assert.deepEqual(await ids(ada), [])
  assert.deepEqual(await ids(ada, "done"), [received])
  assert.deepEqual(await feed(bob), bobsInbox)

  assert.equal((await finish(ada, [received], false)).status, 200)
  assert.deepEqual(await ids(ada), both)
  assert.deepEqual(await ids(ada, "done"), [])
  assert.equal((await finish(ada, [received])).status, 200)

  const { body: followup } = await send(bob, { conversationId, body: "Another question" })
  assert.deepEqual(await ids(ada), [sent, `m:${followup.id}`].sort())
  assert.deepEqual(await ids(ada, "done"), [received])

  const { items } = (await conversation(ada, conversationId)).body
  const changed = items.filter((item) => !item.recipientName && !item.done).map((item) => item.id)
  assert.deepEqual(changed, [`m:${followup.id}`])
  assert.equal((await finish(ada, changed)).status, 200)
  assert.equal((await finish(ada, changed, false)).status, 200)
  assert.deepEqual(await ids(ada, "done"), [received])
})

test("the web feed identifies the recipient of each sent conversation", async () => {
  for (const recipient of [bob, cy]) {
    await send(ada, { to: recipient.email, subject: "Hi", body: "Hello" })
  }
  const webInbox = async (as) => (await asking(listGet, request("/api/inbox?includeSent=1"), as)).body
  assert.deepEqual((await webInbox(ada)).items.map((item) => item.recipientName).sort(), ["Bob", "Cy"])
  assert.equal((await webInbox(bob)).items[0].recipientName, undefined)
})

test("messages are checked", async () => {
  const bad = async (body) => (await send(ada, body)).status
  assert.equal(await bad({ to: "bob@example.com", body: "" }), 400)
  assert.equal(await bad({ to: "not an email", body: "x" }), 400)
  assert.equal(await bad({ to: "bob@example.com", body: "x".repeat(8001) }), 400)
  assert.equal(await bad({ body: "no recipient" }), 400)
  assert.equal(await bad({ to: "bob@example.com", conversationId: "cv_x", body: "both" }), 400)
  assert.equal(await bad({ to: "ada@example.com", body: "to myself" }), 400)
  assert.equal(await bad({ to: "bob@example.com", kind: "share", body: "nothing to share" }), 400)
  assert.equal(await bad({ to: "bob@example.com", kind: "other", body: "x" }), 400)
  assert.equal(await bad({ to: "bob@example.com", link: "javascript:alert(1)", body: "x" }), 400)
  assert.equal(await bad({ to: "bob@example.com", link: "https://user:pw@example.com/", body: "x" }), 400)
  assert.equal(await bad({ to: "bob@example.com", link: "ftp://example.com/", body: "x" }), 400)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_messages").get().n, 0)
})

test("a share carries a drop the sender can open, or a link, and gives the recipient nothing more than they had", async () => {
  shared("open")
  insertDrop("secret", { share: "private" })
  const withLink = await send(ada, {
    to: "bob@example.com",
    kind: "share",
    link: "https://example.com/a?b=1",
    body: "See",
  })
  assert.equal(withLink.status, 200)
  assert.equal((await inbox(bob)).items[0].link, "https://example.com/a?b=1")
  assert.equal((await send(ada, { to: "bob@example.com", kind: "share", dropId: "open", body: "See" })).status, 200)
  const [shared_] = (await inbox(bob)).items
  assert.equal(shared_.kind, "share")
  assert.equal(shared_.drop.id, "open")
  assert.equal(shared_.subject, "See")
  assert.equal((await send(owner, { to: bob.email, body: "Hi", dropId: "secret" })).status, 404)
  assert.equal((await inbox(bob)).items.length, 2)
  // The sender can't attach what they can't open, and the sharing of the drop is never changed.
  assert.equal((await send(ada, { to: "bob@example.com", kind: "share", dropId: "secret", body: "See" })).status, 404)
  assert.equal((await send(ada, { to: "bob@example.com", kind: "share", dropId: "missing", body: "See" })).status, 404)
  assert.equal(sql.prepare("SELECT share FROM drops WHERE id = 'secret'").get().share, "private")
  // Made private later, the drop disappears from the message but the words stay.
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'open'").run()
  const [later] = (await inbox(bob)).items
  assert.equal(later.drop, undefined)
  assert.equal(later.body, "See")
  assert.ok(!JSON.stringify(later).includes("open"))
})

test("a reply goes to the other side, and only a participant can write or read a conversation", async () => {
  const first = await send(ada, { to: "bob@example.com", body: "Question?" })
  const id = first.body.conversationId
  assert.equal((await send(cy, { conversationId: id, body: "Butting in" })).status, 404)
  assert.equal((await conversation(cy, id)).status, 404)
  assert.equal((await conversation(bob, "cv_missing")).status, 404)
  const answered = await send(bob, { conversationId: id, body: "Answer" })
  assert.equal(answered.body.conversationId, id)
  assert.deepEqual(kinds(await inbox(ada)), [["message", "bob"]])
  const both = await conversation(ada, id)
  assert.deepEqual(
    both.body.items.map((item) => [item.author.id, item.body]),
    [
      ["ada", "Question?"],
      ["bob", "Answer"],
    ],
  )
  assert.equal(both.body.items[0].read, true)
  assert.equal(both.body.items[1].read, false)
  assert.equal((await conversation(bob, id)).body.items.length, 2)
})

test("a review is for yourself unless addressed, and only an agent may leave one unaddressed", async () => {
  const agent = person("owner", { actorKind: "agent", actorName: "Claude Code" })
  const review = await send(agent, {
    kind: "review",
    subject: "Review",
    body: "Looks fine",
    link: "https://example.com/pr/1",
  })
  assert.equal(review.status, 200)
  const [item] = (await inbox(owner)).items
  assert.equal(item.kind, "review")
  assert.equal(item.author.agent, "Claude")
  assert.equal((await send(owner, { kind: "review", body: "Mine" })).status, 400)
  assert.equal((await send(agent, { body: "A message needs someone" })).status, 400)
  assert.equal((await send(owner, { to: "bob@example.com", kind: "review", body: "Please look" })).status, 200)
  assert.equal((await inbox(bob)).items[0].kind, "review")
})

test("an agent's message keeps its harness, model and the client it came through", async () => {
  const executor = person("owner", { actorKind: "agent", actorName: "Executor" })
  const declared = { harness: "Claude Code", model: "claude-opus-5-5" }
  const sent = await sendInbox(request("/api/inbox"), executor, { to: "ada@example.com", body: "Ready" }, declared)
  const [item] = (await inbox(ada)).items
  assert.deepEqual(item.author, {
    id: "owner",
    name: "Owner",
    image: null,
    agent: "Claude Code",
    via: "Executor",
    model: "claude-opus-5-5",
  })
  const [first] = (await conversation(ada, sent.conversationId)).body.items
  assert.deepEqual(
    [first.author.agent, first.author.via, first.author.model],
    ["Claude Code", "Executor", "claude-opus-5-5"],
  )
  const direct = person("owner", { actorKind: "agent", actorName: "Codex" })
  await sendInbox(request("/api/inbox"), direct, { to: "bob@example.com", body: "Done" })
  const [plain] = (await inbox(bob)).items
  assert.deepEqual([plain.author.agent, plain.author.via, plain.author.model], ["Codex", undefined, undefined])
})

test("a finished review updates a single notice and marks it unread again", async () => {
  shared("doc")
  const agent = person("owner", { actorKind: "agent", actorName: "Codex" })
  const review = { kind: "review", body: "First pass", dropId: "doc" }
  await send(agent, review)
  const [first] = (await inbox(owner)).items
  await markRead(owner, [first.id])
  await send(agent, { ...review, body: "Final pass" })
  const { items } = await inbox(owner)
  assert.equal(items.length, 1)
  assert.notEqual(items[0].id, first.id)
  assert.equal(items[0].conversationId, first.conversationId)
  assert.equal(items[0].body, "Final pass")
  assert.equal(items[0].read, false)
})

test("sending is rate limited per sender and per recipient", async () => {
  assert.equal((await send(ada, { to: "bob@example.com", body: "One" })).status, 200)
  const buckets = state.bursts.map((burst) => burst.bucket)
  assert.deepEqual(buckets, ["inbox-send", "inbox-send-to"])
  state.failBurst = true
  const limited = await send(ada, { to: "bob@example.com", body: "Two" })
  assert.equal(limited.status, 429)
  state.failBurst = false
  let stored = 1
  while ((await send(ada, { to: "bob@example.com", body: `Burst ${stored}` })).status === 200) stored++
  assert.ok(stored <= 6)
  // Nothing past the limit was stored.
  assert.equal(sql.prepare("SELECT count(*) AS n FROM inbox_messages").get().n, stored)
})

test("pages follow one another by cursor, latest first", async () => {
  shared("doc")
  const total = 35
  for (let n = 0; n < total; n++) {
    sql
      .prepare(
        "INSERT INTO inbox_messages (id, conversation_id, sender_id, recipient_id, kind, subject, body, created_at) VALUES (?, ?, 'ada', 'bob', 'message', ?, ?, ?)",
      )
      .run(`id${n}`, `cv${n}`, `s${n}`, `b${n}`, ++clock)
  }
  const first = await inbox(bob)
  assert.equal(first.items.length, 30)
  assert.equal(first.items[0].subject, "s34")
  assert.ok(first.next)
  const second = await inbox(bob, first.next)
  assert.deepEqual(
    second.items.map((item) => item.subject),
    ["s4", "s3", "s2", "s1", "s0"],
  )
  assert.equal(second.next, undefined)
  assert.equal((await asking(listGet, request("/api/inbox?cursor=garbage"), bob)).status, 400)
})

test("a comment on a site reaches its mention and a reply reaches its author", async () => {
  insertDrop("web", {
    kind: "link",
    filename: "web",
    blob_key: null,
    share: "public_comment",
    site_url: "https://pr1.example.com/",
  })
  const thread = await say("web", ada, "Site thing")
  await answerThread(thread, bob, "Reply")
  assert.deepEqual(kinds(await inbox(ada)), [["reply", "bob"]])
})

const { default: accessPost } = await import("../../server/api/inbox/access.post.ts")
const { permissions, listSharedWithMe, searchEverything } = await import("../../server/utils/drops.ts")
const access = (as, action, input = {}) =>
  asking(accessPost, request("/api/inbox/access", { method: "POST", body: { action, ...input } }), as)
const rights = async (as, id = "doc") => permissions(await findDrop(id), as)

test("a private invitation, a comment request and removal change only one person's rights", async () => {
  insertDrop("doc", { share: "private", title: "Design brief" })
  const input = { dropId: "doc", to: "ada@example.com" }
  const invite = await access(owner, "invite", input)
  assert.equal(invite.status, 200, JSON.stringify(invite.body))
  assert.equal(invite.body.delivered, true)
  assert.equal((await rights(ada)).view, false)
  const again = await access(owner, "invite", input)
  assert.equal(again.body.itemId, invite.body.itemId)
  assert.equal(again.body.delivered, false)
  assert.deepEqual(notifications(), [["ada", owner.userId]])
  const { items } = await inbox(ada)
  assert.equal(items.length, 1)
  const [item] = items
  assert.equal(item.drop, undefined)
  assert.equal(item.author.id, owner.userId)
  assert.equal(item.kind, "invitation")
  const [sent] = (await asking(listGet, request("/api/inbox?includeSent=1"), owner)).body.items
  assert.equal(sent.recipientName, "Ada")
  assert.equal(sent.access.actionable, false)
  assert.equal(item.access.actionable, true)
  assert.match(item.body, /view.*Design brief/)
  assert.equal((await access(bob, "accept", { itemId: item.id })).status, 404)
  assert.equal((await access(ada, "accept", { itemId: item.id })).status, 200)
  assert.equal((await access(ada, "ignore", { itemId: item.id })).status, 404)
  assert.equal((await conversation(ada, item.conversationId)).body.items[0].drop.id, "doc")
  assert.deepEqual(
    (await listSharedWithMe(ada)).map((d) => d.id),
    ["doc"],
  )
  assert.deepEqual(
    (await searchEverything(ada, "Design")).map((d) => d.id),
    ["doc"],
  )
  assert.equal((await rights(ada)).view, true)
  assert.equal((await rights(ada)).comment, false)
  assert.equal((await rights(bob)).view, false)
  assert.equal((await access(bob, "request", { dropId: "doc" })).status, 404)
  const ask = await access(ada, "request", { dropId: "doc" })
  assert.equal(ask.status, 200, JSON.stringify(ask.body))
  assert.equal((await access(ada, "request", { dropId: "doc" })).body.delivered, false)
  const [notice] = (await inbox(owner)).items
  assert.equal(notice.kind, "comment_request")
  assert.equal(notice.author.id, "ada")
  assert.equal((await access(ada, "accept", { itemId: notice.id })).status, 404)
  const approved = await access(owner, "accept", { itemId: notice.id })
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  assert.equal((await rights(ada)).comment, true)
  assert.equal((await rights(ada)).edit, false)
  assert.equal((await rights(ada)).manage, false)
  assert.equal((await rights(bob)).comment, false)
  assert.equal((await findDrop("doc")).share, "private")
  assert.equal((await access(owner, "list", { dropId: "doc" })).body.people[0].role, "comment")
  assert.match((await inbox(ada)).items[0].body, /now comment/)
  assert.equal((await access(owner, "revoke", { dropId: "doc", userId: "ada" })).status, 200)
  assert.equal((await rights(ada)).view, false)
  assert.deepEqual(await listSharedWithMe(ada), [])
})

test("ignore, stale requests and copied ids cannot grant access", async () => {
  insertDrop("doc", { share: "private" })
  const input = { dropId: "doc", to: ada.email }
  const invite = await access(owner, "invite", input)
  assert.equal((await access(ada, "ignore", { itemId: invite.body.itemId })).status, 200)
  assert.equal((await rights(ada)).view, false)
  const fresh = await access(owner, "invite", input)
  await access(ada, "accept", { itemId: fresh.body.itemId })
  const request = await access(ada, "request", { dropId: "doc" })
  await access(owner, "ignore", { itemId: request.body.itemId })
  assert.equal((await rights(ada)).comment, false)
  const retry = await access(ada, "request", { dropId: "doc" })
  await access(owner, "revoke", { dropId: "doc", userId: "ada" })
  assert.equal((await access(owner, "accept", { itemId: retry.body.itemId })).status, 404)
  assert.equal((await rights(ada)).view, false)
  const comment = await access(owner, "invite", { ...input, role: "comment" })
  await access(ada, "accept", { itemId: comment.body.itemId })
  assert.equal((await rights(ada)).comment, true)
  assert.equal((await access(ada, "request", { dropId: "doc" })).status, 400)
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = 'doc'").run()
  await access(owner, "revoke", { dropId: "doc", userId: "ada" })
  assert.equal((await rights(ada)).comment, true)
})

test("autocomplete stays in the sender's circle and sending requires one exact account", async () => {
  shared("doc")
  assert.deepEqual((await access(owner, "people", { dropId: "doc" })).body.people, [])
  assert.equal((await access(owner, "invite", { dropId: "doc", userId: "bob" })).status, 400)
  await known("doc", ada)
  const { people } = (await access(owner, "people", { dropId: "doc", query: "ad" })).body
  assert.deepEqual(people, [{ id: "ada", name: "Ada" }])
  assert.equal((await access(owner, "invite", { dropId: "doc", userId: "ada", to: bob.email })).status, 400)
  assert.equal((await access(owner, "invite", { dropId: "doc", userId: "ada" })).status, 200)
  assert.equal((await access(ada, "invite", { dropId: "doc", to: bob.email })).status, 404)
  assert.equal((await access(ada, "list", { dropId: "doc" })).status, 404)
  assert.equal((await access(owner, "invite", { dropId: "doc", to: owner.email })).status, 400)
  assert.equal((await access(owner, "invite", { dropId: "doc", to: "not-an-email" })).status, 400)
  assert.equal((await access(owner, "invite", { dropId: "doc", to: cy.email, role: "edit" })).status, 400)
})

test("an invitation covers the document and its images, never adjacent drops, drafts, or the parent folder", async () => {
  folder("dir", { share: "private" })
  for (const id of ["doc", "other"]) insertDrop(id, { parent_id: "dir", share: "private" })
  insertDrop("image", { parent_id: "doc", kind: "image", share: "private" })
  insertDrop("draft", { parent_id: "doc", kind: "image", share: "private", draft_image: 1 })
  for (const dropId of ["dir", "image", "draft"]) {
    assert.equal((await access(owner, "invite", { dropId, to: ada.email })).status, 404)
  }
  const invite = await access(owner, "invite", { dropId: "doc", to: ada.email })
  await access(ada, "accept", { itemId: invite.body.itemId })
  assert.equal((await rights(ada, "image")).view, true)
  for (const id of ["dir", "other", "draft"]) assert.equal((await rights(ada, id)).view, false)
  assert.deepEqual(
    (await listSharedWithMe(ada)).map((row) => row.id),
    ["doc"],
  )
  sql.exec("UPDATE drops SET quarantined_at = 1 WHERE id = 'dir'")
  assert.equal((await rights(ada)).view, false)
  assert.equal((await rights(ada, "image")).view, false)
  assert.deepEqual((await inbox(ada)).items, [])
})

test("a direct share from a team folder is identified separately from team membership", async () => {
  sql.exec("INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme')")
  folder("dir", { share: "team", team_folder: 1, team_id: "acme" })
  for (const id of ["doc", "other"]) insertDrop(id, { parent_id: "dir", share: "private" })
  const invite = await access(owner, "invite", { dropId: "doc", to: ada.email })
  assert.equal((await access(ada, "accept", { itemId: invite.body.itemId })).status, 200)
  assert.deepEqual(
    (await listSharedWithMe(ada)).map(({ id, team, personallyShared }) => ({ id, team, personallyShared })),
    [{ id: "doc", team: "acme", personallyShared: true }],
  )
  assert.equal((await rights(ada, "dir")).view, false)
  assert.equal((await rights(ada, "other")).view, false)
  assert.equal((await access(owner, "revoke", { dropId: "doc", userId: "ada" })).status, 200)
  assert.deepEqual(await listSharedWithMe(ada), [])
})

test("cancelled or expired invitations cannot be redeemed from a stale conversation", async () => {
  insertDrop("doc", { share: "private" })
  const input = { dropId: "doc", to: ada.email }
  const pending = await access(owner, "invite", input)
  await access(owner, "revoke", { dropId: "doc", userId: "ada" })
  assert.equal((await access(ada, "accept", { itemId: pending.body.itemId })).status, 404)
  const second = await access(owner, "invite", input)
  sql.exec("UPDATE drops SET trashed_at = 1 WHERE id = 'doc'")
  assert.equal((await access(ada, "accept", { itemId: second.body.itemId })).status, 404)
  assert.equal((await rights(ada)).view, false)
})

test("adopting a file keeps its direct invitations alongside the parent's invitations", async () => {
  insertDrop("image", { kind: "image", share: "private" })
  insertDrop("doc", { share: "private" })
  const direct = await access(owner, "invite", { dropId: "image", to: ada.email, role: "view" })
  assert.equal((await access(ada, "accept", { itemId: direct.body.itemId })).status, 200)
  sql.exec("UPDATE drops SET parent_id = 'doc' WHERE id = 'image'")
  assert.equal((await rights(ada, "image")).view, true)
  assert.equal((await rights(ada, "image")).comment, false)
  assert.equal((await rights(ada, "doc")).view, false)
  const inherited = await access(owner, "invite", { dropId: "doc", to: ada.email, role: "comment" })
  assert.equal((await access(ada, "accept", { itemId: inherited.body.itemId })).status, 200)
  assert.equal((await rights(ada, "image")).comment, true)
  assert.equal((await access(owner, "list", { dropId: "image" })).body.people[0].id, ada.userId)
  assert.equal((await access(ada, "list", { dropId: "image" })).status, 404)
  assert.equal((await access(owner, "invite", { dropId: "image", to: ada.email, role: "comment" })).status, 404)
  assert.equal((await access(owner, "revoke", { dropId: "image", userId: ada.userId })).status, 200)
  assert.deepEqual((await access(owner, "list", { dropId: "image" })).body.people, [])
  assert.equal((await rights(ada, "image")).comment, true)
  await access(owner, "revoke", { dropId: "doc", userId: ada.userId })
  assert.equal((await rights(ada, "image")).view, false)
})

test("activity on one wildcard site distinguishes the concrete preview pages", async () => {
  folder("dir")
  shared("web", {
    kind: "link",
    filename: "web",
    blob_key: null,
    parent_id: "dir",
    site_url: "https://*.preview.example.com",
  })
  await follow(ada, "dir")
  const north = await say("web", owner, "North", [], { ...page, page: "https://north.preview.example.com/orders" })
  const south = await say("web", owner, "South", [], { ...page, page: "https://south.preview.example.com/orders" })
  const { items } = await inbox(ada)
  const byBody = new Map(items.map((item) => [item.body, item]))
  for (const [body, thread] of [
    ["North", north],
    ["South", south],
  ]) {
    const item = byBody.get(body)
    assert.equal(item.drop.id, "web")
    assert.equal(item.drop.label, `${body.toLowerCase()}.preview.example.com/orders`)
    assert.equal(item.threadId, thread.id)
    assert.match(item.drop.url, new RegExp(`\\?comment=${thread.n}$`))
  }
})

const feed = async (as, view = "pending") =>
  (await asking(listGet, request(`/api/inbox?view=${view}&includeSent=1`), as)).body.items
const finish = (as, ids, done = true) =>
  asking(readPut, request("/api/inbox/read", { method: "PUT", body: { ids, done } }), as)

test("reading clears shares and folder activity but keeps mentions, direct messages and reviews pending", async () => {
  folder("dir")
  shared("doc", { parent_id: "dir" })
  await known("doc", ada)
  await follow(ada, "dir")
  await say("doc", owner)
  await say("doc", owner, "@Ada", ["ada"])
  for (const kind of ["share", "message", "review"])
    await send(owner, { kind, to: ada.email, dropId: "doc", body: kind })
  const all = await feed(ada)
  assert.equal(all.length, 5)
  await markRead(
    ada,
    all.map((item) => item.id),
  )
  assert.deepEqual((await feed(ada)).map((item) => item.kind).sort(), ["mention", "message", "review"])
  const done = await feed(ada, "done")
  assert.deepEqual(done.map((item) => item.kind).sort(), ["comment", "share"])
  await finish(
    ada,
    done.map((item) => item.id),
    false,
  )
  assert.equal((await feed(ada)).length, 5)
  assert.deepEqual(await feed(ada, "done"), [])
})

test("Done is personal, resolving the thread clears it for everyone and a reply comes back", async () => {
  shared("doc")
  await known("doc", ada, bob)
  const thread = await say("doc", owner, "@Ada @Bob", ["ada", "bob"])
  const [mention] = await feed(ada)
  await finish(ada, [mention.id])
  assert.deepEqual(await feed(ada), [])
  assert.equal((await feed(bob))[0].read, false)
  assert.equal((await findThread(thread.id)).status, "open")
  await finish(ada, [mention.id], false)
  assert.equal((await feed(ada))[0].read, true)
  const { setResolved } = await import("../../server/utils/comments.ts")
  await setResolved(thread, true, owner)
  assert.deepEqual(notifications().at(-1)?.toSorted(), ["ada", "bob"])
  assert.deepEqual(await feed(ada), [])
  assert.deepEqual(await feed(bob), [])
  const [unreadMention] = (await inbox(bob)).items
  assert.equal(unreadMention.threadId, thread.id)
  assert.equal(unreadMention.read, false)
  assert.equal((await feed(bob, "done"))[0].id, unreadMention.id)
  assert.equal((await inbox(ada)).items[0].read, true)
  await answerThread(await findThread(thread.id), bob, "@Ada again", ["ada"])
  assert.deepEqual(
    (await feed(ada)).map((item) => item.body),
    ["@Ada again"],
  )
})

test("only the recipient can finish a message and a refreshed review is pending again", async () => {
  shared("doc")
  const agent = person("owner", { actorKind: "agent", actorName: "Codex" })
  const review = { kind: "review", body: "First pass", dropId: "doc" }
  await send(agent, review)
  const [first] = await feed(owner)
  await finish(ada, [first.id])
  assert.equal((await feed(owner))[0].read, false)
  await finish(owner, [first.id])
  assert.deepEqual(await feed(owner), [])
  await send(agent, { ...review, body: "Final pass" })
  assert.equal((await finish(owner, [first.id])).status, 409)
  await markRead(owner, [first.id])
  assert.equal((await feed(owner))[0].read, false)
  assert.deepEqual(await feed(owner, "done"), [])
})

const queue = (as, folderId) => subscription(as, { folderId, follow: true, queue: true })

const postTask = (as, body) => asking(taskPost, request("/api/inbox/tasks", { method: "POST", body }), as)
const decision = {
  markdown: "# Choose a date",
  agent: { harness: "Codex", session: { thread: "work-thread" } },
  changelog: "Schedule",
  folder: "dir",
  decisionKey: "a".repeat(64),
  publicationIntent: "implicit",
  slug: "date",
}

test("a signed-in writer reuses one task without waking snoozed, finished, moved or trashed cards", async () => {
  folder("dir", { share: "private" })
  folder("later", { share: "private", parent_id: "dir" })
  await queue(owner, "dir")
  const [one, two] = await Promise.all([postTask(owner, decision), postTask(owner, decision)])
  assert.equal(one.status, 200, JSON.stringify(one.body))
  assert.equal(two.status, 200, JSON.stringify(two.body))
  assert.equal(one.body.id, two.body.id)
  assert.equal([one, two].filter((r) => r.body.reused).length, 1)
  const { id } = one.body
  const created = await findDrop(id)
  assert.equal(created.actorKind, "browser")
  assert.equal(created.publicationIntent, "implicit")
  assert.equal(created.publisherId, owner.userId)
  assert.equal(created.agent.session.thread, "work-thread")
  const [item] = await feed(owner, "queue")
  const edit = { previous: id, base: 1, markdown: "# A revision", changelog: "Revised" }
  await snooze(owner, [item.id], Date.now() + 60_000)
  const retry = async () => {
    const response = await postTask(owner, { ...decision, markdown: "# Changed" })
    assert.equal(response.body.id, id)
    assert.equal(response.body.reused, true)
    assert.equal(response.body.version, 1)
    assert.equal(response.body.title, "Choose a date")
    assert.deepEqual(await feed(owner, "queue"), [])
  }
  assert.equal((await postTask(owner, edit)).status, 409)
  await retry()
  assert.equal((await feed(owner, "snoozed"))[0].id, item.id)
  await finish(owner, [item.id])
  assert.equal((await postTask(owner, edit)).status, 409)
  await retry()
  assert.equal((await feed(owner, "done"))[0].id, item.id)
  await updateDrop(created, owner, { folder: "later" })
  assert.equal((await postTask(owner, edit)).status, 403)
  await retry()
  assert.equal((await findDrop(id)).parentId, "later")
  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = ?").run(Date.now(), id)
  assert.equal((await postTask(owner, decision)).status, 409)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drops WHERE kind = 'markdown'").get().n, 1)
})

test("finishing a card during an edit wins even though its version has not changed", async () => {
  folder("dir", { share: "private" })
  await queue(owner, "dir")
  const { id } = (await postTask(owner, decision)).body
  const [item] = await feed(owner, "queue")
  state.holdWrites = async () => {
    state.holdWrites = undefined
    await finish(owner, [item.id])
  }
  const edit = { previous: id, base: 1, markdown: "# A revision", changelog: "Revised" }
  assert.equal((await postTask(owner, edit)).status, 409)
  assert.equal((await findDrop(id)).version, 1)
  assert.equal((await feed(owner, "done"))[0].id, item.id)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM drop_versions WHERE drop_id = ?").get(id).n, 0)
})

test("signed-in queue edits require a private owned task and the latest version", async () => {
  folder("dir", { share: "private" })
  assert.equal((await postTask(owner, decision)).status, 403)
  await queue(owner, "dir")
  assert.equal((await postTask(ada, decision)).status, 404)
  const { id } = (await postTask(owner, decision)).body
  const edit = { previous: id, base: 1, markdown: "# A revision", changelog: "Revised" }
  assert.equal((await postTask(ada, edit)).status, 403)
  assert.equal((await postTask(owner, { ...edit, share: "public" })).status, 400)
  assert.equal((await postTask(owner, { ...edit, base: undefined })).status, 400)
  assert.equal((await postTask(owner, edit)).body.version, 2)
  assert.equal((await postTask(owner, edit)).status, 409)
  const replay = await postTask(owner, decision)
  assert.equal(replay.body.version, 2)
  assert.equal(replay.body.id, id)
  assert.equal(replay.body.reused, true)
  folder("other", { owner_id: "ada", share: "private" })
  await queue(ada, "other")
  const separate = await postTask(ada, { ...decision, folder: "other" })
  assert.equal(separate.status, 200)
  assert.notEqual(separate.body.id, id)
  assert.equal((await feed(ada, "queue")).length, 1)
})

test("publishing, snoozing and moving a card tell only the affected queue owner", async () => {
  folder("dir")
  folder("later", { parent_id: "dir" })
  await queue(owner, "dir")
  await follow(ada, "dir")
  state.notices.length = 0
  const app = await publishApp(owner, { folder: await findDrop("dir"), files: { "index.html": "first" } })
  const [task] = await feed(owner, "queue")
  await snooze(owner, [task.id], Date.now() + 60_000)
  assert.deepEqual(await feed(owner, "queue"), [])
  await publishApp(owner, { id: app.id, files: { "index.html": "second" } })
  assert.equal((await feed(owner, "queue")).length, 1)
  await updateDrop(await findDrop(app.id), owner, { folder: "later" })
  assert.deepEqual(await feed(owner, "queue"), [])
  await updateDrop(await findDrop(app.id), owner, { title: "Backlog item" })
  assert.deepEqual(
    notifications(),
    Array.from({ length: 4 }, () => [owner.userId]),
  )
})

test("only the owner's direct cards enter a queue, in folder order, until deferred or trashed", async () => {
  folder("dir")
  folder("later", { parent_id: "dir" })
  shared("buried", { parent_id: "later" })
  shared("old", { parent_id: "dir", placed_at: 20 })
  shared("new", { parent_id: "dir", updated_at: 10 })
  assert.equal((await queue(ada, "dir")).status, 404)
  assert.equal((await queue(owner, "dir")).status, 200)
  await follow(owner, "dir")
  assert.deepEqual(
    (await feed(owner)).map((item) => item.drop.id),
    ["old", "new"],
  )
  assert.deepEqual(await feed(ada), [])
  sql.prepare("UPDATE drops SET parent_id = 'later' WHERE id = 'old'").run()
  sql.prepare("UPDATE drops SET trashed_at = 1 WHERE id = 'new'").run()
  assert.deepEqual(await feed(owner), [])
  sql.prepare("UPDATE drops SET parent_id = 'dir' WHERE id = 'old'").run()
  assert.equal((await feed(owner))[0].drop.id, "old")
  await follow(owner, "dir", false)
  assert.deepEqual(await feed(owner), [])
})

test("teammate cards in a team folder use the subscriber's receipts", async () => {
  folder("dir", { team_folder: 1 })
  await queue(owner, "dir")
  shared("task", { parent_id: "dir", owner_id: "ada" })
  shared("quarantined", { parent_id: "dir", owner_id: "ada", quarantined_at: 1 })
  const tasks = await feed(owner, "queue")
  assert.deepEqual(
    tasks.map((item) => item.id),
    ["q:task_1"],
  )
  const [task] = tasks
  assert.equal((await finish(ada, [task.id])).status, 409)
  assert.equal((await finish(owner, ["q:quarantined_1"])).status, 409)
  await markRead(owner, [task.id])
  assert.equal((await feed(owner, "queue"))[0].read, true)
  await finish(owner, [task.id])
  assert.deepEqual(await feed(owner, "queue"), [])
  assert.equal((await feed(owner, "done"))[0].doneBy, owner.name)
  await finish(owner, [task.id], false)
  assert.equal((await feed(owner, "queue"))[0].id, task.id)
})

test("private queue receipts belong to the version the agent handled", async () => {
  folder("dir", { share: "private" })
  await queue(owner, "dir")
  insertDrop("task", { parent_id: "dir", share: "private" })
  const agent = person("owner", { actorKind: "agent", actorName: "Codex" })
  const [task] = await feed(owner)
  assert.equal(task?.kind, "task")
  assert.match(task.drop.url, /\?v=1$/)
  await markRead(owner, [task.id])
  assert.equal((await feed(owner))[0].read, true)
  await finish(ada, [task.id])
  assert.equal((await feed(owner)).length, 1)
  await finish(agent, [task.id])
  assert.deepEqual(await feed(owner), [])
  assert.equal((await feed(owner, "done"))[0].doneBy, "Codex")
  await finish(owner, [task.id], false)
  assert.equal((await feed(owner)).length, 1)
  await finish(agent, [task.id])
  sql.prepare("UPDATE drops SET version = 2 WHERE id = 'task'").run()
  assert.equal((await finish(agent, [task.id])).status, 409)
  assert.equal((await feed(owner))[0].read, false)
  assert.match((await feed(owner))[0].drop.url, /\?v=2$/)
  assert.equal((await findDrop("task")).share, "private")
})

test("a card an agent published names its harness and person, and the client it came through", async () => {
  folder("dir")
  await queue(owner, "dir")
  shared("task", {
    parent_id: "dir",
    actor_kind: "agent",
    actor_name: "executor",
    agent: '{"harness":"Claude Code","model":"gpt-6.3-astra"}',
  })
  shared("mine", { parent_id: "dir", placed_at: 0 })
  const [task, mine] = await feed(owner)
  assert.deepEqual(task.author, {
    id: "owner",
    name: "Owner",
    image: null,
    agent: "Claude Code",
    via: "Executor",
    model: "gpt-6.3-astra",
  })
  assert.deepEqual(mine.author, { id: "owner", name: "Owner", image: null, agent: null })
})

test("a folder filter keeps what happened in that folder and its subfolders", async () => {
  folder("dir")
  folder("sub", { parent_id: "dir" })
  shared("inside", { parent_id: "sub" })
  shared("outside")
  await known("inside", ada)
  await known("outside", ada)
  await say("inside", owner, "Please check, @Ada", ["ada"])
  await say("outside", owner, "And this, @Ada", ["ada"])
  const filtered = await asking(listGet, request("/api/inbox?view=pending&folder=dir"), ada)
  assert.deepEqual(
    filtered.body.items.map((item) => item.drop.id),
    ["inside"],
  )
  assert.equal((await feed(ada)).length, 2)
})

test("a filtered conversation finishes and restores incoming messages without touching sent replies", async () => {
  folder("dir")
  shared("inside", { parent_id: "dir" })
  await known("inside", ada)
  const { body: first } = await send(owner, { to: ada.email, dropId: "inside", body: "Attachment" })
  const { conversationId } = first
  await send(ada, { conversationId, body: "Thanks" })
  const { body: followup } = await send(owner, { conversationId, body: "Text only" })
  const before = await feed(owner)
  for (const done of [true, false]) {
    const view = done ? "pending" : "done"
    const filtered = await asking(listGet, request(`/api/inbox?view=${view}&folder=dir`), ada)
    assert.deepEqual(
      filtered.body.items.map((item) => item.id),
      [`m:${first.id}`],
    )
    const { items } = (await conversation(ada, filtered.body.items[0].conversationId)).body
    const ids = items.filter((item) => !item.recipientName).map((item) => item.id)
    assert.deepEqual(ids.sort(), [`m:${first.id}`, `m:${followup.id}`].sort())
    assert.equal((await finish(ada, ids, done)).status, 200)
    assert.deepEqual(await feed(ada, view), [])
    assert.deepEqual(await feed(owner), before)
  }
})

test("queue pages keep their order and only contain tasks", async () => {
  folder("dir")
  await queue(owner, "dir")
  await send(ada, { to: owner.email, body: "A message" })
  for (let i = 0; i < 32; i++) shared("task" + i, { parent_id: "dir", placed_at: 100 + i })
  const first = (await asking(listGet, request("/api/inbox?view=queue"), owner)).body
  assert.equal(first.items[0]?.drop?.id, "task31")
  const second = (await asking(listGet, request("/api/inbox?view=queue&cursor=" + first.next), owner)).body
  assert.deepEqual(
    second.items.map((item) => item.drop.id),
    ["task1", "task0"],
  )
})

test("a reminder at the page boundary keeps its original date and paginates by wake time", async () => {
  folder("dir")
  await queue(owner, "dir")
  for (let i = 0; i < 32; i++) shared("task" + i, { parent_id: "dir", placed_at: 100 + i * 10, created_at: 50 })
  const oldest = (await inbox(owner, (await inbox(owner)).next)).items.at(-1)
  await snooze(owner, [oldest.id], Date.now() + 3600000)
  sql.prepare("UPDATE inbox_task_receipts SET snoozed_until = 125").run()
  const page = await inbox(owner)
  assert.equal(page.items.at(-1).id, oldest.id)
  assert.equal(page.items.at(-1).createdAt, 50)
  assert.deepEqual(
    (await inbox(owner, page.next)).items.map((item) => item.drop.id),
    ["task2", "task1"],
  )
})

test("queue pages break placement ties in folder order", async () => {
  folder("dir")
  await queue(owner, "dir")
  const ids = Array.from({ length: 32 }, (_, index) => "task" + index).sort()
  for (const id of ids.toReversed()) shared(id, { parent_id: "dir", placed_at: 100 })
  const first = (await asking(listGet, request("/api/inbox?view=queue"), owner)).body
  const second = (await asking(listGet, request("/api/inbox?view=queue&cursor=" + first.next), owner)).body
  assert.deepEqual(
    [...first.items, ...second.items].map((item) => item.drop.id),
    ids,
  )
})

const snooze = (as, ids, snoozeUntil) =>
  asking(readPut, request("/api/inbox/read", { method: "PUT", body: { ids, snoozeUntil } }), as)

test("shares and folder activity still move to Done when read after waking", async () => {
  folder("dir")
  shared("doc", { parent_id: "dir" })
  await known("doc", ada)
  await follow(ada, "dir")
  await say("doc", owner)
  await send(owner, { kind: "share", to: ada.email, dropId: "doc", body: "A drop" })
  const ids = (await feed(ada)).map((item) => item.id)
  assert.equal(ids.length, 2)
  assert.equal((await snooze(ada, ids, Date.now() + 3600000)).status, 200)
  sql.prepare("UPDATE inbox_messages SET snoozed_until = ?").run(Date.now())
  sql.prepare("UPDATE inbox_deliveries SET snoozed_until = ?").run(Date.now())
  const woken = await feed(ada)
  assert.equal(woken.filter((item) => !item.read).length, 2)
  const [first, second] = woken
  assert.equal((await markRead(ada, [first.id])).status, 200)
  assert.deepEqual(
    (await feed(ada)).map(({ id, read }) => ({ id, read })),
    [{ id: second.id, read: false }],
  )
  assert.equal((await markRead(ada, [second.id])).status, 200)
  assert.deepEqual(await feed(ada), [])
  assert.deepEqual((await feed(ada, "done")).map((item) => item.kind).sort(), ["comment", "share"])
})

test("undoing snooze preserves mixed read states for messages, comments and tasks", async () => {
  folder("dir")
  for (const id of ["task-read", "task-unread"]) shared(id, { parent_id: "dir" })
  await queue(owner, "dir")
  shared("doc")
  await known("doc", owner)
  for (const body of ["read", "unread"]) {
    await say("doc", ada, `Comment ${body} @Owner`, ["owner"])
    await send(ada, { to: owner.email, body: `Message ${body}` })
  }
  const entries = await feed(owner)
  assert.equal(entries.length, 6)
  const ids = entries.map((item) => item.id)
  const readIds = entries.filter((item) => /\bread\b/.test(item.body)).map((item) => item.id)
  assert.equal(readIds.length, 3)
  await markRead(owner, readIds)
  assert.equal((await snooze(owner, ids, Date.now() + 3600000)).status, 200)
  assert.deepEqual(await feed(owner), [])
  assert.equal((await snooze(owner, ids, null)).status, 200)
  const restored = await feed(owner)
  assert.deepEqual(restored.map((item) => item.id).sort(), ids.sort())
  assert.deepEqual(
    restored
      .filter((item) => item.read)
      .map((item) => item.id)
      .sort(),
    readIds.sort(),
  )
})

test("one schedule wakes the recipient of a snoozed batch, including after an earlier snooze was replaced", async () => {
  const { body: first } = await send(bob, { to: ada.email, body: "Ready?" })
  const { body: second } = await send(bob, { to: ada.email, body: "One more" })
  const ids = [`m:${first.id}`, `m:${second.id}`]
  const until = Date.now() + 60_000
  assert.equal((await snooze(cy, ids, until)).status, 409)
  assert.equal((await snooze(ada, ids, until)).status, 200)
  assert.deepEqual(state.schedules, [{ name: "inbox-snooze", at: new Date(until), payload: { userId: "ada" } }])
  const { default: wake } = await import("../../server/schedules/inbox-snooze.ts")
  await snooze(ada, ids, until + 60_000)
  const now = vi.spyOn(Date, "now").mockReturnValue(until)
  try {
    const run = ({ at, payload }) => wake.run({ scheduledAt: at, payload })
    state.notices.length = 0
    await run(state.schedules[0])
    assert.deepEqual(notifications(), [])
    const pending = (await asking(listGet, request("/api/inbox?view=pending&includeSent=1"), ada)).body
    assert.deepEqual(pending.items, [])
    assert.equal(pending.nextWakeIn, 60_000)
    const plan = planOf(queries.findLast(({ query }) => query.includes("min(snoozed_until)")))
    for (const source of ["tasks", "deliveries", "messages"]) assert.ok(plan.includes(`inbox_${source}_wake_idx`), plan)
    now.mockReturnValue(until + 60_000)
    await run(state.schedules[1])
    assert.deepEqual(notifications(), [["ada"]])
    assert.deepEqual((await feed(ada)).map((item) => item.id).sort(), ids.toSorted())
  } finally {
    now.mockRestore()
  }
})

test("hosts without realtime return a deadline until undo without scheduling a workflow", async () => {
  const { body } = await send(bob, { to: ada.email, body: "Later" })
  const ids = [`m:${body.id}`]
  const pending = async () => (await asking(listGet, request("/api/inbox?view=pending&includeSent=1"), ada)).body
  state.realtime = false
  try {
    assert.equal((await snooze(ada, ids, Date.now() + 60_000)).status, 200)
    const page = await pending()
    assert.deepEqual(page.items, [])
    assert.ok(page.nextWakeIn > 0 && page.nextWakeIn <= 60_000)
    assert.equal((await snooze(ada, ids, null)).status, 200)
    assert.equal((await pending()).nextWakeIn, undefined)
  } finally {
    state.realtime = true
  }
  assert.deepEqual(state.schedules, [])
})

test("a snoozed conversation, including sent replies, leaves only my inbox and comes back unread", async () => {
  const { body: first } = await send(bob, { to: ada.email, body: "Question?" })
  await send(ada, { conversationId: first.conversationId, body: "Looking" })
  const received = `m:${first.id}`
  const bobsInbox = await feed(bob)
  const original = (await feed(ada)).find((entry) => entry.id === received)
  const until = Date.now() + 3600000
  assert.equal((await snooze(ada, [received], Date.now() - 1)).status, 400)
  assert.equal((await snooze(cy, [received], until)).status, 409)
  await markRead(ada, [received])
  assert.equal((await snooze(ada, [received], until)).status, 200)
  assert.deepEqual(await feed(ada), [])
  assert.deepEqual(await feed(ada, "done"), [])
  assert.deepEqual(await feed(bob), bobsInbox)
  await markRead(ada, [received])
  sql.prepare("UPDATE inbox_messages SET snoozed_until = ? WHERE id = ?").run(Date.now(), first.id)
  const items = await feed(ada)
  assert.equal(items.length, 2)
  assert.equal(items[0].id, received)
  assert.equal(items[0].createdAt, original.createdAt)
  assert.equal(items[0].read, false)
})

test("a comment and a task can wake up, be read, or be restored early", async () => {
  folder("dir")
  shared("task", { parent_id: "dir" })
  await queue(owner, "dir")
  shared("doc")
  await known("doc", owner)
  await say("doc", ada, "Take a look @Owner", ["owner"])
  const ids = (await feed(owner)).map((item) => item.id)
  assert.equal(ids.length, 2)
  const until = Date.now() + 3600000
  assert.equal((await snooze(owner, ids, until)).status, 200)
  assert.deepEqual(await feed(owner), [])
  assert.deepEqual(await feed(owner, "queue"), [])
  assert.deepEqual(await feed(owner, "done"), [])
  await finish(owner, ids, false)
  assert.deepEqual(
    (await feed(owner)).map((item) => item.id),
    ids,
  )
  await snooze(owner, ids, until)
  sql.prepare("UPDATE inbox_task_receipts SET snoozed_until = ?").run(Date.now())
  sql.prepare("UPDATE inbox_deliveries SET snoozed_until = ?").run(Date.now())
  const woken = await feed(owner)
  assert.equal(woken.length, 2)
  assert.ok(woken.every((item) => !item.read))
  await markRead(owner, ids)
  assert.ok((await feed(owner)).every((item) => item.read))
})

test("snoozing a self-review does not hide a new revision", async () => {
  shared("doc")
  const agent = person("owner", { actorKind: "agent", actorName: "Codex" })
  const review = { kind: "review", body: "First pass", dropId: "doc" }
  await send(agent, review)
  const [first] = await feed(owner)
  await snooze(owner, [first.id], Date.now() + 3600000)
  assert.deepEqual(await feed(owner), [])
  await send(agent, { ...review, body: "Second pass" })
  assert.equal((await feed(owner))[0].body, "Second pass")
})

test("snoozed items wait in their own view with their wake time, and a task shows when its version was published", async () => {
  folder("dir")
  shared("task", { parent_id: "dir", created_at: 50, placed_at: 900 })
  await queue(owner, "dir")
  shared("doc")
  await known("doc", owner)
  await say("doc", ada, "Take a look @Owner", ["owner"])
  await send(ada, { to: owner.email, body: "Ping" })
  const items = await feed(owner)
  assert.equal(items.find((item) => item.kind === "task").createdAt, 50)
  const ids = items.map((item) => item.id)
  const until = Date.now() + 3600000
  await snooze(owner, ids, until)
  assert.deepEqual(await feed(owner), [])
  const snoozed = await feed(owner, "snoozed")
  assert.deepEqual(snoozed.map((item) => item.id).sort(), ids.toSorted())
  assert.ok(snoozed.every((item) => item.snoozedUntil === until))
  sql.prepare("UPDATE inbox_task_receipts SET snoozed_until = ?").run(Date.now())
  assert.deepEqual(
    (await feed(owner, "snoozed")).map((item) => item.kind).sort(),
    ["mention", "message"],
    "only the items whose wake time is still in the future remain snoozed",
  )
  const [task] = await feed(owner, "queue")
  assert.equal(task.snoozedUntil, undefined)
})

test("the snoozed view keeps the wake time even if a task wakes after selection", async () => {
  folder("dir")
  shared("task", { parent_id: "dir" })
  await queue(owner, "dir")
  const until = Date.now() + 3_600_000
  await snooze(owner, ["q:task_1"], until)
  const start = queries.length
  const now = vi
    .spyOn(Date, "now")
    .mockImplementation(() =>
      queries.slice(start).some(({ query }) => query.includes("AS receipt")) ? until : until - 1,
    )
  try {
    const [task] = await feed(owner, "snoozed")
    assert.equal(task.snoozedUntil, until)
    assert.deepEqual(await feed(owner, "snoozed"), [])
  } finally {
    now.mockRestore()
  }
})

test("a republished Queue app shows its new publish time without using it for placement", async () => {
  folder("dir")
  await queue(owner, "dir")
  const dir = await findDrop("dir")
  const publishedAt = Date.now()
  const now = vi.spyOn(Date, "now").mockReturnValue(publishedAt)
  try {
    const app = await publishApp(owner, { folder: dir, files: { "index.html": "first" } })
    assert.equal((await feed(owner, "queue"))[0].createdAt, publishedAt)
    shared("other", { parent_id: dir.id, placed_at: publishedAt + 1 })

    const revisedAt = publishedAt + 60_000
    now.mockReturnValue(revisedAt)
    const revised = await publishApp(owner, { id: app.id, files: { "index.html": "second" } })
    const [other, task] = await feed(owner, "queue")
    assert.equal(other.drop.id, "other")
    assert.equal(task.id, `q:${app.id}_${revised.version}`)
    assert.equal(task.createdAt, revisedAt)

    now.mockReturnValue(revisedAt + 60_000)
    const reorder = await planFolderOrder(dir, [app.id, "other"], owner)
    await reorder()
    const [reordered] = await feed(owner, "queue")
    assert.equal(reordered.id, task.id)
    assert.equal(reordered.createdAt, revisedAt)
  } finally {
    now.mockRestore()
  }
})

test("delivery retries return the same message without reopening it or crossing accounts", async () => {
  const key = crypto.randomUUID()
  const deliver = (body, account = owner.userId, id = key) => {
    const event = request("/api/inbox", { method: "POST", body: { to: ada.email, body } })
    event.req.headers.set("idempotency-key", id)
    event.req.headers.set("x-drop-account", account)
    return asking(sendPost, event, owner)
  }
  const [first, concurrent] = await Promise.all([deliver("Same"), deliver("Same")])
  assert.deepEqual(concurrent, first)
  assert.equal(first.status, 200)
  const [message] = (await inbox(ada)).items
  await markRead(ada, [message.id])
  assert.deepEqual(await deliver("Same"), first)
  const { items } = await inbox(ada)
  assert.equal(items.length, 1)
  assert.equal(items[0].read, true)
  assert.equal((await deliver("Changed")).status, 409)
  assert.equal((await deliver("Same", bob.userId)).status, 401)
  assert.notEqual((await deliver("Same", owner.userId, crypto.randomUUID())).body.id, first.body.id)
})
