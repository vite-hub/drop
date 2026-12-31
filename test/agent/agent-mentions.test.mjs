import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { migrate, settle, sql } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { agentsByIds, canMentionAgent, nameAgents, registerWriter, searchAgents } =
  await import("../../server/utils/agent-mentions.ts")

migrate()
beforeEach(seed)
afterEach(settle)

test("only an authenticated agent can register its private key and same-name sessions remain distinct", async () => {
  const key = crypto.randomUUID()
  await assert.rejects(registerWriter(ada, "doc", key))
  const first = await registerWriter(agent, "doc", key)
  const second = await registerWriter(agent, "doc", crypto.randomUUID())
  assert.notEqual(first.agentTarget, second.agentTarget)
  assert.equal((await registerWriter(agent, "doc", key)).agentTarget, first.agentTarget)
  const found = await searchAgents("doc", "ada", "claude", 20)
  assert.deepEqual(
    found.map(({ id, name }) => [id, name]),
    [
      [second.agentTarget, "Claude Code 2"],
      [first.agentTarget, "Claude Code"],
    ],
  )
  assert.deepEqual(await searchAgents("doc", "mate", "", 20), [])
  assert.deepEqual(await agentsByIds([second.agentTarget]), [
    { id: second.agentTarget, kind: "agent", name: "Claude Code 2", image: "/agents/claude.svg" },
  ])
  sql.prepare("INSERT INTO agent_publications (drop_id, version, agent_id) VALUES ('doc', 1, ?)").run(first.agentTarget)
  assert.equal((await searchAgents("doc", "ada", "", 20))[0].id, first.agentTarget)
  assert.equal(await canMentionAgent("doc", "ada", first.agentTarget), true)
  assert.equal(await canMentionAgent("doc", "mate", first.agentTarget), false)
  assert.equal(await canMentionAgent("other", "ada", first.agentTarget), false)
  assert.ok(!JSON.stringify(sql.prepare("SELECT * FROM agent_targets").all()).includes(key))
})

test("a message that names an agent by its old id shows the agent's name", async () => {
  const { agentTarget: id } = await registerWriter(agent, "doc", crypto.randomUUID())
  const old = `agent.${id.slice(6, 16)}`
  const plain = { body: "Ask @mate first", mentions: ["mate"] }
  assert.deepEqual(await nameAgents([{ body: `@${old} look`, mentions: [id], mentionNames: { [id]: old } }, plain]), [
    { body: "@Claude Code look", mentions: [id], mentionNames: { [id]: "Claude Code" } },
    plain,
  ])
})

const { default: sessions } = await import("../../server/mcp/tools/agent_mentions.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: comment } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: reply } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: assign } = await import("../../server/api/drops/[id]/agent-mentions.put.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")
const call = mcp([sessions, chat, publish])
const key = crypto.randomUUID()
const other = crypto.randomUUID()
async function run(tool, input, who = agent) {
  const result = await call(who, tool, input)
  assert.ok(!result.isError, result.content[0].text)
  return result.structuredContent
}
const pull = (input = {}, who) => run(sessions, { key, ...input }, who)

async function conversation(who = agent, author = mate) {
  await run(chat, { id: "doc", message: "What do you think?", agentKey: key }, who)
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const response = await ask(author, reply, `/api/comments/${id}/replies`, {
    method: "POST",
    id,
    body: { body: "Yes." },
  })
  assert.equal(response.status, 200, response.text)
}

test("a human reply survives disconnection, has one claimant, and only its receipt can close it", async () => {
  await conversation()
  assert.equal((await call(ada, sessions, { key })).isError, true)
  assert.deepEqual((await pull({ key: other, id: "doc" })).pending, [])
  assert.deepEqual((await pull({}, { ...mate, actorKind: "agent", actorName: agent.actorName })).pending, [])
  const { agents, pending } = await pull()
  assert.equal(agents[0].kind, "agent")
  assert.equal(pending.length, 1)
  assert.equal(pending[0].comment, 1)
  const delivery = pending[0].id
  const claim = () => call(agent, sessions, { key, action: "claim", delivery })
  const claims = await Promise.all([claim(), claim()])
  assert.equal(claims.filter((item) => item.isError).length, 1)
  const { receipt } = claims.find((item) => !item.isError).structuredContent
  assert.ok(receipt)
  const ack = (receipt, keyValue = key) => call(agent, sessions, { key: keyValue, action: "ack", delivery, receipt })
  assert.equal((await ack(crypto.randomUUID())).isError, true)
  assert.equal((await ack(receipt, other)).isError, true)
  assert.equal((await ack(receipt)).structuredContent.acknowledged, true)
  assert.deepEqual((await pull()).pending, [])
  assert.equal((await claim()).isError, true)
})

test("only the holder's account can reassign an expired lease to another session on the same drop", async () => {
  await conversation()
  const [to] = (await pull({ key: other, id: "doc" })).agents
  const [item] = (await pull()).pending
  const { receipt } = await pull({ action: "claim", delivery: item.id })
  const move = (who) =>
    ask(who, assign, "/api/drops/doc/agent-mentions", {
      id: "doc",
      method: "PUT",
      body: { id: item.id, agentId: item.agentId, to: to.id },
    })
  assert.equal((await move(ada)).status, 409)
  sql.exec("UPDATE agent_deliveries SET claimed_at = 0")
  assert.equal((await move(agent)).status, 403)
  assert.notEqual((await move(mate)).status, 200)
  assert.equal((await move(ada)).status, 200)
  assert.deepEqual((await pull()).pending, [])
  assert.equal((await pull({ key: other })).pending[0].id, item.id)
  assert.equal((await call(agent, sessions, { key: other, action: "ack", delivery: item.id, receipt })).isError, true)
  assert.ok((await pull({ key: other, action: "claim", delivery: item.id })).receipt)
})

test("losing access also revokes the ability to list or acknowledge a claim", async () => {
  const writer = { ...mate, actorKind: "agent", actorName: "Claude Code" }
  await conversation(writer)
  const [item] = (await pull({}, writer)).pending
  const { receipt } = await pull({ action: "claim", delivery: item.id }, writer)
  sql.exec("UPDATE drops SET share='private'")
  assert.deepEqual(await pull({}, writer), { agents: [], pending: [] })
  assert.equal((await call(writer, sessions, { key, action: "ack", receipt, delivery: item.id })).isError, true)
})

async function poll(agentKey = key, base = 1) {
  await run(publish, {
    previous: "doc",
    base,
    html: `<h1>Layout ${base}</h1>`,
    note: "Choose layout",
    agentKey,
    decisions: "::poll{#layout}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::",
  })
}
async function answer(body, author = mate) {
  const response = await ask(author, pick, "/api/drops/doc/decision", {
    id: "doc",
    method: "PUT",
    body: { question: "layout", ...body },
  })
  assert.equal(response.status, 200, response.text)
}

test("agent mentions reach only the selected session once per chat, comment and question", async () => {
  await poll()
  const [target] = (await pull({ id: "doc", key: other })).agents
  const input = { id: "doc", agentKey: key, message: `@${target.name} review this`, mentions: [target.id] }
  const thread = await run(chat, input)
  const reply = await run(chat, { ...input, comment: 1 })
  const question = await run(chat, { ...input, question: "layout" })
  await run(chat, { id: "doc", agentKey: key, comment: 1, message: "No mention" })
  assert.deepEqual((await pull()).pending, [])
  const { pending } = await pull({ key: other })
  assert.deepEqual(
    pending.map((item) => item.messageId).sort(),
    [thread.messageId, reply.messageId, question.messageId].sort(),
  )
})

test("connecting after a browser publish routes the first ordinary comment only to the publisher's first session", async () => {
  const teammate = { ...mate, actorKind: "agent", actorName: "Codex" }
  await pull({ action: "connect", id: "doc" }, teammate)
  await pull({ action: "connect", id: "doc" })
  await pull({ action: "connect", id: "doc", key: other })
  const created = await ask(ada, comment, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: "Move this tab." },
  })
  assert.equal(created.status, 200, created.text)
  const { pending } = await pull()
  assert.equal(pending.length, 1)
  assert.ok(pending[0].eventId && pending[0].wake !== false)
  assert.deepEqual((await pull({ key: other })).pending, [])
  assert.deepEqual((await pull({}, teammate)).pending, [])
})

test("a poll answer reaches the publisher of its exact version", async () => {
  await poll()
  await answer({ options: [1] })
  await poll(other, 2)
  assert.deepEqual((await pull({ key: other })).pending, [])
  const { pending } = await pull()
  assert.equal(pending.length, 1)
  assert.equal(pending[0].version, 2)
  assert.equal(pending[0].question, "layout")
})

test("only the latest publishing session receives new comments, replies on older threads and votes", async () => {
  await poll()
  await run(chat, { id: "doc", message: "Review?", agentKey: key })
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  await poll(other, 2)
  const response = await ask(ada, reply, `/api/comments/${id}/replies`, {
    method: "POST",
    id,
    body: { body: "On the old thread." },
  })
  assert.equal(response.status, 200, response.text)
  const created = await ask(ada, comment, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: "On this version." },
  })
  assert.equal(created.status, 200, created.text)
  await run(chat, { id: "doc", question: "layout", message: "Still here", agentKey: key })
  await answer({ options: [0] }, ada)
  await answer({ options: [1] }, ada)
  assert.deepEqual((await pull()).pending, [])
  const { pending } = await pull({ key: other })
  assert.deepEqual(pending.map((item) => item.comment ?? item.question).sort(), [1, 2, "layout"])
  assert.ok(pending.every((item) => item.wake !== false && item.eventId))
})

test("a vote with a free reply is one delivery to the publisher, with no agent reply loop", async () => {
  await poll()
  await run(chat, { id: "doc", question: "layout", message: "Why?", agentKey: other })
  assert.deepEqual((await pull()).pending, [])
  await answer({ options: [0], text: "Easier.", message: true })
  const { pending } = await pull()
  assert.equal(pending.length, 1)
  assert.equal(pending[0].messageId, sql.prepare("SELECT id FROM drop_pick_messages WHERE agent IS NULL").get().id)
  assert.deepEqual((await pull({ key: other })).pending, [])
})

test("the original recipient survives deletion of the agent's question and a resolved thread stays closed", async () => {
  await run(chat, { id: "doc", message: "Review?", agentKey: key })
  const followup = await run(chat, { id: "doc", comment: 1, message: "My question", agentKey: other })
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const response = await ask(mate, reply, `/api/comments/${id}/replies`, { method: "POST", id, body: { body: "Yes." } })
  assert.equal(response.status, 200, response.text)
  sql.prepare("DELETE FROM vitehub_comment_messages WHERE id=?").run(followup.messageId)
  assert.deepEqual((await pull()).pending, [])
  assert.equal((await pull({ key: other })).pending.length, 1)
  sql.exec("UPDATE vitehub_comment_threads SET status='resolved',resolved_at=123")
  assert.deepEqual((await pull({ key: other })).pending, [])
  sql.exec("UPDATE vitehub_comment_threads SET status='open',resolved_at=NULL")
  assert.deepEqual((await pull({ key: other })).pending, [])
})

test("explicit mentions override the publisher, and editing one away never falls back to another agent", async () => {
  await poll()
  await run(chat, { id: "doc", message: "Review?", agentKey: key })
  const [target] = (await pull({ id: "doc", key: other })).agents
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const body = { body: `@${target.name} check this`, mentions: [target.id], agent: "Codex" }
  const respond = (who) => ask(who, reply, `/api/comments/${id}/replies`, { method: "POST", id, body })
  assert.notEqual((await respond(mate)).status, 200)
  const response = await respond(ada)
  assert.equal(response.status, 200, response.text)
  assert.deepEqual((await pull()).pending, [])
  const [item] = (await pull({ key: other })).pending
  const { receipt } = await pull({ key: other, action: "claim", delivery: item.id })
  await pull({ key: other, action: "ack", delivery: item.id, receipt })
  sql.prepare("UPDATE vitehub_comment_messages SET mentions='[]' WHERE id=?").run(item.messageId)
  assert.deepEqual((await pull()).pending, [])
  assert.deepEqual((await pull({ key: other })).pending, [])
})

test("a session label or thread id cannot impersonate an agent, and bare text never routes", async () => {
  const [target] = (await pull({ id: "doc" })).agents
  const spoof = { ...agent, actorName: target.id }
  const sent = await run(
    chat,
    { id: "doc", message: "Can you help?", agent: { session: { thread: target.id } } },
    spoof,
  )
  const actor = JSON.parse(
    sql.prepare("SELECT actor FROM vitehub_comment_messages WHERE id=?").get(sent.messageId).actor,
  )
  assert.notEqual(actor.id, target.id)
  const { id } = sql.prepare("SELECT id FROM vitehub_comment_threads").get()
  const response = await ask(ada, reply, `/api/comments/${id}/replies`, {
    method: "POST",
    id,
    body: { body: `@${target.name} hello` },
  })
  assert.equal(response.status, 200, response.text)
  assert.deepEqual((await pull()).pending, [])
})

test("unchanged votes keep one receipt, a changed vote supersedes it and closing suppresses stale work", async () => {
  await poll()
  await answer({ options: [1] })
  const [first] = (await pull()).pending
  await answer({ options: [1] })
  assert.deepEqual((await pull()).pending, [first])
  await answer({ options: [0] })
  const { pending } = await pull()
  assert.equal(pending.length, 1)
  assert.notEqual(pending[0].id, first.id)
  sql
    .prepare("INSERT INTO drop_pick_resolutions (drop_id,question_id,shared,at) VALUES ('doc','layout',0,?)")
    .run(Date.now())
  assert.deepEqual((await pull()).pending, [])
})

test("the verified session can acknowledge a claim after resolving the thread", async () => {
  await conversation()
  const [item] = (await pull()).pending
  const { receipt } = await pull({ action: "claim", delivery: item.id })
  sql.prepare("UPDATE vitehub_comment_threads SET status='resolved',resolved_at=?").run(Date.now())
  assert.deepEqual((await pull()).pending, [])
  assert.equal((await pull({ action: "ack", delivery: item.id, receipt })).acknowledged, true)
  assert.equal((await call(agent, sessions, { key: other, action: "ack", delivery: item.id, receipt })).isError, true)
})

async function editableMention(kind) {
  if (kind === "question") {
    await poll()
    await answer({ options: [0], text: "Ready?", message: true }, ada)
  } else await conversation(agent, ada)
  const [item] = (await pull()).pending
  const table = kind === "question" ? "drop_pick_messages" : "vitehub_comment_messages"
  const edit = (...ids) =>
    sql.prepare(`UPDATE ${table} SET mentions = ? WHERE id = ?`).run(JSON.stringify(ids), item.messageId)
  edit(item.agentId)
  return { item, edit }
}

for (const kind of ["comment", "question"]) {
  test(`editing a reassigned ${kind} preserves one claim for its actual recipient`, async () => {
    const { item, edit } = await editableMention(kind)
    const [to] = (await pull({ key: other, id: "doc" })).agents
    const moved = await ask(ada, assign, "/api/drops/doc/agent-mentions", {
      id: "doc",
      method: "PUT",
      body: { id: item.id, agentId: item.agentId, to: to.id },
    })
    assert.equal(moved.status, 200, moved.text)
    const work = async () => (await pull({ key: other })).pending.map((one) => one.id)
    edit(item.agentId, to.id)
    assert.deepEqual(await work(), [item.id])
    const { receipt } = await pull({ key: other, action: "claim", delivery: item.id })
    edit(to.id)
    assert.deepEqual(await work(), [item.id])
    await pull({ key: other, action: "ack", delivery: item.id, receipt })
    edit(item.agentId, to.id)
    assert.deepEqual(await work(), [])
    assert.deepEqual((await pull()).pending, [])
  })
  test(`removing and restoring a ${kind} mention resets a claim but never reopens completed work`, async () => {
    const { item, edit } = await editableMention(kind)
    const { receipt } = await pull({ action: "claim", delivery: item.id })
    edit()
    assert.deepEqual((await pull()).pending, [])
    edit(item.agentId)
    const { pending } = await pull()
    assert.equal(pending.length, 1)
    assert.equal(pending[0].claimed, false)
    const delivery = pending[0].id
    assert.equal((await call(agent, sessions, { key, action: "ack", delivery, receipt })).isError, true)
    const claim = await pull({ action: "claim", delivery })
    await pull({ action: "ack", delivery, receipt: claim.receipt })
    edit()
    edit(item.agentId)
    assert.deepEqual((await pull()).pending, [])
  })
}
