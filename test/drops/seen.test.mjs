import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { sql, state, event, migrate, reset, insertDrop, who } from "../cost/harness.mjs"

const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { unseenOn } = await import("../../server/utils/seen.ts")
const { default: seen } = await import("../../server/api/drops/[id]/seen.put.ts")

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
}

function markSeen(id, person) {
  state.who = person
  const request = event(`/api/drops/${id}/seen`, "PUT")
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

test("opening the comments makes them seen, and only what comes after is new", async () => {
  comment("doc", mate, 10)
  await markSeen("doc", who)
  assert.equal((await unseenOn(["doc"], who)).size, 0)
  comment("doc", mate, Date.now() + 1000)
  assert.equal((await unseenOn(["doc"], who)).get("doc").count, 1)
  assert.equal((await unseenOn(["doc"], mate)).size, 0, "the marker is per person")
})

test("a drop's page and its folder's rows say what's new", async () => {
  comment("doc", mate, 10)
  comment("other", mate, 20, [[mate, 30]])
  const doc = await dropDetail(await findDrop("doc"), who, "https://drop.example")
  assert.equal(doc.unseen.count, 1)
  assert.deepEqual(
    doc.folderReview.items.map(({ id, unseen }) => [id, unseen]),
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
