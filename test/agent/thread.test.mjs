// The private conversation an admin has with the agent session responsible for a drop they own.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { commentActions, commentsRuntime } from "vite-hub/comments/server"
import { H3Event, toResponse } from "vite-hub/server"
import { createCommentsHandler } from "vite-hub/comments/runtime"
import { flushComments, insertDrop, migrate, reset, settle, sql, state } from "../cost/harness.mjs"

const { default: agentGet } = await import("../../server/api/drops/[id]/agent/index.get.ts")
const { default: messagePost } = await import("../../server/api/drops/[id]/agent/messages/index.post.ts")
const { default: messageDelete } = await import("../../server/api/drops/[id]/agent/messages/[messageId].delete.ts")
const { default: sessionPut } = await import("../../server/api/drops/[id]/agent/session.put.ts")
const { default: commentsGet } = await import("../../server/api/drops/[id]/comments.get.ts")
const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: commentGet } = await import("../../server/api/drops/[id]/comments/[threadId].get.ts")
const { default: replyPost } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: commentPatch } = await import("../../server/api/comments/[id]/index.patch.ts")
const { default: commentDelete } = await import("../../server/api/comments/[id]/index.delete.ts")
const { default: messagePatch } = await import("../../server/api/comments/[id]/messages/[messageId].patch.ts")
const { default: dropGet } = await import("../../server/api/drops/[id].get.ts")
const { default: seenGet } = await import("../../server/api/drops/[id]/seen.get.ts")
const { default: activityGet } = await import("../../server/api/drops/[id]/activity.get.ts")
const { default: folderCommentsGet } = await import("../../server/api/drops/[id]/folder-comments.get.ts")
const { default: dropsGet } = await import("../../server/api/drops/index.get.ts")
const { default: searchGet } = await import("../../server/api/search.get.ts")
const { default: inboxGet } = await import("../../server/api/inbox/index.get.ts")
const { default: markdownGet } = await import("../../server/routes/d/[link].md.get.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: readFile } = await import("../../server/mcp/tools/read_file.ts")
const { default: replyTool } = await import("../../server/mcp/tools/reply.ts")
const { default: updateDrop } = await import("../../server/mcp/tools/update_drop.ts")
const { default: listDrops } = await import("../../server/mcp/tools/list_drops.ts")
const { default: inboxList } = await import("../../server/mcp/tools/inbox_list.ts")
const { siteCommentTools } = await import("../../server/mcp/site-comments.ts")
const { default: comments } = await import("../../server/comments.ts")
const { computer } = await import("./people.mjs")
const { listActivity } = await import("../../server/utils/activity.ts")
const { requireBlobAccess } = await import("../../server/utils/content-access.ts")
const { drainCommentCleanup } = await import("../../server/utils/comments.ts")
const { deleteDrop, findDrop } = await import("../../server/utils/drops.ts")

const ORIGIN = "https://drop.example"
const SECRET = "Use the purple header"
const PNG = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
)

const person = (userId, role, extra = {}) => ({
  userId,
  name: userId,
  email: `${userId}@example.com`,
  image: null,
  role,
  actorKind: "browser",
  actorName: userId,
  teams: {},
  ...extra,
})
const ada = person("ada", "admin", { teams: { acme: "owner" } })
const boss = person("boss", "admin")
const mate = person("mate", "member", { teams: { acme: "member" } })
const bob = person("bob", "member")
const agent = { ...ada, actorKind: "agent", actorName: "Claude Code" }

migrate()
beforeEach(() => {
  reset()
  state.teams = true
  state.identities = Object.fromEntries([ada, boss, mate, bob].map((who) => [who.userId, who]))
  for (const { userId, email, role } of [ada, boss, mate, bob])
    sql.prepare("INSERT INTO user (id, name, email, role) VALUES (?, ?, ?, ?)").run(userId, userId, email, role)
  sql.exec(`INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme');
    INSERT INTO member (id, organization_id, user_id, role)
      VALUES ('m1', 'acme', 'ada', 'owner'), ('m2', 'acme', 'mate', 'member')`)
  insertDrop("shelf", {
    kind: "folder",
    blob_key: null,
    owner_id: "ada",
    share: "team",
    team_folder: 1,
    team_id: "acme",
  })
  insertDrop("doc", { owner_id: "ada", share: "public_comment", parent_id: "shelf", version: 2 })
})
afterEach(async () => {
  await settle()
  vi.useRealTimers()
})

function request(path, { method = "GET", body, images, ...params } = {}) {
  const form = images && new FormData()
  if (form) {
    form.set("data", JSON.stringify(body))
    for (const image of images) form.append("image", image)
  }
  const event = new H3Event(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: body && !form ? { "content-type": "application/json" } : {},
      body: form ?? (body ? JSON.stringify(body) : undefined),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  event.context.params = params
  return event
}
async function as(who, handler, event) {
  state.who = who
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  const response = await toResponse(value, event)
  const text = await response.text()
  return { status: response.status, text, body: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : null }
}

const conversation = (who = ada, id = "doc") => as(who, agentGet, request(`/api/drops/${id}/agent`, { id }))
const send = (body = {}, who = ada, { id = "doc", images } = {}) =>
  as(
    who,
    messagePost,
    request(`/api/drops/${id}/agent/messages`, {
      method: "POST",
      body: { body: SECRET, requestId: crypto.randomUUID(), ...body },
      images,
      id,
    }),
  )
const cancel = (mid, who = ada, id = "doc") =>
  as(who, messageDelete, request(`/api/drops/${id}/agent/messages/${mid}`, { method: "DELETE", id, messageId: mid }))
const pick = (session, who = ada, id = "doc") =>
  as(who, sessionPut, request(`/api/drops/${id}/agent/session`, { method: "PUT", body: { session }, id }))
const comment = (who, body = "A public comment") =>
  as(
    who,
    commentsPost,
    request("/api/drops/doc/comments", {
      method: "POST",
      body: { kind: "page", selector: "", ox: 0, oy: 0, body },
      id: "doc",
    }),
  )
const laptop = computer()
const feed = () => laptop.take(0)
const ack = async (body) => (await laptop.ack(body)).json()
const events = () => sql.prepare("SELECT * FROM agent_feed_events ORDER BY seq").all()

const server = createMcpHandler({
  name: "drop-test",
  version: "1",
  origin: false,
  tools: [publish, readDrop, readFile, replyTool, updateDrop, listDrops, inboxList, ...siteCommentTools],
})
async function call(who, tool, input) {
  state.who = who
  const event = new H3Event(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        "mcp-method": "tools/call",
        "mcp-name": tool.name,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: tool.name, arguments: input },
      }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  const text = await (await toResponse(await server(event), event)).text()
  const { result, error } = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  return error ? { isError: true, content: [{ text: error.message }] } : result
}
const publishAs = (who, id, session) =>
  call(who, publish, {
    previous: id,
    base: sql.prepare("SELECT version FROM drops WHERE id = ?").get(id).version,
    markdown: "# Next",
    note: "Next",
    ...(session ? { agent: { harness: "Codex", session: { thread: session } } } : {}),
  })

test("a member gets 403 on every route", async () => {
  const { body } = await send()
  const all = (who) =>
    Promise.all([conversation(who), send({}, who), cancel(body.message.id, who), pick("stolen", who)])
  for (const { status, body: refused } of await all(mate)) {
    assert.equal(status, 403)
    assert.equal(refused.data.code, "ADMIN_REQUIRED")
  }
  const { thread, statuses, responsible } = (await conversation()).body
  assert.equal(thread.length, 1)
  assert.equal(statuses[body.message.id].status, "sent")
  assert.equal(responsible, null)
})

test("another admin has their own conversation, and can't read, cancel or answer the owner's", async () => {
  const requestId = crypto.randomUUID()
  const { message } = (await send({ requestId })).body
  const theirs = { ...boss, actorKind: "agent", actorName: "Codex" }
  assert.deepEqual((await conversation(boss)).body.thread, [])
  assert.deepEqual((await conversation(boss)).body.statuses, {})
  const fake = "message_none"
  const tried = async (id) => [
    (await cancel(id, boss)).status,
    (await call(theirs, readDrop, { id: "doc", message: id })).content[0].text,
    (await call(theirs, replyTool, { id: "doc", message: id, body: "Hi" })).content[0].text,
  ]
  const refused = await tried(message.id)
  assert.deepEqual(refused, await tried(fake))
  assert.equal(refused[0], 404)
  const reused = await send({ requestId, body: "Mine" }, boss)
  assert.equal(reused.status, 409)
  assert.ok(!reused.text.includes(SECRET))
  assert.equal((await pick("theirs", boss)).status, 200)

  const own = await send({ body: "From another admin" }, boss)
  assert.equal(own.status, 200)
  const read = (await conversation(boss)).body
  assert.deepEqual(read.thread, [own.body.message])
  assert.equal(read.responsible.session, "theirs")
  assert.equal((await call(theirs, readDrop, { id: "doc", message: own.body.message.id })).isError, undefined)
  assert.ok((await call(agent, readDrop, { id: "doc", message: own.body.message.id })).isError)
  const mine = (await conversation()).body
  assert.deepEqual(mine.thread, [message])
  assert.equal(mine.responsible, null)
  assert.deepEqual(
    events().map(({ owner_id, session }) => [owner_id, session]),
    [
      ["ada", null],
      ["boss", "theirs"],
    ],
  )
  assert.deepEqual(
    (await feed()).map(({ messageId }) => messageId),
    [message.id],
  )
})

test("the Comments API gives each admin only their own private threads on a drop, the owner included", async () => {
  const api = createCommentsHandler({ comments, realtime: false })
  const fetchAs = async (who, path) => {
    state.who = who
    const response = await api.fetch(new Request(`${ORIGIN}/_vitehub/comments${path}`))
    return { status: response.status, body: await response.json() }
  }
  const listed = async (who) => {
    const { status, body } = await fetchAs(who, "/threads?subjectKind=agent&subjectId=doc")
    return status === 200 ? body.data.map(({ author }) => author.id) : status
  }
  const mine = await send({ body: "From the owner" })
  const theirs = await send({ body: "From another admin" }, boss)
  const threadOf = (message) =>
    sql.prepare("SELECT thread_id AS id FROM vitehub_comment_messages WHERE id = ?").get(message.body.message.id).id

  assert.deepEqual(await listed(ada), ["ada"])
  assert.deepEqual(await listed(boss), ["boss"])
  const author = async (who, message) => (await fetchAs(who, `/threads/${threadOf(message)}`)).body.data?.author.id
  assert.equal(await author(ada, theirs), undefined)
  assert.equal(await author(boss, mine), undefined)
  assert.equal(await author(ada, mine), "ada")
  assert.equal(await author(boss, theirs), "boss")
  assert.equal(await listed(mate), 403)
})

test("an owner's message reads back as sent, and gives one feed event with ids only", async () => {
  const { n } = (await comment(bob)).body
  await pick("session-1")
  const { status, body } = await send({ comments: [n] })
  assert.equal(status, 200)
  assert.equal(body.message.body, SECRET)
  assert.equal(body.status.status, "sent")
  const { body: read } = await conversation()
  assert.deepEqual(read.thread, [body.message])
  assert.deepEqual(read.thread[0].comments, [n])
  assert.deepEqual(read.statuses, { [body.message.id]: body.status })
  assert.deepEqual(read.pageActions, [])
  assert.deepEqual(read.machine, { online: false, canStart: true, signIn: false })
  assert.equal(events().length, 1)
  assert.ok(!JSON.stringify(events()).includes(SECRET))
  const [{ seq, id, createdAt, ...event }] = await feed()
  assert.ok(seq && id && createdAt)
  assert.deepEqual(event, {
    kind: "private-message",
    dropId: "doc",
    version: 2,
    messageId: body.message.id,
    session: "session-1",
  })
})

test("a comment number the drop doesn't have is refused, and stores nothing", async () => {
  assert.equal((await send({ comments: [7] })).status, 400)
  assert.equal((await send({ body: "" })).status, 400)
  assert.deepEqual((await conversation()).body.thread, [])
  assert.equal(events().length, 0)
})

test("the same requestId stores one message", async () => {
  const requestId = crypto.randomUUID()
  const first = await send({ requestId })
  const again = await send({ requestId })
  assert.deepEqual(again.body, first.body)
  assert.equal((await conversation()).body.thread.length, 1)
  assert.equal(events().length, 1)
})

test("a waiting message can be cancelled, and the machine never gets it", async () => {
  const { message } = (await send()).body
  assert.equal((await cancel(message.id)).status, 204)
  assert.deepEqual(await feed(), [])
  assert.equal((await conversation()).body.statuses[message.id].status, "cancelled")
  assert.equal((await cancel(message.id)).status, 409)
  assert.equal((await cancel("message_unknown")).status, 404)

  const later = (await send()).body.message
  const [event] = await feed()
  await ack({ id: event.id, status: "delivered", via: "cli" })
  assert.equal((await cancel(later.id)).status, 409)
})

test("a queued message can be cancelled, and the machine's later delivery doesn't bring it back", async () => {
  const { message } = (await send()).body
  const [event] = await feed()
  await ack({ id: event.id, status: "queued", via: "claude", session: "claude:abc" })
  assert.equal((await cancel(message.id)).status, 204)
  const claim = await ack({ id: event.id, status: "delivered", via: "claude", session: "claude:abc" })
  assert.deepEqual(claim, { recorded: true, status: "cancelled" })
  assert.equal((await conversation()).body.statuses[message.id].status, "cancelled")
})

test("a message T3 has queued can't be cancelled, since T3 runs it anyway", async () => {
  const { message } = (await send()).body
  const [event] = await feed()
  await ack({ id: event.id, status: "queued", via: "t3", session: "t3:abc" })
  assert.equal((await cancel(message.id)).status, 409)
  assert.equal((await conversation()).body.statuses[message.id].status, "queued")
})

test("a queued message that is then delivered reads as delivered", async () => {
  const { message } = (await send()).body
  const [event] = await feed()
  await ack({ id: event.id, status: "queued", via: "claude", session: "claude:abc" })
  const claim = await ack({ id: event.id, status: "delivered", via: "claude", session: "claude:abc" })
  assert.deepEqual(claim, { recorded: true, status: "delivered" })
  assert.equal((await conversation()).body.statuses[message.id].status, "delivered")
  assert.equal((await cancel(message.id)).status, 409)
})

test("a reply claims a waiting message before writing to the thread", async () => {
  const { message } = (await send()).body
  sql.exec(`CREATE TEMP TRIGGER check_claim BEFORE INSERT ON vitehub_comment_messages
    WHEN EXISTS (SELECT 1 FROM agent_feed_events WHERE status = 'sent')
    BEGIN SELECT RAISE(ABORT, 'message still cancellable'); END`)
  try {
    const answer = await call(agent, replyTool, { id: "doc", message: message.id, body: "Done" })
    assert.ok(!answer.isError, JSON.stringify(answer))
    assert.equal((await cancel(message.id)).status, 409)
    assert.equal(events()[0].status, "replied")
  } finally {
    sql.exec("DROP TRIGGER check_claim")
  }
})

test("a message cancelled after the machine took it stays cancelled, and its session can't read it", async () => {
  const { message } = (await send()).body
  const [event] = await feed()
  assert.equal((await cancel(message.id)).status, 204)
  await ack({ id: event.id, status: "delivered" })
  assert.equal((await conversation()).body.statuses[message.id].status, "cancelled")
  for (const [tool, input] of [
    [readDrop, {}],
    [replyTool, { body: "Done" }],
  ]) {
    const answer = await call(agent, tool, { id: "doc", message: message.id, ...input })
    assert.ok(answer.isError)
    assert.match(answer.content[0].text, /cancelled/)
    assert.ok(!JSON.stringify(answer).includes(SECRET))
  }
})

test("working messages keep their delivery session after the owner picks another", async () => {
  await pick("session-1")
  const { message } = (await send()).body
  const [event] = await feed()
  await ack({ id: event.id, status: "working" })
  await pick("session-2")
  const read = (await conversation()).body
  assert.equal(read.responsible.session, "session-2")
  assert.equal(read.statuses[message.id].session, "session-1")
})

test("the computer's ack shows in statuses, and whether a computer is listening in machine", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  const { message } = (await send()).body
  const [event] = await feed()
  vi.setSystemTime(Date.now() + 1_000)
  await ack({ id: event.id, status: "delivered", via: "cli" })
  const read = (await conversation()).body
  assert.deepEqual(read.statuses[message.id], { status: "delivered", via: "cli", at: Date.now() })
  assert.deepEqual(read.machine, { online: true, canStart: true, signIn: false })
  vi.setSystemTime(Date.now() + 120_000)
  assert.deepEqual((await conversation()).body.machine, { online: false, canStart: true, signIn: false })
})

test("the owner's agent reads one message by id and answers it", async () => {
  const { n } = (await comment(bob)).body
  const image = new File([PNG], "header.png", { type: "image/png" })
  const { message } = (await send({ comments: [n] }, ada, { images: [image] })).body
  const [event] = await feed()
  await ack({ id: event.id, status: "working" })
  const read = await call(agent, readDrop, { id: event.dropId, message: event.messageId })
  assert.ok(!read.isError, JSON.stringify(read))
  assert.match(read.content[0].text, new RegExp(SECRET))
  assert.match(read.content[0].text, new RegExp(`#${n}`))
  const { messageId, body, comments, images, status } = read.structuredContent
  assert.deepEqual(
    { messageId, body, comments, status },
    { messageId: message.id, body: SECRET, comments: [n], status: "working" },
  )
  const file = await call(agent, readFile, { id: images[0].id })
  assert.ok(!file.isError, JSON.stringify(file))

  const answered = await call(agent, replyTool, { id: "doc", message: message.id, body: "The header is purple now." })
  assert.ok(!answered.isError, JSON.stringify(answered))
  const { thread, statuses } = (await conversation()).body
  assert.deepEqual(
    thread.map((item) => [item.body, item.agent?.name ?? null]),
    [
      [SECRET, null],
      ["The header is purple now.", "Claude"],
    ],
  )
  assert.deepEqual(Object.keys(statuses), [message.id])
  assert.equal(statuses[message.id].status, "replied")
  await ack({ id: event.id, status: "working" })
  assert.equal((await conversation()).body.statuses[message.id].status, "replied")
  assert.equal(events().length, 1)
})

test("a publish makes its session responsible, and a pick holds until the next pick", async () => {
  const published = await publishAs(agent, "doc", "session-1")
  assert.ok(!published.isError, JSON.stringify(published))
  let read = (await conversation()).body
  const { at, ...first } = read.responsible
  assert.deepEqual(first, { session: "session-1", harness: "Codex", pickedBy: "publish" })
  assert.deepEqual(read.sessions, [{ session: "session-1", harness: "Codex", lastPublishedAt: at }])

  const picked = await pick("session-0")
  assert.equal(picked.status, 200)
  assert.equal(picked.body.session, "session-0")
  assert.equal(picked.body.pickedBy, "owner")
  await publishAs(agent, "doc", "session-2")
  read = (await conversation()).body
  assert.deepEqual(read.responsible, picked.body)
  assert.deepEqual(
    read.sessions.map(({ session }) => session),
    ["session-2", "session-1"],
  )

  const byAgent = await pick("session-1", agent)
  assert.equal(byAgent.status, 200)
  assert.equal(byAgent.body.pickedBy, "agent")
  assert.equal(byAgent.body.harness, "Codex")
  assert.deepEqual((await conversation()).body.responsible, byAgent.body)
  const tool = await call(agent, updateDrop, { id: "doc", agentSession: "session-3" })
  assert.ok(!tool.isError, JSON.stringify(tool))
  assert.equal((await conversation()).body.responsible.session, "session-3")
  assert.equal((await conversation()).body.responsible.pickedBy, "agent")

  assert.equal((await pick("x".repeat(321))).status, 400)
  assert.equal((await pick("   ")).status, 400)
  assert.ok((await call(agent, updateDrop, { id: "doc", agentSession: "   " })).isError)
  assert.ok((await call({ ...boss, actorKind: "agent" }, updateDrop, { id: "doc", agentSession: "stolen" })).isError)
  assert.equal((await conversation()).body.responsible.session, "session-3")
})

test("another person's publish never makes their session responsible", async () => {
  sql.exec("UPDATE drops SET share = 'public_edit' WHERE id = 'doc'")
  const published = await publishAs({ ...boss, actorKind: "agent", actorName: "Codex" }, "doc", "theirs")
  assert.ok(!published.isError, JSON.stringify(published))
  const read = (await conversation()).body
  assert.equal(read.responsible, null)
  assert.deepEqual(read.sessions, [])
})

test("a comment on an Inbox drop goes to the responsible session too", async () => {
  sql.exec("INSERT INTO inbox_follows (user_id, folder_id, at, queue) VALUES ('ada', 'shelf', 1, 1)")
  await publishAs(agent, "doc", "session-1")
  await comment(ada)
  await pick("session-9")
  await comment(ada)
  assert.deepEqual(
    (await feed()).map(({ session }) => session),
    ["session-1", "session-9"],
  )
})

test("deleting the drop deletes the conversation", async () => {
  const image = new File([PNG], "header.png", { type: "image/png" })
  await send({}, ada, { images: [image] })
  await deleteDrop(await findDrop("doc"))
  await drainCommentCleanup()
  for (const table of [
    "vitehub_comment_messages",
    "vitehub_comment_threads",
    "agent_feed_events",
    "comment_attachments",
  ])
    assert.equal(sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table)
})

// Every place that shows comments or activity. `seen` is what a viewer gets from each, so a trace of the private
// conversation, its text or a count, makes the answers before and after it differ.
async function seen(who, { thread, message, image }) {
  const reader = who && { ...who, actorKind: "agent", actorName: "Codex" }
  const get = (handler, path, params = {}) => as(who, handler, request(path, { id: "doc", ...params }))
  const write = (handler, method, body, params) =>
    as(who, handler, request("/api/comments/x", { method, body, id: thread, messageId: message, ...params }))
  const caller = {
    runtime: await commentsRuntime(),
    gate: { read: true, write: true },
    user: who && { id: who.userId, name: who.name, identity: who },
  }
  const refused = (pending) => Promise.resolve(pending).catch((error) => `${error.status}: ${error.message}`)
  return {
    comments: await get(commentsGet, "/api/drops/doc/comments"),
    threadById: await get(commentGet, `/api/drops/doc/comments/${thread}`, { threadId: thread }),
    reply: await write(replyPost, "POST", { body: "Hi" }),
    resolve: await write(commentPatch, "PATCH", { resolved: true }),
    remove: await write(commentDelete, "DELETE"),
    edit: await write(messagePatch, "PATCH", { body: "Hi" }),
    drop: (await get(dropGet, "/api/drops/doc")).body,
    image: await get(dropGet, `/api/drops/${image.id}`, { id: image.id }),
    blob: await as(who, (event) => requireBlobAccess(event, image.blobKey), request(`/f/${image.blobKey}`)),
    attachment: await refused(commentActions.attachment({ key: image.id }, caller)),
    unseen: await get(seenGet, "/api/drops/doc/seen"),
    activity: await get(activityGet, "/api/drops/doc/activity"),
    folderComments: await get(folderCommentsGet, "/api/drops/shelf/folder-comments", { id: "shelf" }),
    folder: (await get(dropGet, "/api/drops/shelf", { id: "shelf" })).body,
    list: await get(dropsGet, "/api/drops?folder=shelf"),
    search: await get(searchGet, "/api/search?q=purple"),
    inbox: await get(inboxGet, "/api/inbox"),
    markdown: await get(markdownGet, "/d/doc.md", { link: "doc.md" }),
    libraryThread: await refused(commentActions.get({ threadId: thread }, caller)),
    libraryList: await refused(commentActions.list({ subject: { kind: "agent", id: "doc" } }, caller)),
    ...(reader
      ? {
          readDrop: await call(reader, readDrop, { id: "doc", resolved: true, activity: true }),
          readThread: await call(reader, readDrop, { id: "doc", thread }),
          readMessage: await call(reader, readDrop, { id: "doc", message }),
          replyMessage: await call(reader, replyTool, { id: "doc", message, body: "Hi" }),
          readFolder: await call(reader, readDrop, { id: "shelf" }),
          readImage: await call(reader, readFile, { id: image.id }),
          listDrops: await call(reader, listDrops, { folder: "shelf" }),
          inboxList: await call(reader, inboxList, {}),
          toolbarList: await call(reader, siteCommentTools[0], {}),
          toolbarThread: await call(reader, siteCommentTools[1], { threadId: thread }),
        }
      : {}),
    webhookActivity: await listActivity(0),
    deliveries: sql.prepare("SELECT count(*) AS n FROM inbox_deliveries").get().n,
    notices: (await flushComments(), state.notices.filter(({ definition }) => definition !== "conversation").length),
  }
}
// Watch links and times differ between any two reads.
const stable = (value) =>
  JSON.stringify(value)
    .replaceAll(/key=[\w.~%-]+/g, "key")
    .replaceAll(/\b1[789]\d{11}\b/g, "time")
    .replaceAll(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "time")

test.each([
  ["another admin", boss],
  ["another signed-in user", bob],
  ["a team member", mate],
  ["a guest with the share link", null],
])("%s sees nothing of the conversation anywhere", async (_name, who) => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  sql.exec("INSERT INTO inbox_follows (user_id, folder_id, at, queue) VALUES ('mate', 'shelf', 1, 0)")
  await comment(ada)
  const none = { thread: "thread_none", message: "message_none", image: { id: "nothing", blobKey: "nothing.png" } }
  await seen(who, none)
  const before = await seen(who, none)

  const { message } = (await send({}, ada, { images: [new File([PNG], "header.png", { type: "image/png" })] })).body
  await call(agent, replyTool, { id: "doc", message: message.id, body: `Done: ${SECRET}` })
  const real = {
    thread: sql.prepare("SELECT thread_id FROM vitehub_comment_messages WHERE id = ?").get(message.id).thread_id,
    message: message.id,
    image: {
      id: message.attachments[0].id,
      blobKey: sql.prepare("SELECT blob_key FROM drops WHERE id = ?").get(message.attachments[0].id).blob_key,
    },
  }
  const after = await seen(who, real)
  assert.ok(!JSON.stringify(after).includes(SECRET))
  const named = (text) =>
    text
      .replaceAll(real.thread, none.thread)
      .replaceAll(real.message, none.message)
      .replaceAll(real.image.blobKey, none.image.blobKey)
      .replaceAll(real.image.id, none.image.id)
  for (const place of Object.keys(before)) assert.equal(named(stable(after[place])), stable(before[place]), place)
  // The owner's open Agent tab hears of the message and the reply, and nobody else's does.
  assert.deepEqual(
    state.notices.filter(({ definition }) => definition === "conversation"),
    [
      { definition: "conversation", room: "doc", body: { type: "agent", sent: message.id }, users: ["ada"] },
      { definition: "conversation", room: "doc", body: { type: "agent" }, users: ["ada"] },
    ],
  )
  assert.equal((await conversation()).body.thread.length, 2)
})

test("the owner's own comment list and counts leave the conversation out", async () => {
  await comment(ada)
  const before = (await as(ada, commentsGet, request("/api/drops/doc/comments", { id: "doc" }))).body
  await send()
  const after = (await as(ada, commentsGet, request("/api/drops/doc/comments", { id: "doc" }))).body
  assert.deepEqual(after, before)
})
