// "Start a session": the owner asks their machine for a new session, which then answers for the drop.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, settle, sql, state } from "../cost/harness.mjs"
import { ada, agent, ask, boss, computer, events, guest, mate, mcp, seed } from "./people.mjs"

const { default: agentGet } = await import("../../server/api/drops/[id]/agent/index.get.ts")
const { default: startPost } = await import("../../server/api/drops/[id]/agent/start.post.ts")
const { default: sessionPut } = await import("../../server/api/drops/[id]/agent/session.put.ts")
const { default: messagePost } = await import("../../server/api/drops/[id]/agent/messages/index.post.ts")
const { default: dropGet } = await import("../../server/api/drops/[id].get.ts")
const { default: dropPatch } = await import("../../server/api/drops/[id].patch.ts")
const { default: updateDrop } = await import("../../server/mcp/tools/update_drop.ts")
const { connect } = await import("../../server/utils/agent-feed.ts")

migrate()
beforeEach(() => {
  seed()
  insertDrop("top", { kind: "folder", blob_key: null, owner_id: "ada", share: "team" })
  insertDrop("near", { kind: "folder", blob_key: null, owner_id: "ada", parent_id: "top" })
})
afterEach(settle)

const call = mcp([updateDrop])
const conversation = async (id = "doc", who = ada) => (await ask(who, agentGet, `/api/drops/${id}/agent`, { id })).body
const start = (body = {}, who = ada, id = "doc") =>
  ask(who, startPost, `/api/drops/${id}/agent/start`, {
    method: "POST",
    body: { project: "reports", requestId: crypto.randomUUID(), ...body },
    id,
  })
const patch = (id, body, who = ada) => ask(who, dropPatch, `/api/drops/${id}`, { method: "PATCH", body, id })
const pick = (session) =>
  ask(ada, sessionPut, "/api/drops/doc/agent/session", { method: "PUT", body: { session }, id: "doc" })
const send = () =>
  ask(ada, messagePost, "/api/drops/doc/agent/messages", {
    method: "POST",
    body: { body: "Hello", requestId: crypto.randomUUID() },
    id: "doc",
  })
const laptop = computer()
const ack = async (event, status, session) => {
  const response = await laptop.ack({ id: event.id, status, ...(session && { session }) })
  if (!response.ok) throw Object.assign(new Error(await response.text()), { status: response.status })
}
const agentOf = (project) => JSON.stringify({ harness: "Codex", session: { thread: "old", project } })

test("the suggested project is the last one the owner published from, then the nearest folder's, then none", async () => {
  assert.deepEqual((await conversation()).start, { project: null, projects: [], last: null, allowed: true })
  sql.exec("UPDATE drops SET parent_id = 'near' WHERE id = 'doc'")
  assert.equal((await patch("top", { agentProject: "top-project" })).status, 200)
  assert.equal((await conversation()).start.project, "top-project")
  assert.ok(!(await call(agent, updateDrop, { id: "near", agentProject: "/work/near" })).isError)
  assert.equal((await conversation()).start.project, "/work/near")
  sql.prepare("UPDATE drops SET agent = ? WHERE id = 'doc'").run(agentOf("own"))
  assert.equal((await conversation()).start.project, "own")
  // Someone else's later version doesn't choose where the owner's session starts.
  insertVersion("doc", 1, { agent: agentOf("own"), publisher_id: "ada" })
  sql.prepare("UPDATE drops SET agent = ?, publisher_id = 'mate', version = 2 WHERE id = 'doc'").run(agentOf("theirs"))
  assert.equal((await conversation()).start.project, "own")
})

test("the start form lists the projects the owner's computers name, once each, and the session starts in the chosen one", async () => {
  await computer("old").take()
  assert.deepEqual((await conversation()).start.projects, [])
  await computer("one", { projects: ["reports", "site"] }).take()
  await computer("two", { projects: ["site", "docs"] }).take()
  await computer("bob's", { owner: "boss", projects: ["secret"] }).take()
  assert.deepEqual((await conversation()).start.projects, ["reports", "site", "docs"])
  assert.equal((await start({ project: "docs" })).status, 200)
  assert.equal((await computer("two", { projects: ["site", "docs"] }).take())[0].project, "docs")
})

test("the start form accepts owner/repo project names and still refuses paths", async () => {
  for (const bad of ["/abs/path", "../escape", "a/b/c", "a\\b"]) {
    await computer("bad", { projects: [bad] }).take()
    assert.deepEqual((await conversation()).start.projects, [])
  }
  await computer("one", { projects: ["acme/app", "reports"] }).take()
  assert.deepEqual((await conversation()).start.projects, ["acme/app", "reports"])
  assert.equal((await start({ project: "acme/app" })).status, 200)
  assert.equal((await computer("one", { projects: ["acme/app"] }).take())[0].project, "acme/app")
})

test("only its admin owner gives a folder a project, and reads it back", async () => {
  assert.equal((await patch("top", { agentProject: "  reports  " })).status, 200)
  assert.equal((await ask(ada, dropGet, "/api/drops/top", { id: "top" })).body.agentProject, "reports")
  assert.ok(!(await ask(mate, dropGet, "/api/drops/top", { id: "top" })).text.includes("reports"))
  for (const who of [mate, boss])
    assert.ok([403, 404].includes((await patch("top", { agentProject: "x" }, who)).status))
  insertDrop("mates", { kind: "folder", blob_key: null, owner_id: "mate" })
  assert.equal((await patch("mates", { agentProject: "x" }, mate)).status, 403)
  assert.equal((await patch("doc", { agentProject: "x" })).status, 400)
  assert.equal((await patch("top", { agentProject: "x".repeat(201) })).status, 400)
  assert.equal((await patch("top", { agentProject: "" })).status, 200)
  assert.equal(sql.prepare("SELECT agent_project FROM drops WHERE id = 'top'").get().agent_project, null)
})

test("only an admin who may comment on the drop starts a session", async () => {
  for (const who of [mate, guest]) assert.ok([401, 403, 404].includes((await start({}, who)).status))
  assert.equal((await start({ project: "" })).status, 400)
  assert.equal((await start({ project: "x".repeat(201) })).status, 400)
  sql.exec("UPDATE drops SET trashed_at = 1 WHERE id = 'doc'")
  assert.equal((await start()).status, 409)
  assert.equal((await start({}, boss)).status, 404)
  assert.deepEqual(events(), [])
})

test("another admin's start goes to their own computers, and each of them sees only their own start", async () => {
  const theirs = computer("boss's", { owner: "boss", projects: ["boss-work"] })
  await theirs.take()
  await computer("one", { projects: ["reports"] }).take()
  assert.deepEqual((await conversation("doc", boss)).start, {
    project: null,
    projects: ["boss-work"],
    last: null,
    allowed: true,
  })
  const requestId = crypto.randomUUID()
  const mine = await start({ requestId })
  assert.equal(mine.status, 200)
  const asked = await start({ requestId, project: "boss-work" }, boss)
  assert.equal(asked.status, 200)
  assert.equal(asked.body.project, "boss-work")
  assert.deepEqual(
    events().map(({ owner_id, project }) => [owner_id, project]),
    [
      ["ada", "reports"],
      ["boss", "boss-work"],
    ],
  )
  assert.deepEqual(
    (await theirs.take()).map(({ project }) => project),
    ["boss-work"],
  )
  assert.deepEqual(
    (await laptop.take()).map(({ project }) => project),
    ["reports"],
  )
  assert.deepEqual((await conversation()).start.last, mine.body.last)
  assert.deepEqual((await conversation("doc", boss)).start.last, asked.body.last)
  assert.deepEqual((await start({ requestId })).body, mine.body)
})

test("a start gives one event with the project, and a second one waits for the first", async () => {
  const requestId = crypto.randomUUID()
  await computer("one").take()
  state.notices.length = 0
  const first = await start({ requestId })
  assert.equal(first.status, 200)
  assert.deepEqual(
    state.notices.filter(({ definition }) => definition === "agent"),
    [{ definition: "agent", room: "ada", body: { type: "feed", id: events()[0].id }, users: ["ada/one"] }],
  )
  assert.equal(first.body.project, "reports")
  assert.equal(first.body.last.status, "sent")
  assert.deepEqual((await start({ project: "other" })).body, first.body)
  assert.equal((await conversation()).start.last.status, "sent")
  const [event, ...more] = await laptop.take(0)
  assert.equal(more.length, 0)
  const { seq, id, createdAt, ...rest } = event
  assert.ok(seq && id && createdAt)
  assert.deepEqual(rest, { kind: "start", dropId: "doc", version: 1, session: null, project: "reports" })
  await ack(event, "delivered", "new-session")
  assert.equal((await start({ requestId })).body.last.status, "delivered", "a retry after the ack starts nothing")
  assert.equal(events().length, 1)
})

test("two starts at once give one event", async () => {
  const [one, two] = await Promise.all([start(), start({ project: "other" })])
  assert.deepEqual(one.body, two.body)
  assert.equal(events().length, 1)
})

test("a start waits until the responsible session is gone, then the new session gets the messages", async () => {
  await pick("old-session")
  assert.equal((await conversation()).start.allowed, false)
  const refused = await start()
  assert.equal(refused.status, 409)
  assert.match(refused.text, /session/)
  await send()
  const [message] = await laptop.take(0)
  assert.equal(message.session, "old-session")
  await ack(message, "queued")
  assert.equal((await conversation()).start.allowed, false)
  assert.equal((await start()).status, 409)
  await ack(message, "gone")
  assert.equal((await conversation()).start.allowed, true)
  assert.equal((await start()).status, 200)
  const [event] = await laptop.take(message.seq)
  await ack(event, "delivered", "new-session")
  const { responsible, start: shown } = await conversation()
  assert.equal(responsible.session, "new-session")
  assert.equal(responsible.pickedBy, "owner")
  assert.equal(shown.last.status, "delivered")
  assert.equal(shown.last.session, "new-session")
  assert.equal(shown.allowed, false)
  await send()
  assert.equal(events().at(-1).session, "new-session")
  assert.equal((await start()).status, 409)
})

test("a start that failed can be tried again, and leaves the old session in place", async () => {
  await pick("old-session")
  await send()
  const [message] = await laptop.take(0)
  await ack(message, "gone")
  await start()
  const [event] = await laptop.take(message.seq)
  await ack(event, "failed", "half-started")
  assert.equal((await conversation()).responsible.session, "old-session")
  assert.equal((await start()).status, 200)
  assert.equal(events().filter(({ kind }) => kind === "start").length, 2)
})

test("only a start's acknowledgement changes the responsible session", async () => {
  await pick("old-session")
  await send()
  const [message] = await laptop.take(0)
  await ack(message, "delivered", "other-session")
  assert.equal((await conversation()).responsible.session, "old-session")
})

test("a started session that ends without replying lets the owner start another", async () => {
  await start()
  const [event] = await laptop.take(0)
  await ack(event, "delivered", "A")
  await ack(event, "ended")
  const { start: shown } = await conversation()
  assert.equal(shown.last.status, "ended")
  assert.equal(shown.allowed, true)
  // Picked again later, the same session answers for the drop once more.
  sql.exec("UPDATE agent_feed_events SET acked_at = acked_at - 1000")
  await pick("A")
  assert.equal((await conversation()).start.allowed, false)
})

test("a started session that replied or published before it ended reads as replied, and holds the drop", async () => {
  await start()
  const [event] = await laptop.take(0)
  await ack(event, "delivered", "A")
  await send()
  const [message] = await laptop.take(event.seq)
  await ack(message, "working")
  await connect.replied(message.messageId)
  await ack(event, "ended")
  assert.equal((await conversation()).start.last.status, "replied")
  assert.equal((await conversation()).start.allowed, false)

  sql.exec("DELETE FROM agent_feed_events; DELETE FROM drop_agent_sessions")
  await start()
  const [again] = await laptop.take(0)
  await ack(again, "delivered", "B")
  // A claude run is acked delivered only once it exits, after it published.
  sql.exec("UPDATE agent_feed_events SET created_at = created_at - 2000")
  sql
    .prepare("UPDATE drops SET agent = ?, version = version + 1, updated_at = ? WHERE id = 'doc'")
    .run(JSON.stringify({ harness: "Codex", session: { thread: "B" } }), Date.now() - 1000)
  await ack(again, "ended")
  assert.equal((await conversation()).start.last.status, "replied")

  // It answered a message sent before it started, which still names no session.
  sql.exec("DELETE FROM agent_feed_events; DELETE FROM drop_agent_sessions")
  await send()
  const [earlier] = await laptop.take(0)
  await start()
  const [third] = await laptop.take(earlier.seq)
  await ack(third, "delivered", "C")
  await connect.replied(earlier.messageId)
  await ack(third, "ended")
  assert.equal((await conversation()).start.last.status, "replied")
})

test("an admin on someone else's drop sees only their own latest notice in the bar", async () => {
  await pick("A")
  await send()
  const [message] = await laptop.take(0)
  await ack(message, "working")
  assert.equal((await conversation()).notice.status, "working")
  assert.equal((await conversation("doc", boss)).notice, null)
})

test("a start reads as replied only from its own admin's replies and publishes", async () => {
  const theirs = computer("boss's", { owner: "boss" })
  const ackAs = (machine, event, status, session) => machine.ack({ id: event.id, status, ...(session && { session }) })
  const sendAs = (who) =>
    ask(who, messagePost, "/api/drops/doc/agent/messages", {
      method: "POST",
      body: { body: "Hello", requestId: crypto.randomUUID() },
      id: "doc",
    })
  const lastOf = async (who) => (await conversation("doc", who)).start.last.status

  await start({}, boss)
  const [bossStart] = await theirs.take(0)
  await ackAs(theirs, bossStart, "delivered", "B")
  await start()
  const [adaStart] = await laptop.take(0)
  await ack(adaStart, "delivered", "A")
  await sendAs(ada)
  const [adaMessage] = await laptop.take(adaStart.seq)
  await ack(adaMessage, "working")
  await connect.replied(adaMessage.messageId)
  await ackAs(theirs, bossStart, "ended")
  assert.equal(await lastOf(boss), "ended")

  sql.exec("DELETE FROM agent_feed_events; DELETE FROM drop_agent_sessions")
  await start({}, boss)
  const [bossAgain] = await theirs.take(0)
  await ackAs(theirs, bossAgain, "delivered", "B")
  await start()
  const [adaAgain] = await laptop.take(0)
  await ack(adaAgain, "delivered", "A")
  await sendAs(boss)
  const [bossMessage] = await theirs.take(bossAgain.seq)
  await ackAs(theirs, bossMessage, "working")
  await connect.replied(bossMessage.messageId)
  await ack(adaAgain, "ended")
  assert.equal(await lastOf(ada), "ended")

  sql.exec("DELETE FROM agent_feed_events; DELETE FROM drop_agent_sessions")
  await start({}, boss)
  const [published] = await theirs.take(0)
  await ackAs(theirs, published, "delivered", "B")
  sql
    .prepare(
      "UPDATE drops SET publisher_id = 'boss', agent = ?, version = version + 1, updated_at = ? WHERE id = 'doc'",
    )
    .run(JSON.stringify({ harness: "Codex", session: { thread: "B" } }), Date.now())
  await ackAs(theirs, published, "ended")
  assert.equal(await lastOf(boss), "replied")
})

test("an admin who names another admin's session on the same drop is refused, and the other's pick stays", async () => {
  const pickAs = (who, session) =>
    ask(who, sessionPut, "/api/drops/doc/agent/session", { method: "PUT", body: { session }, id: "doc" })
  const picks = () =>
    sql
      .prepare("SELECT owner_id, session, picked_at FROM drop_agent_sessions WHERE picked_at IS NOT NULL")
      .all()
      .map((row) => ({ ...row }))
  await pickAs(ada, "shared")
  const before = picks()
  assert.equal((await pickAs(boss, "shared")).status, 409)
  assert.deepEqual(picks(), before)
  assert.equal((await conversation()).responsible.session, "shared")
  assert.equal((await pickAs(boss, "theirs")).status, 200)
  assert.equal((await conversation("doc", boss)).responsible.session, "theirs")
})

test("a message whose turn ended without a reply lets the owner start a session", async () => {
  await pick("A")
  await send()
  const [message] = await laptop.take(0)
  await ack(message, "delivered", "A")
  assert.equal((await conversation()).start.allowed, false)
  await ack(message, "ended")
  assert.equal((await conversation()).start.allowed, true)
})

test("a team folder does not suggest its owner's project to another admin", async () => {
  sql.exec("UPDATE drops SET team_folder = 1, team_id = 'acme' WHERE id = 'top'")
  assert.equal((await patch("top", { agentProject: "/work/private-client" })).status, 200)
  insertDrop("child", { owner_id: "boss", publisher_id: "boss", parent_id: "top" })
  const result = await ask(boss, agentGet, "/api/drops/child/agent", { id: "child" })
  assert.equal(result.body.start.project, null)
})

test("a gone report applies only to the session and assignment that received the event", async () => {
  await pick("A")
  await send()
  const [message] = await laptop.take(0)
  await ack(message, "gone")
  await pick("B")
  assert.equal((await start()).status, 409)
  await pick("A")
  sql.exec("UPDATE agent_feed_events SET created_at = 1")
  await ack(message, "gone")
  assert.equal((await start()).status, 409)
})

test("queued and working starts still reserve the drop", async () => {
  await start()
  const [event] = await laptop.take(0)
  for (const status of ["queued", "working"]) {
    await ack(event, status)
    assert.equal((await start({ project: "other" })).body.last.status, status)
    assert.equal(events().length, 1)
  }
  await ack(event, "delivered", "A")
  assert.equal((await conversation()).responsible.session, "A")
})

test("replaying a delivered start preserves the owner's later pick", async () => {
  await start()
  const [event] = await laptop.take(0)
  await ack(event, "delivered", "A")
  await pick("B")
  await ack(event, "delivered", "A")
  await send()
  assert.equal(events().at(-1).session, "B")
})

test("delivery without a session leaves a start pending", async () => {
  await start()
  const [event] = await laptop.take(0)
  await assert.rejects(ack(event, "delivered"), { status: 400 })
  assert.equal((await start()).body.last.status, "sent")
  assert.equal(events().length, 1)
})

test("a start is refused while no listening computer may start sessions, and allowed again once one may", async () => {
  await computer("studio", { starts: "0" }).take()
  const refused = await start()
  assert.equal(refused.status, 409)
  assert.equal(refused.body.data.code, "AGENT_START_OFF")
  assert.equal((await conversation()).machine.canStart, false)
  assert.deepEqual(events(), [])
  await computer("desk", { starts: "1" }).take()
  assert.equal((await start()).status, 200)
  assert.equal((await conversation()).machine.canStart, true)
})
