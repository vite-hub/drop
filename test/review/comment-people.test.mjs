import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { blob } from "@vite-hub/blob"
import { setBlobRuntimeConfig } from "@vite-hub/blob/runtime/state"
import { foldName, rankMentionName } from "@vite-hub/comments/client"
import { createCommentsHandler, defineCommentsPlugin } from "vite-hub/comments/runtime"
import { commentsOperations, commentsRuntime } from "vite-hub/comments/server"
import { H3Event } from "vite-hub/server"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, migrate, planOf, queries, reset, sql, state, threads, who } from "../cost/harness.mjs"

const { default: comments } = await import("../../server/comments.ts")
const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: replyPost } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: messagePatch } = await import("../../server/api/comments/[id]/messages/[messageId].patch.ts")
const { storeCommentFile } = await import("../../server/utils/comment-images.ts")
const { authRequest } = await import("../../server/utils/logs.ts")

migrate()

const bo = { ...who, userId: "bo", name: "Bo Lind", email: "bo@example.com" }
const admin = { ...who, userId: "root", name: "Root", email: "root@example.com", role: "admin" }

beforeEach(() => {
  reset()
  state.who = null
  // reset() keeps the owner's account.
  for (const person of [bo, admin])
    sql
      .prepare("INSERT INTO user (id, name, email, email_verified) VALUES (?, ?, ?, 1)")
      .run(person.userId, person.name, person.email)
  sql.exec("INSERT INTO user (id, name, email, banned) VALUES ('gone', 'Bo Gone', 'gone@example.com', 1)")
  state.identities = { owner: who, bo, root: admin }
})

function request(path, { method = "GET", body, params = {} } = {}) {
  const event = new H3Event(
    new Request(`https://drop.example${path}`, {
      method,
      headers: body ? { "content-type": "application/json", origin: "https://drop.example" } : {},
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
  event.context.log = { set() {}, error() {} }
  event.context.params = params
  return event
}
// What ViteHub's Comments API answers GET /people?subjectKind=drop&subjectId=<id> with, for the one signed in.
async function listPeople(id, q = "") {
  const user = state.who ? { id: state.who.userId, name: state.who.name, identity: state.who } : null
  const [error, people] = await comments.people({ query: q, user, subject: { kind: "drop", id } })
  if (error) throw error
  return people
}
const within = (handler, event) => authRequest.run(event, () => handler(event))
const comment = (id, body) =>
  within(commentsPost, request(`/api/drops/${id}/comments`, { method: "POST", body, params: { id } }))
const reply = (thread, body) =>
  within(replyPost, request(`/api/comments/${thread}/replies`, { method: "POST", body, params: { id: thread } }))
const page = { kind: "page", selector: "", ox: 0, oy: 0 }

test("only a valid session link reaches Drop when an agent writes through Comments", async () => {
  const author = { id: who.userId, name: who.name }
  const actor = { id: "codex" }
  const [error, thread] = await comments.create({
    page: "/",
    anchor: { kind: "page" },
    author,
    actor,
    body: "Note",
    session: { thread: "javascript:alert(1)" },
  })
  assert.ifError(error)
  const url = "https://example.com/session"
  const [failure, message] = await comments.reply(thread.id, { author, actor, body: "Reply", session: { thread: url } })
  assert.ifError(failure)
  const sessions = sql.prepare("SELECT message_id, user_id, url FROM comment_reply_sessions").all()
  assert.deepEqual(
    sessions.map((row) => ({ ...row })),
    [{ message_id: message.id, user_id: who.userId, url }],
  )
})

test("@ suggests the drop's people, and only to people signed in", async () => {
  insertDrop("private", { visibility: "private" })
  insertDrop("shared")
  assert.deepEqual(await listPeople("shared"), [], "a signed-out reader lists nobody")

  state.who = who
  assert.deepEqual(
    (await listPeople("shared")).map((person) => person.id),
    ["owner"],
  )
  state.who = bo
  await comment("shared", { ...page, body: "Hi" })
  state.who = who
  queries.length = 0
  const shared = await listPeople("shared")
  assert.equal(
    queries.filter(({ query }) => /from "drops" left join "user"/i.test(query)).length,
    shared.length,
    "only the permission check for each person loads the full drop",
  )
  assert.deepEqual(
    shared.map((person) => person.id),
    ["bo", "owner"],
  )
  assert.deepEqual(Object.keys(shared[0]).sort(), ["id", "name"])
  assert.deepEqual(
    (await listPeople("private")).map((person) => person.id),
    ["owner"],
    "Bo wrote on another drop",
  )
  assert.deepEqual(
    (await listPeople("shared", "lind")).map((person) => person.id),
    ["bo"],
  )
  sql.exec("DELETE FROM drops WHERE id = 'shared'")
  assert.deepEqual(
    await comments.options.people.search("", 20, {
      user: { id: "owner", identity: who },
      subject: { kind: "drop", id: "shared" },
    }),
    [],
    "an old comment alone cannot put Bo in the circle",
  )
})

test("@ adds the writer's teams, and on a team deployment everyone who may read the drop", async () => {
  insertDrop("private", { visibility: "private" })
  insertDrop("shared")
  sql.exec(`INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com'), ('cy', 'Cy', 'cy@example.com');
    INSERT INTO organization (id, name, slug, created_at) VALUES ('crew', 'Crew', 'crew', 1), ('other', 'Other', 'other', 1);
    INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES
      ('m1', 'crew', 'owner', 'owner', 1), ('m2', 'crew', 'ada', 'member', 1), ('m3', 'other', 'cy', 'member', 1)`)
  for (const [id, name] of [
    ["ada", "Ada"],
    ["cy", "Cy"],
  ])
    state.identities[id] = { ...who, userId: id, name, email: `${id}@example.com` }
  state.teams = true
  state.who = state.identities.owner = { ...who, teams: { crew: "owner" } }
  assert.deepEqual(
    (await listPeople("shared")).map((person) => person.id),
    ["ada", "owner"],
  )
  queries.length = 0
  const posted = await comment("shared", { ...page, body: "@Ada look", mentions: ["ada"] })
  const membership = queries.find(({ query }) => query.includes('from "member"'))
  assert.match(planOf(membership), /member_user_organization_idx .*user_id=.*organization_id=/)
  sql.exec("DELETE FROM member WHERE id = 'm2'")
  assert.deepEqual(
    (await listPeople("shared")).map((person) => person.id),
    ["owner"],
  )
  state.identities.owner = state.who = who
  const edited = await within(
    messagePatch,
    request(`/api/comments/${posted.id}/messages/${posted.messageId}`, {
      method: "PATCH",
      body: { body: "@Ada look again", mentions: ["ada"] },
      params: { id: posted.id, messageId: posted.messageId },
    }),
  )
  assert.deepEqual(edited.mentions, ["ada"])
  await assert.rejects(comment("shared", { ...page, body: "@Ada", mentions: ["ada"] }), { status: 400 })
  await assert.rejects(reply(posted.id, { body: "@Ada again", mentions: ["ada"] }), { status: 400 })
  state.teams = false
  state.mode = "team"
  assert.deepEqual(
    (await listPeople("shared")).map((person) => person.id),
    ["ada", "bo", "cy", "owner", "root"],
    "a banned account is never offered",
  )
  // Admins read everything; Bo can't open a private drop, so "@" never offers him there.
  assert.deepEqual(
    (await listPeople("private")).map((person) => person.id),
    ["owner", "root"],
  )
})

test("@ finds people by name without accents or case, and a % or _ in the query is just text", async () => {
  for (const [id, name] of [
    ["jose", "José Núñez"],
    ["zoe", "Zoë Ångström"],
    ["mara", "Mara Josephs"],
    ["deco", "Ana Bajose"],
    ["percent", "100% Ops"],
    ["under", "Ops_Bot"],
  ])
    sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run(id, name, `${id}@example.com`)
  sql.exec("INSERT INTO user (id, name, email, banned) VALUES ('jo', 'Josefina Gone', 'jo@example.com', 1)")
  const search = async (query, limit = 10) =>
    (await comments.options.people.search(query, limit, { user: null, subject: { kind: "page", id: "/drops" } })).map(
      (person) => person.id,
    )

  // A name that starts with it, then one with a word that does, then one that only contains it; never a banned one.
  assert.deepEqual(await search("jose"), ["jose", "mara", "deco"])
  assert.deepEqual(await search("JOSÉ"), ["jose", "mara", "deco"])
  assert.deepEqual(await search("nunez"), ["jose"])
  assert.deepEqual(await search("zoe angs"), ["zoe"])
  assert.deepEqual(await search("jose", 2), ["jose", "mara"])
  assert.deepEqual(await search("%"), ["percent"])
  assert.deepEqual(await search("s_b"), ["under"])
  assert.deepEqual(await search("", 3), ["percent", "deco", "bo"], "no query lists people by name")
})

test("compact initials find a participant and preserve their name and id on send", async () => {
  insertDrop("shared")
  insertDrop("private", { visibility: "private" })
  const name = "F. P. Silva"
  sql.prepare("UPDATE user SET name = ? WHERE id = 'bo'").run(name)
  state.identities.bo = { ...bo, name }
  state.who = who
  assert.deepEqual(await listPeople("shared", "fp"), [])
  state.who = state.identities.bo
  await comment("shared", { ...page, body: "Hi" })
  state.who = who
  assert.deepEqual(await listPeople("private", "fp"), [])
  assert.deepEqual(await listPeople("shared", "fp"), [{ id: "bo", name }])
  const compact = "F.P. Silva"
  sql.prepare("UPDATE user SET name = ? WHERE id = 'bo'").run(compact)
  state.identities.bo = { ...bo, name: compact }
  assert.equal(rankMentionName(name, foldName("p.")), 1)
  assert.equal(rankMentionName(compact, foldName("p.")), 1)
  assert.deepEqual(await listPeople("shared", "p."), [{ id: "bo", name: compact }])
  const sent = await comment("shared", { ...page, body: `@${compact} look`, mentions: ["bo"] })
  assert.deepEqual(sent.mentions, ["bo"])
})

test("a mention is an id the text names, of someone on the drop who may read it", async () => {
  insertDrop("private", { visibility: "private" })
  insertDrop("shared")
  state.who = bo
  await comment("shared", { ...page, body: "Hi" })
  state.who = who
  await assert.rejects(comment("private", { ...page, body: "@Bo Lind look", mentions: ["bo"] }), { status: 400 })
  await assert.rejects(comment("shared", { ...page, body: "Look", mentions: ["bo"] }), { status: 400 })
  await assert.rejects(
    comment("shared", { ...page, body: "@Root look", mentions: ["root"] }),
    { status: 400 },
    "the admin may read the drop but isn't on it",
  )
  const posted = await comment("shared", { ...page, body: "@Bo Lind look", mentions: ["bo"] })
  assert.deepEqual(posted.mentions, ["bo"])
  assert.deepEqual(threads()[1].messages[0].mentions, ["bo"])

  state.who = bo
  const answer = await reply(posted.id, { body: "On it, @Owner", mentions: ["owner"] })
  assert.deepEqual(answer.mentions, ["owner"])
})

test("its author edits a comment's words; nobody else does", async () => {
  insertDrop("shared")
  state.who = who
  const posted = await comment("shared", { ...page, body: "Frist" })
  const edit = (body, thread = posted.id) =>
    messagePatch(
      request(`/api/comments/${thread}/messages/${posted.messageId}`, {
        method: "PATCH",
        body,
        params: { id: thread, messageId: posted.messageId },
      }),
    )
  state.who = bo
  await assert.rejects(edit({ body: "Mine now" }), { status: 404 })
  state.who = who
  await assert.rejects(edit({ body: "Elsewhere" }, "thread_other"), { status: 404 })
  const edited = await edit({ body: "First" })
  assert.equal(edited.body, "First")
  assert.ok(edited.editedAt)
  assert.equal(threads()[0].messages[0].body, "First")
})

test("ViteHub's surfaces follow Drop's sharing: drop threads by the drop, Drop's own pages for admins", async () => {
  insertDrop("private", { visibility: "private" })
  insertDrop("shared", { access: "view" })
  const as = (person) => ({ id: person.userId, name: person.name, identity: person })
  const can = (user, action, subject) => comments.can({ user, action, subject })
  const drop = (id) => ({ kind: "drop", id })
  assert.equal(await can(as(who), "read", drop("private")), true)
  assert.equal(await can(as(bo), "read", drop("private")), false)
  assert.equal(await can(as(bo), "read", drop("shared")), true)
  assert.equal(await can(null, "read", drop("shared")), true, "a public link reads without an account")
  assert.equal(await comments.can({ user: null, action: "read", subject: drop("shared"), console: true }), false)
  assert.equal(
    await comments.can({ user: null, action: "read", subject: { kind: "page", id: "/about" }, console: true }),
    true,
  )
  assert.equal(await can(null, "write", drop("shared")), false, "a view link takes no guest comments")
  assert.equal(await can(as(who), "delete", drop("private")), true)
  assert.equal(await can(as(bo), "delete", drop("shared")), false, "only managers delete other people's words")
  assert.equal(await can(as(bo), "read", { kind: "page", id: "/drops" }), false)
  assert.equal(await can(as(admin), "read", { kind: "page", id: "/drops" }), true)
  assert.equal(await can({ id: "guest:1", name: "Guest", guest: true }, "write", drop("shared")), false)
})

test("the Console inbox lists everyone's page threads without disclosing drops shared by link", async () => {
  insertDrop("private", { visibility: "private" })
  insertDrop("shared", { access: "view" })
  const { store } = await commentsRuntime()
  for (const [threadId, kind, id, author] of [
    ["one", "page", "/pricing", { userId: "site-access:reader", name: "Reader" }],
    ["two", "page", "/about", who],
    ["secret", "drop", "private", who],
    ["link", "drop", "shared", bo],
    ["site", "site", "shared", who],
  ]) {
    await store.createThread({
      threadId,
      id: threadId + "-message",
      body: threadId,
      attachments: [],
      mentions: [],
      now: 1,
      author: { id: author.userId, name: author.name },
      anchor: { kind: "page" },
      subject: { kind, id },
      scope: kind === "page" ? "site" : `${kind}:${id}`,
    })
  }
  defineCommentsPlugin({
    comments,
    database: async () => state.db,
    overlay: false,
    siteVisitor: async (req) =>
      req.headers.get("cookie") === "site=reader"
        ? { id: "reader", name: "Reader", kind: "member", roles: ["comments-read", "comments-write"] }
        : undefined,
  })({})
  let dualSession
  try {
    state.who = bo
    const api = createCommentsHandler({ comments, realtime: false })
    const posted = await api.fetch(
      new Request("https://drop.example/_vitehub/comments/threads", {
        method: "POST",
        headers: { cookie: "site=reader", origin: "https://drop.example", "content-type": "application/json" },
        body: JSON.stringify({ page: "/pricing", body: "Posted with both sessions" }),
      }),
    )
    assert.equal(posted.status, 200, await posted.clone().text())
    const { data } = await posted.json()
    dualSession = data
    assert.equal(dualSession.author.id, bo.userId)
  } finally {
    state.who = null
  }
  const { default: authorize } = await import("../../server/console-authorize.ts")
  const inbox = (user) => async (name, input) => {
    const event = request(`/_vitehub/rpc/${name}`, { method: "POST", body: input })
    const grant = await authorize({ via: "console", key: "TEST", user, request: event.req })
    assert.ok(typeof grant === "object" && "sections" in grant)
    const access = { sections: grant.sections, user, via: "console", mode: "token" }
    const operation = commentsOperations.find((op) => op.name === name)
    if (operation.kind !== "read" && !access.sections.includes("comments")) {
      throw Object.assign(new Error("The Comments section is read-only"), { status: 403 })
    }
    return operation.run(input, { app: { access, event, request: event.req, surface: "console", user } })
  }
  const call = inbox({ id: "reader", email: bo.email, emailVerified: true })
  assert.deepEqual(
    (await call("comments.list", {})).map(({ id }) => id),
    [dualSession.id, "two", "one"],
  )
  assert.deepEqual(
    (await call("comments.list", { mine: true })).map(({ id }) => id),
    [dualSession.id, "one"],
  )
  assert.deepEqual(
    (
      await call("comments.list", {
        mine: true,
        limit: 1,
        before: { id: dualSession.id, updatedAt: dualSession.updatedAt },
      })
    ).map(({ id }) => id),
    ["one"],
  )
  const unverified = inbox({ id: "reader", email: bo.email })
  assert.deepEqual(
    (await unverified("comments.list", { mine: true })).map(({ id }) => id),
    ["one"],
  )
  sql.prepare("UPDATE user SET email_verified = 0 WHERE id = ?").run(bo.userId)
  assert.deepEqual(
    (await call("comments.list", { mine: true })).map(({ id }) => id),
    ["one"],
  )
  assert.equal((await call("comments.threads", {})).threads.length, 3)
  assert.deepEqual(await call("comments.list", { subject: { kind: "drop", id: "shared" } }), [])
  assert.equal(await call("comments.get", { threadId: "link" }), null)
  const ownSession = await call("comments.session", { threadId: "one" })
  assert.deepEqual(ownSession.capabilities.edit, [])
  await assert.rejects(call("comments.edit", { threadId: "one", messageId: "one-message", body: "Changed" }), {
    status: 403,
  })
  assert.equal((await call("comments.get", { threadId: "one" })).messages[0].body, "one")
  await assert.rejects(call("comments.reply", { threadId: "one", body: "Reply" }), { status: 403 })
  await assert.rejects(call("comments.resolve", { threadId: "two" }), { status: 403 })
  await assert.rejects(call("comments.users", { query: "Bo", threadId: "one" }), { status: 403 })
  assert.equal((await call("comments.session", { subject: { kind: "page", id: "/pricing" } })).canWrite, false)
})

test("a file sent through ViteHub's upload becomes an image of the drop, out of its lists, and reads back", async () => {
  insertDrop("shared")
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    ),
  )
  const id = await storeCommentFile(
    { name: "shot.png", size: png.byteLength, data: png },
    { kind: "drop", id: "shared" },
    bo,
  )
  const row = sql.prepare("SELECT kind, parent_id, owner_id, content_type FROM drops WHERE id = ?").get(id)
  assert.deepEqual({ ...row }, { kind: "image", parent_id: "shared", owner_id: "owner", content_type: "image/png" })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM comment_attachments WHERE drop_id = ?").get(id).n, 1)
  // ViteHub's GET /attachments/<id> reads it back with its type, once it checked the reader may read a thread with it.
  const file = await comments.options.readAttachment(id, { user: null, thread: {} })
  assert.equal(file.type, "image/png")
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png)
  assert.equal(await comments.options.readAttachment("missing", { user: null, thread: {} }), null)
  await assert.rejects(
    storeCommentFile({ name: "a.txt", size: 2, data: new Uint8Array([104, 105]) }, { kind: "drop", id: "shared" }, bo),
    { status: 400 },
  )
  insertDrop("private", { visibility: "private" })
  await assert.rejects(
    storeCommentFile({ name: "shot.png", size: png.byteLength, data: png }, { kind: "drop", id: "private" }, bo),
    { status: 404 },
  )
})

test("page Comments access does not grant read access to a private Drop's attachments", async () => {
  insertDrop("private", { visibility: "private" })
  insertDrop("image", { parent_id: "private", kind: "image", content_type: "image/png" })
  const subject = { kind: "page", id: "/drops" }
  const visitor = { id: "site-access:member", name: "Console Member" }
  const read = (user) => comments.options.readAttachment("image", { user, thread: { subject } })
  assert.equal(await comments.can({ user: visitor, action: "read", subject, console: true }), true)
  assert.equal(await read(visitor), null)

  const owner = await read({ id: who.userId, name: who.name, identity: who })
  assert.equal(owner?.type, "image/png")
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run("private")
  assert.equal((await read(visitor))?.type, "image/png")
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = ?").run("private")
  assert.equal(await read(visitor), null)
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run("image")
  assert.equal(await read(visitor), null, "the image's own share cannot override the parent check")
})

test("an authorized page upload stores its own blob and checks permissions before storage", async (t) => {
  // Use the pinned runtime and filesystem driver so unsupported write options cannot pass a permissive stub.
  const base = await mkdtemp(join(tmpdir(), "drop-page-image-"))
  setBlobRuntimeConfig({ store: { driver: "fs", base } })
  vi.spyOn(state.blob, "put").mockImplementation((...args) => blob.put(...args))
  vi.spyOn(state.blob, "get").mockImplementation((...args) => blob.get(...args))
  t.onTestFinished(async () => {
    vi.restoreAllMocks()
    setBlobRuntimeConfig(undefined)
    await rm(base, { recursive: true, force: true })
  })
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    ),
  )
  const as = (person) => ({ id: person.userId, name: person.name, identity: person })
  const subject = { kind: "page", id: "/d/gv3sp2a5m1t4/vitehub-console-prototype" }
  const store = (user, file = { name: "shot.png", size: png.byteLength, data: png }) =>
    comments.options.storeAttachment(file, { user, subject })
  const drops = () => sql.prepare("SELECT count(*) AS n FROM drops").get().n
  const before = drops()

  const key = await store(as(admin))
  assert.match(key, /^comments\/page\/[\da-f-]{36}\/shot\.png$/)
  assert.equal(drops(), before, "no image drop: a page has no drop to keep it under")
  const file = await comments.options.readAttachment(key, { user: null, thread: {} })
  assert.equal(file.type, "image/png")
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png)

  // Its name follows its bytes, not what the browser called it.
  assert.match(await store(as(admin), { name: "photo.gif", size: png.byteLength, data: png }), /\/photo\.png$/)
  await assert.rejects(store(as(admin), { name: "a.txt", size: 2, data: new Uint8Array([104, 105]) }), { status: 400 })
  await assert.rejects(store(as(admin), { name: "big.png", size: 5 * 1024 * 1024, data: png }), { status: 413 })
  const api = createCommentsHandler({ comments, realtime: false })
  const upload = () =>
    api.fetch(
      new Request("https://drop.example/_vitehub/comments/attachments", {
        method: "POST",
        headers: { origin: "https://drop.example", "content-type": "application/json" },
        body: JSON.stringify({
          subject,
          name: "shot.png",
          type: "image/png",
          data: Buffer.from(png).toString("base64"),
        }),
      }),
    )
  for (const person of [bo, who, null]) {
    state.who = person
    assert.equal((await upload()).status, 403)
  }
  state.who = admin
  assert.equal((await upload()).status, 200)

  // Only keys of that exact shape read from the store; anything else is still an image drop's id.
  for (const other of [
    key.replace("comments/page/", "comments/"),
    `${key}/x.png`,
    key.replace(/[\da-f]{8}-/, "../../aa-"),
    key.replace(".png", ".svg"),
  ])
    assert.equal(await comments.options.readAttachment(other, { user: null, thread: {} }), null)
})

test("@ distinguishes homonyms before their first message and retains the original recipient across renames", async () => {
  insertDrop("shared")
  state.mode = "team"
  state.who = who
  sql.exec(`UPDATE user SET name = 'Bo Lind', username = 'second' WHERE id = 'root';
    UPDATE user SET username = 'lindy', image = '/avatars/bo.png' WHERE id = 'bo'`)
  assert.deepEqual(await listPeople("shared", "LINdY"), [
    { id: "bo", name: "Bo Lind", username: "lindy", image: "/avatars/bo.png" },
  ])
  assert.deepEqual(
    (await listPeople("shared", "Bo")).map(({ username }) => username),
    ["lindy", "second"],
  )
  const sent = await comment("shared", { ...page, body: "@lindy review", mentions: ["bo"] })
  assert.deepEqual(sent.mentionNames, { bo: "lindy" })
  assert.equal(sent.people[0].username, "lindy")
  sql.exec("UPDATE user SET username = 'new' WHERE id = 'bo'; UPDATE user SET username = 'lindy' WHERE id = 'root'")
  await assert.rejects(reply(sent.id, { body: "@lindy stale", mentions: ["bo"] }), { status: 400 })
  const edited = await within(
    messagePatch,
    request(`/api/comments/${sent.id}/messages/${sent.messageId}`, {
      method: "PATCH",
      body: { body: "@lindy review again", mentions: ["bo"] },
      params: { id: sent.id, messageId: sent.messageId },
    }),
  )
  assert.deepEqual(edited.mentions, ["bo"])
  assert.deepEqual(edited.mentionNames, { bo: "lindy" })
})
