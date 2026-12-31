import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { event, migrate, settle, sql } from "../cost/harness.mjs"
import { ada, agent, ask, mate, mcp, seed } from "./people.mjs"

const { default: comments } = await import("../../server/comments.ts")
const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: editAnswer } = await import("../../server/api/drops/[id]/decision/[messageId].patch.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { nextInboxWake } = await import("../../server/utils/inbox-notices.ts")
const { default: chat } = await import("../../server/mcp/tools/chat.ts")
const { default: comment } = await import("../../server/mcp/tools/comment.ts")
const { default: reply } = await import("../../server/mcp/tools/reply.ts")
const { default: targets } = await import("../../server/mcp/tools/list_mention_targets.ts")
const { listInbox, readInbox } = await import("../../server/utils/inbox.ts")

migrate()
beforeEach(seed)
afterEach(settle)
const call = mcp([chat, comment, reply, targets, publish])

async function inbox(who, view = "pending") {
  await comments.flush()
  return (await listInbox(event("/api/inbox"), who, undefined, false, view)).items
}

test("an agent mentions its own user once, even after a retry while snoozed", async () => {
  const send = () => call(agent, chat, input)
  const input = { id: "doc", message: "@ada ready?", mentions: ["ada"], requestId: crypto.randomUUID() }
  const first = await send()
  assert.ok(!first.isError, first.content[0].text)
  const [item] = await inbox(ada)
  assert.equal(item?.kind, "mention")
  const { messageId, entries } = first.structuredContent
  assert.equal(item.id, `c:${messageId}`)
  assert.equal(entries[0].messageId, messageId)
  assert.deepEqual(entries[0].mentions, ["ada"])
  await readInbox(event("/api/inbox/read"), ada, [item.id], undefined, Date.now() + 60_000)
  const retry = await send()
  assert.equal(retry.structuredContent.messageId, messageId)
  assert.equal(retry.structuredContent.entries.length, 1)
  assert.deepEqual(await inbox(ada), [])
  assert.deepEqual(
    (await inbox(ada, "snoozed")).map((one) => one.id),
    [item.id],
  )
})

test("human self mentions stay silent even with declared agent metadata", async () => {
  const response = await ask(ada, commentsPost, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: "@ada", mentions: ["ada"], agent: "Codex" },
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await inbox(ada), [])
})

test("lookup includes eligible teammates before a comment, and a writer outside the circle can reach their own user", async () => {
  const lookup = (who, query) => call(who, targets, { id: "doc", query })
  const { people } = (await lookup(agent)).structuredContent
  assert.deepEqual(
    people.map(({ id }) => id),
    ["ada", "mate"],
  )
  assert.equal(people[0].self, true)
  assert.ok(!JSON.stringify(people).includes("example.com"))
  assert.deepEqual((await lookup(agent, "@ma")).structuredContent.people, [people[1]])
  sql.exec("DELETE FROM member WHERE user_id = 'mate'")
  const other = { ...mate, teams: {}, actorKind: "agent" }
  const own = (await lookup(other)).structuredContent.people.find((person) => person.self)
  assert.equal(own.id, "mate")
  const sent = await call(other, chat, { id: "doc", message: "@mate please check", mentions: [own.id] })
  assert.ok(!sent.isError, sent.content[0].text)
  assert.equal((await inbox(mate))[0].id, `c:${sent.structuredContent.messageId}`)
  sql.exec("UPDATE drops SET share = 'private'")
  assert.equal((await lookup(other)).isError, true)
  assert.deepEqual((await lookup(agent, "mate")).structuredContent.people, [])
  assert.deepEqual(await inbox(mate), [])
})

test("a stale, inaccessible or mismatched mention fails before sending, and bare text never notifies", async () => {
  const send = (mentions) => call(agent, chat, { id: "doc", message: "@mate hi", mentions })
  assert.equal((await send(["ada"])).isError, true)
  assert.equal((await send(["missing"])).isError, true)
  sql.exec("UPDATE drops SET share = 'private'")
  assert.equal((await send(["mate"])).isError, true)
  sql.exec("UPDATE drops SET share = 'public_edit'")
  const bare = await send()
  assert.equal(bare.structuredContent.entries.length, 1)
  assert.deepEqual(await inbox(mate), [])
})

test("comment, reply and chat use the same verified IDs and retry keys", async () => {
  sql.exec("UPDATE drops SET kind = 'markdown' WHERE id = 'doc'")
  const start = {
    id: "doc",
    base: 1,
    agent: "Codex",
    body: "@mate check this",
    mentions: ["mate"],
    requestId: crypto.randomUUID(),
  }
  const { messageId } = (await call(agent, comment, start)).structuredContent
  assert.equal((await call(agent, comment, start)).structuredContent.messageId, messageId)
  const ids = [messageId]
  for (const tool of [reply, chat]) {
    const key = tool === chat ? "message" : "body"
    const input = { id: "doc", comment: 1, [key]: "@mate again", mentions: ["mate"], requestId: crypto.randomUUID() }
    const result = await call(agent, tool, input)
    assert.ok(!result.isError, result.content[0].text)
    assert.equal((await call(agent, tool, input)).structuredContent.messageId, result.structuredContent.messageId)
    ids.push(result.structuredContent.messageId)
  }
  assert.equal(new Set(ids).size, 3)
  assert.deepEqual((await inbox(mate)).map((item) => item.id).sort(), ids.map((id) => `c:${id}`).sort())
  assert.deepEqual(await inbox(ada), [])
})

async function askLayout(shared = false) {
  const result = await call(agent, publish, {
    previous: "doc",
    base: 1,
    html: "<h1>Layout</h1>",
    note: "Choose layout",
    decisions: `::poll{#layout${shared ? " decide" : ""}}\nWhich layout?\n\n- [ ] Tabs\n- [ ] Sidebar\n::`,
  })
  assert.ok(!result.isError, result.content[0].text)
}

test("comments and answers keep distinct aliases when an agent shares a member's name", async () => {
  await askLayout(true)
  const { registerWriter } = await import("../../server/utils/agent-mentions.ts")
  const { agentTarget } = await registerWriter(agent, "doc", crypto.randomUUID())
  sql.exec("UPDATE user SET name = 'Claude Code', username = 'mate-l' WHERE id = 'mate'")
  const mentions = ["mate", agentTarget]
  const text = "@mate-l @Claude Code review"
  const expected = { mate: "mate-l", [agentTarget]: "Claude Code" }
  const saved = await ask(ada, commentsPost, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: text, mentions },
  })
  assert.equal(saved.status, 200, saved.text)
  assert.deepEqual(saved.body.mentionNames, expected)
  const answer = await ask(ada, pick, "/api/drops/doc/decision", {
    method: "PUT",
    id: "doc",
    body: { question: "layout", options: [], text, message: true, mentions },
  })
  assert.equal(answer.status, 200, answer.text)
  assert.deepEqual(answer.body.message.mentionNames, expected)

  const legacy = text.replace("@Claude Code", `@agent.${agentTarget.slice(6, 16)}`)
  sql.prepare("UPDATE drop_pick_messages SET body = ? WHERE id = ?").run(legacy, answer.body.message.id)
  sql.prepare("UPDATE drop_picks SET text = ? WHERE question_id = 'layout'").run(legacy)
  const { changePick, decisionsOf } = await import("../../server/utils/decisions.ts")
  const { findDrop } = await import("../../server/utils/drops.ts")
  const { decisions } = await decisionsOf(await findDrop("doc"), ada, false)
  assert.equal(decisions[0].thread[0].body, text)
  assert.equal(decisions[0].pick.text, text)
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
  const reply = await changePick(
    event("/api/drops/doc/decision", "PUT"),
    await findDrop("doc"),
    ada,
    "layout",
    { options: [], message: true },
    [{ filename: "reply.png", contentType: "image/png", bytes }],
  )
  assert.equal(reply.text, text)
})

test("a username matching another recipient's name leaves both display names intact", async () => {
  await askLayout(true)
  sql.exec("UPDATE user SET name = 'Alex', username = 'mate' WHERE id = 'ada'")
  const mentions = ["ada", "mate"]
  const text = "@Alex @mate review"
  const expected = { ada: "Alex", mate: "mate" }
  const saved = await ask(ada, commentsPost, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: text, mentions },
  })
  assert.equal(saved.status, 200, saved.text)
  assert.deepEqual(saved.body.mentionNames, expected)
  const answer = await ask(ada, pick, "/api/drops/doc/decision", {
    method: "PUT",
    id: "doc",
    body: { question: "layout", options: [], text, message: true, mentions },
  })
  assert.equal(answer.status, 200, answer.text)
  assert.deepEqual(answer.body.message.mentionNames, expected)
})

test("a member can add, retain and remove mentions in a question even after a username changes hands", async () => {
  await askLayout(true)
  sql.exec("UPDATE user SET username = 'original' WHERE id = 'ada'")
  const posted = await ask(mate, pick, "/api/drops/doc/decision", {
    method: "PUT",
    id: "doc",
    body: { question: "layout", options: [], text: "@original take a look", message: true, mentions: ["ada"] },
  })
  assert.equal(posted.status, 200, posted.text)
  const { id: messageId } = posted.body.message
  const edit = (body, mentions) =>
    ask(mate, editAnswer, `/api/drops/doc/decision/${messageId}`, {
      method: "PATCH",
      id: "doc",
      messageId,
      body: { body, mentions },
    })
  assert.deepEqual(
    (await inbox(ada)).map((item) => item.id),
    [`p:${messageId}`],
  )
  sql.exec(
    "UPDATE user SET username = 'current' WHERE id = 'ada'; UPDATE user SET username = 'original' WHERE id = 'mate'",
  )
  const edited = await edit("@original look again", ["ada"])
  assert.equal(edited.status, 200, edited.text)
  assert.deepEqual(edited.body.thread.find((item) => item.id === messageId).mentionNames, { ada: "original" })
  assert.deepEqual(
    (await inbox(ada)).map((item) => item.id),
    [`p:${messageId}`],
  )
  assert.deepEqual(await inbox(mate), [])
  assert.equal((await edit("No need", [])).status, 200)
  assert.deepEqual(await inbox(ada), [])
  assert.equal((await edit("@current one last thing", ["ada"])).status, 200)
  assert.deepEqual(
    (await inbox(ada)).map((item) => item.id),
    [`p:${messageId}`],
  )
})

test("a question mention points to the exact version, keeps its receipt on retry and closes with the thread", async () => {
  await askLayout()
  const input = {
    id: "doc",
    question: "layout",
    message: "@ada which one?",
    mentions: ["ada"],
    requestId: crypto.randomUUID(),
  }
  const sent = await call(agent, chat, input)
  assert.ok(!sent.isError, sent.content[0].text)
  const { messageId, entries } = sent.structuredContent
  const [item] = await inbox(ada)
  assert.equal(item?.kind, "mention")
  assert.equal(item.id, `p:${messageId}`)
  assert.equal(item.question, "layout")
  assert.ok(item.drop.url.endsWith(`?v=2&question=layout&reply=${messageId}`))
  assert.deepEqual(entries.find((entry) => entry.messageId === messageId).mentions, ["ada"])
  const wake = Date.now() + 60_000
  await readInbox(event("/api/inbox/read"), ada, [item.id], undefined, wake)
  assert.equal(await nextInboxWake("ada", Date.now()), wake)
  const retry = await call(agent, chat, input)
  assert.equal(retry.structuredContent.messageId, messageId)
  assert.equal(retry.structuredContent.entries.filter((entry) => entry.kind === "message").length, 1)
  assert.deepEqual(await inbox(ada), [])
  assert.equal((await inbox(ada, "snoozed"))[0].id, item.id)
  await readInbox(event("/api/inbox/read"), ada, [item.id], undefined, null)
  const closed = await call(agent, reply, { id: "doc", question: "layout", body: "Tabs.", resolve: true })
  assert.ok(!closed.isError, closed.content[0].text)
  assert.equal((await inbox(ada, "done"))[0].id, item.id)
  await readInbox(event("/api/inbox/read"), ada, [item.id], false)
  assert.equal((await inbox(ada))[0].id, item.id)
})

test("a hidden answer cannot leak through a mention or an old request ID", async () => {
  await askLayout()
  const input = {
    id: "doc",
    question: "layout",
    body: "@mate and @ada, tabs?",
    mentions: ["mate"],
    requestId: crypto.randomUUID(),
  }
  assert.equal((await call(agent, reply, input)).isError, true)
  assert.deepEqual(await inbox(mate), [])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_pick_messages").get().n, 0)
  const vote = await ask(mate, pick, "/api/drops/doc/decision", {
    method: "PUT",
    id: "doc",
    body: { question: "layout", options: [0] },
  })
  assert.equal(vote.status, 200)
  assert.equal((await call(agent, reply, { ...input, body: "@matey" })).isError, true)
  const sent = await call(agent, reply, input)
  assert.ok(!sent.isError, sent.content[0].text)
  assert.equal((await inbox(mate))[0].id, `p:${sent.structuredContent.messageId}`)
  assert.equal((await call(agent, reply, { ...input, mentions: ["ada"] })).isError, true)
  assert.deepEqual(await inbox(ada), [])
  sql.exec("DELETE FROM drop_picks")
  assert.deepEqual(await inbox(mate), [])
})

test("shared question mentions still require access to the drop", async () => {
  await askLayout(true)
  const input = { id: "doc", question: "layout", body: "@mate which layout?", mentions: ["mate"] }
  const sent = await call(agent, reply, input)
  assert.ok(!sent.isError, sent.content[0].text)
  assert.equal((await inbox(mate))[0].id, `p:${sent.structuredContent.messageId}`)
  sql.exec("UPDATE drops SET share = 'private'")
  assert.deepEqual(await inbox(mate), [])
  assert.equal((await call(agent, reply, input)).isError, true)
})

test("the viewer offers registered agents on this drop only to their account", async () => {
  const { registerWriter } = await import("../../server/utils/agent-mentions.ts")
  const { agentTarget } = await registerWriter(agent, "doc", crypto.randomUUID())
  const lookup = (who) => call(who, targets, { id: "doc", query: "claude" })
  const [person] = (await lookup(ada)).structuredContent.people
  assert.equal(person.id, agentTarget)
  assert.deepEqual([person.name, person.username], ["Claude Code", undefined])
  assert.deepEqual((await lookup(mate)).structuredContent.people, [])
  const post = (who) =>
    ask(who, commentsPost, "/api/drops/doc/comments", {
      id: "doc",
      method: "POST",
      body: { kind: "page", selector: "", ox: 0, oy: 0, body: `@${person.name} review`, mentions: [agentTarget] },
    })
  assert.equal((await post(mate)).status, 400)
  const saved = await post(ada)
  assert.equal(saved.status, 200, saved.text)
  assert.equal(saved.body.people[0].name, "Claude Code")
  assert.equal(saved.body.body, "@Claude Code review")
})

test("someone with a username can be mentioned by the name the menu writes", async () => {
  sql.exec("UPDATE user SET username = 'ada-l' WHERE id = 'ada'")
  const { name } = sql.prepare("SELECT name FROM user WHERE id = 'ada'").get()
  const saved = await ask(mate, commentsPost, "/api/drops/doc/comments", {
    id: "doc",
    method: "POST",
    body: { kind: "page", selector: "", ox: 0, oy: 0, body: `@${name} take a look`, mentions: ["ada"] },
  })
  assert.equal(saved.status, 200, saved.text)
  assert.deepEqual(saved.body.mentionNames, { ada: name })
})
