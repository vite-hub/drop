// The owner feed a program on the owner's machine polls, with Drop's real OAuth provider on the test database.
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { admin } from "better-auth/plugins"
import { H3Event, toResponse } from "vite-hub/server"
import { mcpOAuth, verifyMcpRequest } from "@vite-hub/auth/mcp"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import {
  flushComments,
  insertDrop,
  insertVersion,
  migrate,
  queries,
  reset,
  settle,
  sql,
  state,
} from "../cost/harness.mjs"

const { default: schema } = await import("../../server/databases/default/index.ts")
const { dropOAuth, everyplaceGrant, notesResource } = await import("../../server/utils/oauth-resources.ts")
const { default: feedGet } = await import("../../server/api/agent/feed/index.get.ts")
const { default: ackPost } = await import("../../server/api/agent/feed/ack.post.ts")
const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: messagePost } = await import("../../server/api/drops/[id]/agent/messages/index.post.ts")
const { default: messageDelete } = await import("../../server/api/drops/[id]/agent/messages/[messageId].delete.ts")
const { default: sessionPut } = await import("../../server/api/drops/[id]/agent/session.put.ts")
const { default: sendPost } = await import("../../server/api/inbox/index.post.ts")
const { default: replyPost } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: decisionDelete } = await import("../../server/api/drops/[id]/decision.delete.ts")
const { default: decisionPut } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: membersOnly } = await import("../../server/middleware/0.2.members-only.ts")
const { default: byePost } = await import("../../server/api/agent/feed/bye.post.ts")
const { default: agentsGet } = await import("../../server/api/agents/index.get.ts")
const { default: everyplaceDelete } = await import("../../server/api/agents/everyplace.delete.ts")
const { default: agentRoom } = await import("../../server/realtime/agent.ts")
const { default: agentsDelete } = await import("../../server/api/agents/[id].delete.ts")
const { default: agentGet } = await import("../../server/api/drops/[id]/agent/index.get.ts")
const { agentFeedStore, connect, closeAgentFeedOnRoleLoss } = await import("../../server/utils/agent-feed.ts")
const { answerAgentMessage } = await import("../../server/utils/agent-thread.ts")
const { authRequest } = await import("../../server/utils/logs.ts")

const DROP = "https://drop.example"
const FEED = `${DROP}/api/agent/feed`
const redirect = "http://127.0.0.1:4100/callback"
const SECRET = "Ship the purple one"

migrate()
reset()

const auth = betterAuth({
  baseURL: DROP,
  secret: "test-only-secret-at-least-thirty-two-characters",
  database: drizzleAdapter(state.db, { provider: "sqlite", schema: schema.schema }),
  emailAndPassword: { enabled: true },
  plugins: [admin(), ...mcpOAuth(dropOAuth(DROP))],
  databaseHooks: { user: { update: { after: closeAgentFeedOnRoleLoss } } },
})
state.auth = auth

const call = (path, { body, form, cookie } = {}) =>
  auth.handler(
    new Request(`${DROP}/api/auth${path}`, {
      method: body || form ? "POST" : "GET",
      headers: {
        origin: DROP,
        ...(cookie ? { cookie } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
    }),
  )

async function signUp(name) {
  const email = `${name.toLowerCase()}@example.com`
  const response = await call("/sign-up/email", { body: { name, email, password: "a-long-local-password" } })
  assert.equal(response.status, 200, await response.clone().text())
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")
  const { id } = (await response.json()).user
  return { cookie, who: { userId: id, name, email, image: null, actorKind: "browser", actorName: name, teams: {} } }
}
const ada = await signUp("Ada")
const bob = await signUp("Bob")

async function register(name = "Machine") {
  const registered = await call("/oauth2/register", {
    body: {
      client_name: name,
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  })
  assert.equal(registered.status, 201, await registered.clone().text())
  return (await registered.json()).client_id
}
const clientId = await register()

async function link({ cookie }, resource, client = clientId) {
  const verifier = randomBytes(32).toString("base64url")
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: redirect,
    scope: "openid profile email offline_access",
    state: "feed",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource,
  })
  let back = new URL((await call(`/oauth2/authorize?${query}`, { cookie })).headers.get("location"), DROP)
  if (back.pathname === "/oauth") {
    const consent = await call("/oauth2/consent", { cookie, body: { accept: true, oauth_query: back.search.slice(1) } })
    back = new URL((await consent.json()).url)
  }
  const issued = await call("/oauth2/token", {
    form: {
      grant_type: "authorization_code",
      client_id: client,
      code: back.searchParams.get("code"),
      code_verifier: verifier,
      redirect_uri: redirect,
      resource,
    },
  })
  const body = await issued.json()
  assert.equal(issued.status, 200, JSON.stringify(body))
  return body.access_token
}
const adaToken = await link(ada, FEED)
const bobToken = await link(bob, FEED)
const mcpToken = await link(ada, `${DROP}/mcp`)

const role = (person, name) => {
  person.who = { ...person.who, role: name }
  state.identities = { ...state.identities, [person.who.userId]: person.who }
  sql.prepare("UPDATE user SET role = ? WHERE id = ?").run(name, person.who.userId)
}

beforeEach(() => {
  sql.exec("DELETE FROM agent_feed_events; DELETE FROM agent_feed_listeners; DELETE FROM drops")
  state.notices.length = 0
  state.closedRooms.length = 0
  role(ada, "admin")
  role(bob, "member")
  state.who = null
  state.members = ""
  insertDrop("inbox", { kind: "folder", blob_key: null, owner_id: ada.who.userId, visibility: "private" })
  sql.prepare("INSERT INTO inbox_follows (user_id, folder_id, at, queue) VALUES (?, 'inbox', 1, 1)").run(ada.who.userId)
  card("card", { parent_id: "inbox" })
})
const quiet = async () => {
  await flushComments()
  await settle()
}

afterEach(async () => {
  vi.useRealTimers()
  await quiet()
})

const card = (id, overrides = {}) =>
  insertDrop(id, {
    owner_id: ada.who.userId,
    visibility: "private",
    version: 3,
    publisher_id: ada.who.userId,
    agent: JSON.stringify({ harness: "Agent", session: { thread: "session-1" } }),
    decisions: JSON.stringify([{ id: "color", question: "Which color?", options: [{ title: "Red" }] }]),
    ...overrides,
  })

function request(path, { method = "GET", token, body, id, headers } = {}) {
  const event = new H3Event(
    new Request(`${DROP}${path}`, {
      method,
      headers: {
        ...headers,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return event
}
async function reply(handler, event) {
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  const response = await toResponse(value, event)
  const text = await response.text()
  return { status: response.status, headers: response.headers, text, body: text ? JSON.parse(text) : null }
}
const poll = ({ token = adaToken, after = 0, wait = 0, machine = "laptop", starts, id } = {}) =>
  reply(
    feedGet,
    request(
      `/api/agent/feed?${new URLSearchParams({ after, wait, machine, ...(starts && { starts }), ...(id && { id }) })}`,
      { token },
    ),
  )
const ack = (body, token = adaToken) => reply(ackPost, request("/api/agent/feed/ack", { method: "POST", token, body }))
const bye = (body, token = adaToken) => reply(byePost, request("/api/agent/feed/bye", { method: "POST", token, body }))

const commentOn = (id, person, version) => {
  state.who = person.who
  const body = { kind: "page", selector: "", ox: 0, oy: 0, body: SECRET }
  return commentsPost(
    request(`/api/drops/${id}/comments${version ? `?v=${version}` : ""}`, { method: "POST", body, id }),
  )
}
const answer = (id, person) => {
  state.who = person.who
  const body = { question: "color", options: [0], text: SECRET, message: true }
  return decisionPut(request(`/api/drops/${id}/decision`, { method: "PUT", body, id }))
}

test("a member's token gets 403, no token or another resource's token gets 401", async () => {
  const member = await poll({ token: bobToken })
  assert.equal(member.status, 403)
  assert.equal(member.body.data.code, "ADMIN_REQUIRED")
  const body = { id: "x", status: "working" }
  assert.equal((await ack(body, bobToken)).status, 403)
  for (const token of ["", mcpToken]) {
    assert.equal((await poll({ token })).status, 401)
    assert.equal((await ack(body, token)).status, 401)
  }
})

test("a feed token opens neither MCP nor the notes", async () => {
  const headers = { authorization: `Bearer ${adaToken}` }
  const opens = async (resource) => {
    const [error] = await verifyMcpRequest(new Request(resource, { headers }), { auth, resource })
    return !error
  }
  assert.deepEqual(
    [await opens(FEED), await opens(`${DROP}/mcp`), await opens(notesResource(DROP))],
    [true, false, false],
  )
})

test("a members-only Drop lets both routes check their own token", async () => {
  state.members = "ada@example.com"
  for (const path of ["/api/agent/feed", "/api/agent/feed/ack", "/api/agent/feed/bye"])
    assert.equal(await membersOnly(request(path)), undefined)
})

test("poll distinguishes an ordinary comment and a private message for the same session", async () => {
  const comment = await commentOn("card", ada)
  const id = "card"
  await sessionPut(request("/api/drops/card/agent/session", { method: "PUT", id, body: { session: "session-1" } }))
  const body = { body: SECRET, requestId: crypto.randomUUID() }
  const { message } = await messagePost(request("/api/drops/card/agent/messages", { method: "POST", id, body }))
  const result = await poll()
  assert.deepEqual(
    result.body.events.map(({ kind, messageId, session }) => [kind, messageId, session]),
    [
      ["comment", comment.messageId, "session-1"],
      ["private-message", message.id, "session-1"],
    ],
  )
  assert.ok(!result.text.includes(SECRET))
})

test("an owner's comment on an Inbox drop gives one event, with ids and no text", async () => {
  const comment = await commentOn("card", ada)
  const { status, body, text } = await poll()
  assert.equal(status, 200)
  assert.equal(body.events.length, 1)
  const [event] = body.events
  assert.deepEqual(event, {
    seq: event.seq,
    id: event.id,
    kind: "comment",
    dropId: "card",
    version: 3,
    messageId: comment.messageId,
    session: "session-1",
    createdAt: new Date(event.createdAt).toISOString(),
  })
  assert.equal(body.cursor, event.seq)
  assert.ok(!text.includes(SECRET))
  assert.ok(!JSON.stringify(sql.prepare("SELECT * FROM agent_feed_events").all()).includes(SECRET))
})

test("comments on archived versions only expose the owner's session from that version", async () => {
  for (const [version, publisher] of [
    [1, bob],
    [2, ada],
  ]) {
    insertVersion("card", version, {
      publisher_id: publisher.who.userId,
      agent: JSON.stringify({ harness: "Agent", session: { thread: `archived-${version}` } }),
    })
    await commentOn("card", ada, version)
  }
  const { events } = (await poll()).body
  assert.deepEqual(
    events.map(({ version, session }) => ({ version, session })),
    [
      { version: 1, session: null },
      { version: 2, session: "archived-2" },
    ],
  )
})

test("an owner's reply gives its own event, an agent's reply in the owner's name gives none", async () => {
  const thread = await commentOn("card", ada)
  const send = () =>
    replyPost(request(`/api/comments/${thread.id}/replies`, { method: "POST", body: { body: SECRET }, id: thread.id }))
  const answered = await send()
  state.who = { ...ada.who, actorKind: "agent", actorName: "Claude Code" }
  await send()
  const { events } = (await poll()).body
  assert.deepEqual(
    events.map((event) => event.messageId),
    [thread.messageId, answered.id],
  )
})

test("no write by an agent session, its own or another, gives an event, and the owner's next comment still does", async () => {
  const thread = await commentOn("card", ada)
  const { cursor } = (await poll()).body
  const id = "card"
  for (const session of ["session-1", "session-2"]) {
    state.who = { ...ada.who, actorKind: "agent", actorName: "Codex" }
    const agent = { harness: "Claude Code", session: { thread: session } }
    const body = { body: SECRET, agent }
    const writes = await Promise.all([
      commentsPost(
        request(`/api/drops/${id}/comments`, {
          method: "POST",
          body: { ...body, kind: "page", selector: "", ox: 0, oy: 0 },
          id,
        }),
      ),
      replyPost(request(`/api/comments/${thread.id}/replies`, { method: "POST", body, id: thread.id })),
      sendPost(request("/api/inbox", { method: "POST", body: { kind: "review", body: SECRET, dropId: id } })),
    ])
    assert.ok(writes.every((written) => written.id))
    const refused = [
      await reply(
        decisionPut,
        request(`/api/drops/${id}/decision`, { method: "PUT", body: { question: "color", options: [0], agent }, id }),
      ),
      await reply(
        messagePost,
        request(`/api/drops/${id}/agent/messages`, {
          method: "POST",
          body: { ...body, requestId: crypto.randomUUID() },
          id,
        }),
      ),
    ]
    assert.deepEqual(
      refused.map(({ status }) => status),
      [403, 403],
    )
  }
  assert.equal((await poll({ after: cursor })).status, 204)
  const owner = await commentOn("card", ada)
  assert.deepEqual(
    (await poll({ after: cursor })).body.events.map(({ messageId, session }) => [messageId, session]),
    [[owner.messageId, "session-1"]],
  )
})

test("an owner's answer on an Inbox drop gives one event with its question", async () => {
  await answer("card", ada)
  const { body, text } = await poll()
  assert.equal(body.events.length, 1)
  const [{ kind, dropId, questionId, session }] = body.events
  assert.deepEqual(
    { kind, dropId, questionId, session },
    { kind: "decision", dropId: "card", questionId: "color", session: "session-1" },
  )
  assert.ok(!text.includes(SECRET))
})

test("withdrawing an answer only notifies the session when a pick was removed", async () => {
  await answer("card", ada)
  const { cursor } = (await poll()).body
  const clear = () =>
    decisionDelete(request("/api/drops/card/decision?v=3&question=color", { method: "DELETE", id: "card" }))
  await clear()
  await clear()
  const { events } = (await poll({ after: cursor })).body
  assert.deepEqual(
    events.map(({ kind, version, questionId }) => ({ kind, version, questionId })),
    [{ kind: "decision", version: 3, questionId: "color" }],
  )
})

const vote = (person, answer, key = crypto.randomUUID()) => {
  state.who = person.who
  const headers = { "idempotency-key": key, "x-drop-account": person.who.userId }
  const body = { question: "color", ...answer }
  return decisionPut(request("/api/drops/card/decision?v=3", { method: "PUT", body, id: "card", headers }))
}

const delivered = async () => {
  const { events, cursor } = (await poll()).body
  for (const { id } of events) await ack({ id, status: "delivered", session: "session-1" })
  return { events, cursor }
}

test("the same vote sent again after it woke the session wakes nobody", async () => {
  const key = crypto.randomUUID()
  await vote(ada, { options: [0], text: "Darker" }, key)
  const first = await delivered()
  assert.equal(first.events.length, 1)
  sql.exec("DELETE FROM vitehub_idempotency_keys")
  await vote(ada, { options: [0], text: "Darker" }, key)
  await vote(ada, { options: [0], text: "Darker" })
  assert.equal((await poll({ after: first.cursor })).status, 204)
})

test("two identical votes at the same moment wake the session once", async () => {
  await Promise.all([vote(ada, { options: [0], text: "Darker" }), vote(ada, { options: [0], text: "Darker" })])
  assert.equal((await poll()).body.events.length, 1)
})

test("a retry of a vote whose wake was never recorded wakes the session", async () => {
  await vote(ada, { options: [0], text: "Darker" })
  sql.exec("DELETE FROM agent_feed_events")
  await vote(ada, { options: [0], text: "Darker" })
  assert.equal((await poll()).body.events.length, 1)
})

test("a different answer a second after the session read the first wakes it again", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  await vote(ada, { options: [0] })
  const first = await delivered()
  vi.setSystemTime(Date.now() + 1_000)
  await vote(ada, { options: [0], text: "Darker" })
  const { events } = (await poll({ after: first.cursor })).body
  assert.deepEqual(
    events.map(({ kind, questionId }) => ({ kind, questionId })),
    [{ kind: "decision", questionId: "color" }],
  )
})

test("changes before the computer picks up the vote wake the session once", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  await vote(ada, { options: [0] })
  vi.setSystemTime(Date.now() + 60_000)
  await vote(ada, { options: [0], text: "Darker" })
  await vote(ada, { options: [0], text: "Lighter" })
  assert.equal((await poll()).body.events.length, 1)
})

test("an agent can't vote, so it wakes nobody", async () => {
  state.who = { ...ada.who, actorKind: "agent", actorName: "Claude Code" }
  const refused = await reply(
    decisionPut,
    request("/api/drops/card/decision?v=3", { method: "PUT", body: { question: "color", options: [0] }, id: "card" }),
  )
  assert.equal(refused.status, 403)
  assert.equal((await poll()).status, 204)
})

test("a session someone else declared, or none, is null", async () => {
  card("plain", { parent_id: "inbox", agent: null })
  card("theirs", { parent_id: "inbox", publisher_id: bob.who.userId })
  await commentOn("plain", ada)
  await commentOn("theirs", ada)
  const { events } = (await poll()).body
  assert.deepEqual(
    events.map(({ dropId, session }) => ({ dropId, session })),
    [
      { dropId: "plain", session: null },
      { dropId: "theirs", session: null },
    ],
  )
})

test("another author, a drop outside the Inbox and an owner who isn't an admin give none", async () => {
  sql.exec("UPDATE drops SET share = 'public_comment' WHERE id = 'card'")
  await commentOn("card", bob)
  await answer("card", bob)
  card("outside")
  await commentOn("outside", ada)
  await answer("outside", ada)
  role(ada, "member")
  await commentOn("card", ada)
  await answer("card", ada)
  role(ada, "admin")
  assert.equal((await poll()).status, 204)
})

test("an event nobody acknowledged comes back after 60 s and not before", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  await commentOn("card", ada)
  const first = (await poll()).body
  const again = () => poll({ after: first.cursor })
  assert.equal((await again()).status, 204)
  assert.equal((await poll()).status, 204)
  vi.setSystemTime(Date.now() + 59_000)
  assert.equal((await again()).status, 204)
  vi.setSystemTime(Date.now() + 1_000)
  const later = await again()
  assert.deepEqual(later.body, first)
})

test("an ack takes the event off the feed, can repeat, and never reaches another owner's event", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  await commentOn("card", ada)
  const [{ id }] = (await poll()).body.events
  const body = { id, status: "delivered", via: "cli", session: "session-2" }
  role(bob, "admin")
  assert.equal((await ack(body, bobToken)).status, 404)
  assert.deepEqual((await ack(body)).body, { recorded: true, status: "delivered" })
  assert.equal((await ack(body)).status, 200)
  assert.equal((await ack({ id, status: "sent" })).status, 400)
  const row = sql.prepare("SELECT status, via, session FROM agent_feed_events").get()
  assert.deepEqual({ ...row }, { status: "delivered", via: "cli", session: "session-2" })
  vi.setSystemTime(Date.now() + 61_000)
  assert.equal((await poll()).status, 204)
})

test("a turn that ended sticks after delivered or working, and a reply or a cancel wins over it", async () => {
  await commentOn("card", ada)
  const [{ id }] = (await poll()).body.events
  const ended = { id, status: "ended" }
  assert.equal((await ack(ended, bobToken)).status, 403)
  assert.equal((await ack(ended, "")).status, 401)
  const status = () => sql.prepare("SELECT status FROM agent_feed_events").get().status
  assert.deepEqual((await ack(ended)).body, { recorded: true, status: "sent" })
  for (const from of ["delivered", "queued", "working"]) {
    sql.prepare("UPDATE agent_feed_events SET status = ?").run(from)
    assert.deepEqual((await ack(ended)).body, { recorded: true, status: "ended" })
    assert.equal(status(), "ended")
  }
  for (const final of ["replied", "cancelled"]) {
    sql.prepare("UPDATE agent_feed_events SET status = ?").run(final)
    assert.deepEqual((await ack(ended)).body, { recorded: true, status: final })
    assert.deepEqual((await ack({ id, status: "delivered", session: "session-2" })).body, {
      recorded: true,
      status: final,
    })
    assert.equal(status(), final)
  }
})

test("a match that names how a message was queued skips one queued another way", async () => {
  await connect.add({ owner: ada.who.userId, kind: "decision", dropId: "card", version: 1, session: null })
  const [{ id }] = (await poll()).body.events
  sql.prepare("UPDATE agent_feed_events SET status = 'queued', via = 't3'").run()
  const match = { ids: [id], status: ["queued"], via: "cli" }
  assert.deepEqual(await agentFeedStore.find(null, match), [])
  assert.deepEqual(await agentFeedStore.update(null, match, { status: "cancelled" }), [])
  assert.equal(sql.prepare("SELECT status FROM agent_feed_events").get().status, "queued")
})

test("at most 20 events come at once, oldest first", async () => {
  for (let version = 1; version <= 21; version++)
    await connect.add({ owner: ada.who.userId, kind: "decision", dropId: "card", version, session: null })
  const first = (await poll()).body
  assert.deepEqual(
    first.events.map((event) => event.version),
    Array.from({ length: 20 }, (_, index) => index + 1),
  )
  const rest = (await poll({ after: first.cursor })).body
  assert.deepEqual(
    rest.events.map((event) => event.version),
    [21],
  )
})

test("a waiting poll answers with an event that arrives meanwhile", async () => {
  const waiting = poll({ wait: 10 })
  await commentOn("card", ada)
  assert.equal((await waiting).body.events.length, 1)
})

const listening = (who = ada) => connect.listening(who.who.userId)

test("a computer listens while it read the feed in the last 90 s, and stops at once when it says bye", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  state.realtime = false
  try {
    assert.equal(await listening(), false)
    assert.equal((await poll({ id: "one" })).status, 204)
    assert.equal(await listening(), true)
    assert.equal(await listening(bob), false)
    vi.setSystemTime(Date.now() + 91_000)
    assert.equal(await listening(), false)
    await poll({ id: "one" })
    assert.equal((await bye({ id: "one" })).status, 204)
    assert.equal(await listening(), false)
    assert.equal((await bye({ id: "one" }, bobToken)).status, 403)
  } finally {
    delete state.realtime
  }
})

test("an open socket keeps a computer listening without reads, and only while Drop has realtime", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() })
  await poll({ id: "one" })
  vi.setSystemTime(Date.now() + 91_000)
  state.connections = { [`${ada.who.userId}/one`]: 1 }
  try {
    assert.equal(await listening(), true)
    state.realtime = false
    assert.equal(await listening(), false)
    delete state.realtime
    state.connections = {}
    assert.equal(await listening(), false)
  } finally {
    delete state.connections
    delete state.realtime
  }
})

test("the schedule fails an event nobody took in 10 minutes and ends a turn nobody ended in two hours", async () => {
  const { default: sweep } = await import("../../server/schedules/agent-feed.ts")
  await commentOn("card", ada)
  await answer("card", ada)
  const [, { id }] = (await poll()).body.events
  await ack({ id, status: "working" })
  const statuses = () =>
    sql
      .prepare("SELECT status FROM agent_feed_events ORDER BY seq")
      .all()
      .map((row) => row.status)
  await sweep.run({ scheduledAt: new Date(Date.now() + 9 * 60_000) })
  assert.deepEqual(statuses(), ["sent", "working"])
  await sweep.run({ scheduledAt: new Date(Date.now() + 11 * 60_000) })
  assert.deepEqual(statuses(), ["failed", "working"])
  await sweep.run({ scheduledAt: new Date(Date.now() + 2 * 60 * 60_000 + 1_000) })
  assert.deepEqual(statuses(), ["failed", "ended"])
})

const startEvent = () =>
  connect.add({ owner: ada.who.userId, kind: "start", dropId: "card", version: 3, session: null, project: "x" })

test("a start event skips a computer that reports it may not start, and waits for one that may", async () => {
  await poll({ id: "laptop", starts: "0" })
  await poll({ id: "desktop", starts: "1" })
  await startEvent()
  assert.equal((await poll({ id: "laptop", starts: "0" })).status, 204)
  assert.equal((await poll({ id: "desktop", starts: "1" })).body.events[0].kind, "start")
  assert.equal((await poll({ starts: "yes" })).status, 400)
})

test("the machines routes are gone", () => {
  for (const file of ["index.get.ts", "index.patch.ts", "index.delete.ts"])
    assert.equal(existsSync(new URL(`../../server/api/agent/machines/${file}`, import.meta.url)), false)
})

const joinRoom = async (token, room = ada.who.userId, query = "machine=laptop&id=one", headers) => {
  const event = request(`/_vitehub/realtime/agent/${room}?${query}&notices=1`, { token, headers })
  const user = await agentRoom.identify({ definition: "agent", event, request: event.req })
  return { user, allowed: agentRoom.authorize({ user, documentId: room, mode: "read", event, request: event.req }) }
}
const feedNotices = () =>
  state.notices
    .filter(({ definition }) => definition === "agent")
    .map(({ body, ...notice }) => ({
      ...notice,
      body: { type: body.type, known: ids().includes(body.id) },
      users: notice.users.toSorted(),
    }))
const ids = () =>
  sql
    .prepare("SELECT id FROM agent_feed_events")
    .all()
    .map((row) => row.id)

test("a computer that names itself in the listener header joins as the listener the feed reads", async () => {
  const joined = (header) => joinRoom(adaToken, ada.who.userId, "machine=laptop", { "everyplace-listener": header })
  assert.deepEqual((await joined(" one ")).user, { id: `${ada.who.userId}/one` })
  assert.equal((await joined("x".repeat(81))).user, null)
})

test("the feed names the owner's room when Drop has realtime, and no room without it", async () => {
  assert.equal((await poll()).headers.get("agent-feed-room"), ada.who.userId)
  state.realtime = false
  try {
    assert.equal((await poll()).headers.get("agent-feed-room"), null)
  } finally {
    delete state.realtime
  }
})

test("only the owner's admin feed token joins the owner's room, as the computer it names", async () => {
  const mine = await joinRoom(adaToken)
  assert.deepEqual(mine, { user: { id: `${ada.who.userId}/one` }, allowed: true })
  assert.deepEqual((await joinRoom(adaToken, ada.who.userId, "machine=desktop")).user, { id: `${ada.who.userId}/-` })
  assert.deepEqual(await joinRoom(adaToken, ada.who.userId, "id=one"), mine)
  assert.equal((await joinRoom(adaToken, bob.who.userId)).allowed, false)
  assert.equal((await joinRoom(bobToken)).allowed, false)
  role(bob, "admin")
  assert.deepEqual(await joinRoom(bobToken), { user: { id: `${bob.who.userId}/one` }, allowed: false })
  for (const token of ["", mcpToken]) assert.deepEqual(await joinRoom(token), { user: null, allowed: false })
})

test("a feed write in a request leaves the notice to run after the response", async () => {
  await poll({ id: "one" })
  state.notices.length = 0
  const later = []
  const event = { req: { waitUntil: (work) => later.push(work) }, context: {} }
  await authRequest.run(event, () =>
    connect.add({ owner: ada.who.userId, kind: "decision", dropId: "card", version: 1, session: null }),
  )
  assert.equal(later.length, 1)
  assert.deepEqual(feedNotices(), [])
  await Promise.all(later)
  assert.equal(feedNotices().length, 1)
})

test("each feed event tells the owner's listening computers at once, with ids only", async () => {
  await poll({ id: "one" })
  await poll({ machine: "desktop" })
  await quiet()
  const gets = queries.length
  state.notices.length = 0
  await commentOn("card", ada)
  await quiet()
  const tell = {
    definition: "agent",
    room: ada.who.userId,
    body: { type: "feed", known: true },
    users: [`${ada.who.userId}/one`, `${ada.who.userId}/-`].toSorted(),
  }
  assert.deepEqual(feedNotices(), [tell])
  assert.ok(!queries.slice(gets).some(({ query }) => /select .* from "agent_feed_events"/i.test(query)))
  const id = "card"
  await sessionPut(request("/api/drops/card/agent/session", { method: "PUT", id, body: { session: "session-1" } }))
  await messagePost(
    request("/api/drops/card/agent/messages", {
      method: "POST",
      id,
      body: { body: SECRET, requestId: crypto.randomUUID() },
    }),
  )
  await answer("card", ada)
  await quiet()
  assert.deepEqual(feedNotices(), [tell, tell, tell])
  assert.ok(!JSON.stringify(state.notices).includes(SECRET))
})

test("a connected computer that waits a minute costs Drop no database reads", async () => {
  await poll({ id: "one" })
  await quiet()
  vi.useFakeTimers()
  assert.equal((await joinRoom(adaToken)).allowed, true)
  const before = queries.length
  await vi.advanceTimersByTimeAsync(60_000)
  assert.equal(queries.length, before)
})

const agentPanel = async (id = "card") => {
  state.who = ada.who
  return (await reply(agentGet, request(`/api/drops/${id}/agent`, { id }))).body
}

test("an answer the owner gives on a card shows its notice's status in the agent panel", async () => {
  assert.deepEqual((await agentPanel()).answers, [])
  await answer("card", ada)
  const [sent] = (await agentPanel()).answers
  assert.deepEqual(
    { ...sent, at: typeof sent.at, sentAt: typeof sent.sentAt },
    {
      questionId: "color",
      question: "Which color?",
      status: "sent",
      session: "session-1",
      at: "number",
      sentAt: "number",
    },
  )
  await delivered()
  assert.deepEqual(
    (await agentPanel()).answers.map(({ questionId, status }) => [questionId, status]),
    [["color", "delivered"]],
  )
  await answer("card", ada)
  assert.deepEqual(
    (await agentPanel()).answers.map(({ questionId, status }) => [questionId, status]),
    [["color", "sent"]],
  )
})

test("a send, an ack, a reply, a cancel and a picked session each tell the owner's open Agent tab once", async () => {
  state.who = ada.who
  const id = "card"
  const told = async (change, body = () => ({ type: "agent" })) => {
    state.notices.length = 0
    const result = await change()
    assert.deepEqual(
      state.notices.filter(({ definition }) => definition === "conversation"),
      [{ definition: "conversation", room: "card", body: body(result), users: [ada.who.userId] }],
    )
    return result
  }
  const send = () =>
    messagePost(
      request("/api/drops/card/agent/messages", {
        method: "POST",
        id,
        body: { body: SECRET, requestId: crypto.randomUUID() },
      }),
    )
  const sentBody = ({ message }) => ({ type: "agent", sent: message.id })
  const { message } = await told(send, sentBody)
  const [event] = (await poll()).body.events
  await told(() => ack({ id: event.id, status: "delivered", via: "cli", session: "session-1" }))
  const drop = { id, ownerId: ada.who.userId, version: 3 }
  await told(() => answerAgentMessage(drop, { ...ada.who, actorKind: "agent", actorName: "Agent" }, message.id, "Done"))
  const waiting = await told(send, sentBody)
  await told(async () => {
    state.who = ada.who
    const event = request(`/api/drops/card/agent/messages/${waiting.message.id}`, { method: "DELETE", id })
    event.context.params.messageId = waiting.message.id
    await messageDelete(event)
  })
  await told(() =>
    sessionPut(request("/api/drops/card/agent/session", { method: "PUT", id, body: { session: "session-2" } })),
  )
  assert.ok(!JSON.stringify(state.notices).includes(SECRET))
  state.notices.length = 0
  assert.equal((await ack({ id: "missing", status: "queued" })).status, 404)
  state.realtime = false
  try {
    await send()
  } finally {
    delete state.realtime
  }
  assert.deepEqual(state.notices, [], "nothing changed, or Drop has no realtime")
})

const closedUsers = () =>
  state.closedRooms.map(({ definition, room, users }) => ({ definition, room, users: users.toSorted() }))

test("revoking a grant closes the owner's sockets at once, and the revoked client can't join or read again", async () => {
  const other = await register()
  const otherToken = await link(ada, FEED, other)
  await poll({ id: "two", token: otherToken })
  await poll({ id: "one" })
  assert.deepEqual(await joinRoom(otherToken, ada.who.userId, "machine=laptop&id=two"), {
    user: { id: `${ada.who.userId}/two` },
    allowed: true,
  })
  const consent = sql
    .prepare("SELECT id FROM oauth_consent WHERE client_id = ? AND user_id = ?")
    .get(other, ada.who.userId)
  state.who = ada.who
  const revoked = await reply(agentsDelete, request(`/api/agents/${consent.id}`, { method: "DELETE", id: consent.id }))
  assert.equal(revoked.status, 200)
  assert.deepEqual(closedUsers(), [
    { definition: "agent", room: ada.who.userId, users: [`${ada.who.userId}/one`, `${ada.who.userId}/two`] },
  ])
  assert.deepEqual(await joinRoom(otherToken, ada.who.userId, "machine=laptop&id=two"), { user: null, allowed: false })
  assert.equal((await poll({ id: "two", token: otherToken })).status, 401)
  assert.equal((await poll({ id: "one" })).status, 204)
  assert.equal((await joinRoom(adaToken)).allowed, true)
})

test("disconnecting an agent that can't read the feed leaves the feed's sockets open", async () => {
  const tool = await register("Claude")
  await link(ada, `${DROP}/mcp`, tool)
  await poll({ id: "one" })
  const consent = sql
    .prepare("SELECT id FROM oauth_consent WHERE client_id = ? AND user_id = ?")
    .get(tool, ada.who.userId)
  state.who = ada.who
  const revoked = await reply(agentsDelete, request(`/api/agents/${consent.id}`, { method: "DELETE", id: consent.id }))
  assert.equal(revoked.status, 200)
  assert.deepEqual(state.closedRooms, [])
  assert.equal((await poll({ id: "one" })).status, 204)
})

test("an owner who stops being an admin has every socket closed at once", async () => {
  await poll({ id: "one" })
  await poll({ id: "two" })
  const { internalAdapter } = await auth.$context
  await internalAdapter.updateUser(ada.who.userId, { name: "Ada L." })
  assert.deepEqual(state.closedRooms, [])
  await internalAdapter.updateUser(ada.who.userId, { role: "member" })
  role(ada, "member")
  assert.deepEqual(closedUsers(), [
    { definition: "agent", room: ada.who.userId, users: [`${ada.who.userId}/one`, `${ada.who.userId}/two`] },
  ])
  assert.equal((await joinRoom(adaToken)).allowed, false)
  assert.equal((await poll({ id: "one" })).status, 403)
})

test("the last read is kept in the database, so another worker sees who listens", async () => {
  await poll({ id: "one", starts: "0" })
  assert.deepEqual(
    sql
      .prepare("SELECT owner_id, listener, starts FROM agent_feed_listeners")
      .all()
      .map((row) => ({ ...row })),
    [{ owner_id: ada.who.userId, listener: "one", starts: 0 }],
  )
  assert.equal(state.kv.size, 0)
})

const browse = (handler, method = "GET") => {
  state.who = ada.who
  return reply(handler, request(`/api/agents${method === "DELETE" ? "/everyplace" : ""}`, { method }))
}
const everyplaceRows = async () => (await browse(agentsGet)).body.filter((agent) => agent.name === "Everyplace")

test("an Everyplace grant whose sign-in expired asks to sign in again, on the Agents row and in the agent panel", async () => {
  const everyplace = await register("Everyplace")
  await link(ada, FEED, everyplace)
  const expire = (at) =>
    sql.prepare("UPDATE oauth_refresh_token SET expires_at = ? WHERE client_id = ?").run(at, everyplace)
  try {
    assert.equal((await everyplaceRows())[0].everyplace.signIn, false)
    assert.equal((await agentPanel()).machine.signIn, false)
    expire(Date.now() - 1000)
    assert.equal((await everyplaceRows())[0].everyplace.signIn, true)
    assert.equal((await agentPanel()).machine.signIn, true)
    expire(null)
    sql.prepare("UPDATE oauth_refresh_token SET revoked = ? WHERE client_id = ?").run(Date.now(), everyplace)
    assert.equal((await everyplaceRows())[0].everyplace.signIn, true)
  } finally {
    sql.prepare("UPDATE oauth_refresh_token SET revoked = NULL WHERE client_id = ?").run(everyplace)
    expire(null)
  }
})

test("only the feed's own sign-in decides whether Everyplace must reconnect", async () => {
  const cyd = await signUp("Cyd")
  const everyplace = await register("Everyplace")
  const signIn = async () => (await everyplaceGrant(cyd.who.userId)).signIn
  const expire = (resource, at) =>
    sql
      .prepare("UPDATE oauth_refresh_token SET expires_at = ? WHERE user_id = ? AND resources LIKE ?")
      .run(at, cyd.who.userId, `%${resource}%`)
  await link(cyd, `${DROP}/mcp`, everyplace)
  assert.equal(await signIn(), false)
  expire(`${DROP}/mcp`, Date.now() - 1000)
  assert.equal(await signIn(), false)
  expire(`${DROP}/mcp`, null)
  await link(cyd, FEED, everyplace)
  assert.equal(await signIn(), false)
  expire(FEED, Date.now() - 1000)
  assert.equal(await signIn(), true)
})

// Last: it revokes ada's Everyplace grants.
test("two Everyplace grants show as one row, and Disconnect revokes both, closes the room and refuses the next read", async () => {
  const tokens = [
    await link(ada, FEED, await register("Everyplace")),
    await link(ada, FEED, await register("Everyplace")),
  ]
  state.realtime = false
  try {
    assert.deepEqual(await everyplaceRows(), [
      {
        id: "everyplace",
        name: "Everyplace",
        extension: false,
        connectedAt: (await everyplaceRows())[0].connectedAt,
        everyplace: { scope: "feed", listening: false, signIn: false },
      },
    ])
  } finally {
    delete state.realtime
  }
  for (const [index, token] of tokens.entries())
    assert.equal((await poll({ token, id: `computer-${index}` })).status, 204)
  assert.equal((await everyplaceRows())[0].everyplace.listening, true)
  assert.ok((await browse(agentsGet)).body.some((agent) => agent.name === "Machine"))
  assert.equal((await browse(everyplaceDelete, "DELETE")).status, 200)
  assert.deepEqual(closedUsers(), [
    {
      definition: "agent",
      room: ada.who.userId,
      users: [`${ada.who.userId}/computer-0`, `${ada.who.userId}/computer-1`],
    },
  ])
  assert.deepEqual(await everyplaceRows(), [])
  assert.equal(await listening(), false)
  for (const token of tokens) assert.equal((await poll({ token })).status, 401)
  assert.equal((await poll()).status, 204)
})
