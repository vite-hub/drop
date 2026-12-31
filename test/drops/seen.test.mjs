import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { beforeEach, test } from "vite-plus/test"
import { sql, state, migrate, reset, insertDrop, who } from "../cost/harness.mjs"

const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { unseenOn } = await import("../../server/utils/seen.ts")
const { default: seen } = await import("../../server/api/drops/[id]/seen.put.ts")
const { default: readSeen } = await import("../../server/api/drops/[id]/seen.get.ts")

migrate()
const mate = { ...who, userId: "mate", name: "Mate", email: "mate@example.com", actorName: "Mate" }

let thread = 0
/** A thread on the drop, its first message by `by` at `at`, and replies as [author, at] pairs. */
function comment(dropId, by, at, replies = []) {
  const id = `t${++thread}`
  sql
    .prepare(
      "INSERT INTO vitehub_comment_threads (id, scope, n, subject_kind, subject_id, anchor, metadata, revision, status, author_id, author_name, created_at, updated_at) VALUES (?, ?, ?, 'drop', ?, '{\"kind\":\"page\"}', '{}', 1, 'open', ?, ?, ?, ?)",
    )
    .run(id, `drop:${dropId}`, thread, dropId, by.userId, by.name, at, at)
  for (const [index, [author, when]] of [[by, at], ...replies].entries())
    sql
      .prepare(
        "INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at) VALUES (?, ?, 'Hi', ?, ?, '[]', '[]', ?)",
      )
      .run(`${id}-${index}`, id, author.userId, author.name, when)
  return `${id}-0`
}

function markSeen(id, person, messages = []) {
  state.who = person
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/seen`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages }),
    }),
  )
  request.context.params = { id }
  return seen(request)
}

beforeEach(() => {
  reset()
  thread = 0
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review", visibility: "public" })
  insertDrop("doc", { parent_id: "folder", visibility: "public" })
  insertDrop("other", { parent_id: "folder", visibility: "public" })
})

test("before someone opens the comments, everything others wrote is new, and what they wrote never is", async () => {
  comment("doc", mate, 10, [
    [who, 20],
    [mate, 30],
  ])
  comment("doc", who, 40)
  const found = await unseenOn(["doc", "other"], who)
  assert.deepEqual(Object.fromEntries(found), { doc: { count: 2, at: 30, by: "Mate" } })
  assert.equal((await unseenOn(["doc"], null)).size, 0)
})

test("only loaded messages are marked, even if an unloaded reply shares their timestamp", async () => {
  const first = comment("doc", mate, 10, [[mate, 10]])
  const other = comment("other", mate, 20)
  const newer = comment("doc", mate, 30)
  sql.prepare("UPDATE vitehub_comment_threads SET revision = 2 WHERE id = 't3'").run()
  await markSeen("doc", who, [first, other, first])
  await markSeen("doc", who, [first])
  assert.deepEqual(state.notices, [
    { definition: "inbox", room: "items", body: { type: "inbox" }, users: [who.userId] },
  ])
  assert.equal((await unseenOn(["doc"], who)).get("doc").count, 2)
  assert.equal((await unseenOn(["other"], who)).get("other").count, 1)
  await markSeen("doc", who, ["t1-1", newer])
  assert.equal((await unseenOn(["doc"], who)).size, 0)
  assert.equal((await unseenOn(["doc"], mate)).size, 0, "the marker is per person")
})

test("an agent cannot acknowledge messages for its user", async () => {
  const message = comment("doc", mate, 10)
  await assert.rejects(markSeen("doc", { ...who, actorKind: "agent" }, [message]), { status: 403 })
  assert.equal((await unseenOn(["doc"], who)).get("doc").count, 1)
})

test("a drop's page and its folder's rows say what's new", async () => {
  comment("doc", mate, 10)
  comment("other", mate, 20, [[mate, 30]])
  const doc = await dropDetail(await findDrop("doc"), who, "https://drop.example")
  assert.equal(doc.unseen.count, 1)
  assert.deepEqual(
    doc.folderReview.items.map(({ id, unseen }) => [id, unseen?.count]),
    [
      ["doc", 1],
      ["other", 2],
    ],
  )
  const folder = await dropDetail(await findDrop("folder"), who, "https://drop.example")
  assert.deepEqual(Object.fromEntries(folder.children.map((child) => [child.id, child.unseen?.count])), {
    doc: 1,
    other: 2,
  })
})

test("someone who can't see the drop can't mark it", async () => {
  insertDrop("secret", { owner_id: "owner", visibility: "private" })
  await assert.rejects(markSeen("secret", mate), { status: 404 })
})

test("the badge read returns the current count without acknowledging the loaded version", async () => {
  const first = comment("doc", mate, 10)
  state.who = who
  const badge = async (id) => {
    const request = new H3Event(new Request(`https://drop.example/api/drops/${id}/seen?v=1`))
    request.context.params = { id }
    return readSeen(request)
  }
  assert.deepEqual(await badge("doc"), { count: 1, messages: [first] })
  assert.deepEqual(await badge("doc"), { count: 1, messages: [first] })
  await markSeen("doc", who, [first])
  assert.deepEqual(await badge("doc"), { count: 0, messages: [] })
  insertDrop("secret", { owner_id: "owner", visibility: "private" })
  state.who = mate
  await assert.rejects(badge("secret"), { status: 404 })
})

test("an agent's reply is new for its human until they open it", async () => {
  comment("doc", who, 10, [[who, 20]])
  sql.prepare("UPDATE vitehub_comment_messages SET actor = ? WHERE id = 't1-1'").run(JSON.stringify({ id: "codex" }))
  assert.deepEqual((await unseenOn(["doc"], who, true)).get("doc").messages, ["t1-1"])
  assert.equal((await unseenOn(["doc"], { ...who, actorKind: "agent" })).size, 0)
  await markSeen("doc", who, ["t1-1"])
  assert.equal((await unseenOn(["doc"], who)).size, 0)
})

test("opening a long thread records the loaded replies in one write and notifies once", async () => {
  const first = comment(
    "doc",
    mate,
    10,
    Array.from({ length: 200 }, () => [mate, 10]),
  )
  const loaded = Array.from({ length: 200 }, (_, index) => `t1-${index}`)
  let writes = 0
  state.holdWrites = () => {
    writes++
  }
  await markSeen("doc", who, [...loaded, first])
  assert.equal(writes, 1)
  await markSeen("doc", who, loaded)
  assert.deepEqual((await unseenOn(["doc"], who, true)).get("doc").messages, ["t1-200"])
  assert.deepEqual(
    state.notices.map((notice) => notice.users),
    [[who.userId]],
  )
})
