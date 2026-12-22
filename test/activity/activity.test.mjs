import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, reset, sql } from "../cost/harness.mjs"
import { migrations } from "../../scripts/migrations.mjs"

const { listActivity } = await import("../../server/utils/activity.ts")
const { addThread, editMessage, replyTo } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")

migrate()
let start
const newestSeq = () => sql.prepare("SELECT coalesce(max(seq), 0) AS seq FROM watch_events").get().seq
beforeEach(() => {
  reset()
  sql.exec("DELETE FROM watch_events; DELETE FROM drop_pick_messages")
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  start = newestSeq()
})

const folder = (id, extra = {}) => insertDrop(id, { kind: "folder", blob_key: null, ...extra })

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
const comment = async (id, author = { id: "mate", name: "Mate" }, actor) =>
  addThread(await findDrop(id), { fields: page, body: "Shorter title", author, ...(actor ? { actor } : {}) })

const since = async (limit) => listActivity(start, limit)
const approve = (drop, version, at = Date.now(), user = "mate") =>
  sql
    .prepare(
      "INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES (?, ?, ?, ?) ON CONFLICT (drop_id) DO UPDATE SET user_id = excluded.user_id, version = excluded.version, at = excluded.at",
    )
    .run(drop, user, version, at)
const pick = (drop, choices, { voter = "", at = Date.now(), text = null, images = null } = {}) =>
  sql
    .prepare(
      "INSERT INTO drop_picks (drop_id, question_id, voter, user_id, choices, text, images, question, version, at) VALUES (?, 'q', ?, 'mate', ?, ?, ?, 'Which?', 1, ?) ON CONFLICT (drop_id, question_id, voter) DO UPDATE SET choices = excluded.choices, text = excluded.text, images = excluded.images, at = excluded.at",
    )
    .run(drop, voter, JSON.stringify(choices), text, images && JSON.stringify(images), at)
const watchRows = () =>
  sql
    .prepare("SELECT kind FROM watch_events ORDER BY seq")
    .all()
    .map((row) => ({ ...row }))

test("a person's comment and reply carry the drop's owner and folders from when they were written", async () => {
  folder("outer")
  folder("inner", { parent_id: "outer" })
  insertDrop("doc", { parent_id: "inner" })
  const thread = await comment("doc")
  const reply = await replyTo(thread, { id: "owner", name: "Owner" }, "Done")
  const [first, second, ...rest] = await since()
  assert.equal(rest.length, 0)
  assert.deepEqual(
    { ...first, seq: undefined, id: undefined },
    {
      seq: undefined,
      id: undefined,
      type: "comment.created",
      occurredAt: thread.messages[0].createdAt,
      dropId: "doc",
      ownerId: "owner",
      teamId: null,
      folderIds: ["inner", "outer"],
      messageId: thread.messages[0].id,
      threadId: thread.id,
    },
  )
  assert.deepEqual([second.messageId, second.threadId], [reply.id, thread.id])
  assert.ok(first.seq < second.seq)
  assert.match(first.id, /^[0-9a-f]{24}$/)
  assert.deepEqual(
    (await since()).map((item) => item.id),
    [first.id, second.id],
    "IDs stay the same on every read",
  )
})

test("edits and agent comments reach watch but not activity", async () => {
  insertDrop("doc")
  const thread = await comment("doc")
  await editMessage(thread.messages[0], "Shorter title, please")
  await replyTo(thread, { id: "owner", name: "Owner" }, "On it", { actor: { id: "claude", name: "Claude Code" } })
  await comment("doc", { id: "owner", name: "Owner" }, { id: "claude", name: "Claude Code" })
  assert.deepEqual(
    (await since()).map((item) => item.type),
    ["comment.created"],
  )
  assert.deepEqual(watchRows(), [{ kind: "comment" }, { kind: "comment" }], "watch still sees the edit")
})

test("a version counts as approved once, and only when someone approved it", async () => {
  insertDrop("doc", { version: 2 })
  approve("doc", 1, 10)
  approve("doc", 1, 20)
  approve("doc", 1, 30, "owner")
  approve("doc", 2, 40)
  insertDrop("unsigned")
  sql.prepare("INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES ('unsigned', NULL, 1, 50)").run()
  const facts = await since()
  assert.deepEqual(
    facts.map(({ type, version, occurredAt }) => ({ type, version, occurredAt })),
    [
      { type: "approval.granted", version: 1, occurredAt: 10 },
      { type: "approval.granted", version: 2, occurredAt: 40 },
    ],
  )
  assert.equal(facts[0].messageId, undefined)
  assert.equal(watchRows().length, 4, "watch keeps every approval write")
})

test("only a change to the shared answer is a decision; votes, debate and touch-ups aren't", async () => {
  insertDrop("doc")
  pick("doc", ["a"], { at: 10 })
  pick("doc", ["a"], { at: 20 })
  pick("doc", ["b"], { at: 30 })
  pick("doc", ["b"], { at: 40, text: "Because" })
  pick("doc", ["a"], { voter: "mate", at: 50 })
  pick("doc", ["b"], { voter: "mate", at: 60 })
  const debate = sql.prepare(
    "INSERT INTO drop_pick_messages (id, drop_id, question_id, shared, user_id, agent, body, version, at) VALUES (?, 'doc', 'q', ?, 'mate', NULL, 'I disagree', 1, 70)",
  )
  debate.run("shared", 1)
  debate.run("private", 0)
  assert.deepEqual(
    (await since()).map(({ type, occurredAt }) => [type, occurredAt]),
    [
      ["decision.changed", 10],
      ["decision.changed", 30],
      ["decision.changed", 40],
    ],
  )
  assert.equal(watchRows().length, 8)
})

test("shared image changes and clears are recorded once, without adding clears to watch", async () => {
  folder("shelf")
  insertDrop("doc", { parent_id: "shelf" })
  pick("doc", [], { at: 10, images: ["first", "second"] })
  pick("doc", [], { at: 20, images: ["first"] })
  pick("doc", [], { at: 30, images: ["first"] })
  pick("doc", ["a"], { voter: "mate", at: 40 })
  const clear = sql.prepare("DELETE FROM drop_picks WHERE drop_id = 'doc' AND voter = ?")
  const clearedAt = Date.now()
  clear.run("")
  clear.run("")
  clear.run("mate")
  sql.exec("UPDATE drops SET parent_id = NULL WHERE id = 'doc'")

  const facts = await since()
  assert.deepEqual(
    facts.map(({ type }) => type),
    ["decision.changed", "decision.changed", "decision.changed"],
  )
  assert.deepEqual(
    facts.slice(0, 2).map(({ occurredAt }) => occurredAt),
    [10, 20],
  )
  assert.ok(facts[2].occurredAt >= clearedAt && facts[2].occurredAt <= Date.now())
  assert.equal(facts[2].dropId, "doc")
  assert.equal(facts[2].ownerId, "owner")
  assert.deepEqual(facts[2].folderIds, ["shelf"])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM watch_events WHERE drop_id = 'doc'").get().n, 4)
})

test("private notes stay out of activity", async () => {
  folder("notes-folder", { role: "notes-folder" })
  insertDrop("note", { parent_id: "notes-folder", role: "notes", kind: "site", site_url: "https://example.com" })
  insertDrop("filed", { parent_id: "notes-folder" })
  await comment("note")
  await comment("filed")
  approve("filed", 1)
  pick("filed", ["a"])
  assert.deepEqual(await since(), [])
  assert.equal(watchRows().length, 4)
})

test("moves and team folders change what happens next, never what already happened", async () => {
  folder("mine")
  folder("team", { team_folder: 1, team_id: "acme" })
  folder("nested", { parent_id: "team" })
  insertDrop("doc", { parent_id: "mine" })
  approve("doc", 1, 10)
  sql.prepare("UPDATE drops SET parent_id = 'nested', team_id = 'acme' WHERE id = 'doc'").run()
  approve("doc", 2, 20)
  sql.prepare("UPDATE drops SET owner_id = 'mate', parent_id = NULL WHERE id = 'doc'").run()
  approve("doc", 3, 30)
  assert.deepEqual(
    (await since()).map(({ ownerId, teamId, folderIds }) => ({ ownerId, teamId, folderIds })),
    [
      { ownerId: "owner", teamId: null, folderIds: ["mine"] },
      { ownerId: "owner", teamId: "acme", folderIds: ["nested", "team"] },
      { ownerId: "mate", teamId: null, folderIds: [] },
    ],
  )
})

test("activity stops at the same owner and team-folder boundaries as drop ancestry", async () => {
  folder("team", { team_folder: 1, team_id: "acme" })
  folder("replaced", { parent_id: "team", owner_id: "mate", team_folder: 1, team_id: "acme" })
  insertDrop("doc", { parent_id: "replaced" })
  folder("team-child", { parent_id: "replaced", owner_id: "mate", team_folder: 1, team_id: "acme" })
  insertDrop("team-doc", { parent_id: "team-child" })
  await comment("doc")
  sql.exec("UPDATE drops SET kind = 'markdown', team_folder = 0, team_id = NULL WHERE id = 'replaced'")
  await comment("doc")
  approve("team-doc", 1)

  assert.deepEqual(
    (await findDrop("doc")).ancestors.map(({ id }) => id),
    [],
  )
  assert.deepEqual(
    (await findDrop("team-doc")).ancestors.map(({ id }) => id),
    ["team-child"],
  )
  assert.deepEqual(
    (await since()).map(({ teamId, folderIds }) => ({ teamId, folderIds })),
    [
      { teamId: "acme", folderIds: ["replaced", "team"] },
      { teamId: null, folderIds: [] },
      { teamId: "acme", folderIds: ["team-child"] },
    ],
  )
})

test("a link in a folder doesn't bring the drop it points to into that folder", async () => {
  folder("shelf")
  insertDrop("target")
  insertDrop("pointer", { kind: "link", parent_id: "shelf", site_url: "https://drop.example/d/target" })
  await comment("target")
  const [fact] = await since()
  assert.equal(fact.dropId, "target")
  assert.deepEqual(fact.folderIds, [])
})

test("site comments belong to the site even when their metadata points to a screenshot or another drop", async () => {
  folder("shelf")
  insertDrop("site", { kind: "site", parent_id: "shelf", site_url: "https://example.com" })
  insertDrop("shot", { kind: "image", parent_id: "site" })
  insertDrop("elsewhere")
  const thread = await comment("site")
  await comment("shot")
  const message = sql.prepare(
    "INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, mentions, attachments, created_at) VALUES (?, ?, 'Hi', 'mate', '[]', '[]', 1)",
  )
  sql
    .prepare("UPDATE vitehub_comment_threads SET metadata = ? WHERE id = ?")
    .run(JSON.stringify({ dropId: "elsewhere" }), thread.id)
  message.run("forged", thread.id)
  sql.prepare("UPDATE vitehub_comment_threads SET metadata = 'not json' WHERE id = ?").run(thread.id)
  message.run("broken", thread.id)
  assert.deepEqual(
    (await since()).map(({ dropId, folderIds }) => [dropId, folderIds]),
    [
      ["site", ["shelf"]],
      ["site", ["shelf"]],
      ["site", ["shelf"]],
      ["site", ["shelf"]],
    ],
  )
})

test("a write rolled back leaves no activity and no watch event", async () => {
  insertDrop("doc")
  const before = newestSeq()
  sql.exec("BEGIN")
  approve("doc", 1)
  pick("doc", ["a"])
  sql.exec("ROLLBACK")
  assert.equal(newestSeq(), before)
  assert.deepEqual(await since(), [])
  assert.deepEqual(watchRows(), [])
})

test("activity pages by seq, and the start skips what's already recorded", async () => {
  insertDrop("doc", { version: 5 })
  for (const version of [1, 2, 3]) approve("doc", version, version)
  approve("doc", 3, 4)
  const all = await since()
  assert.equal(all.length, 3)
  assert.deepEqual(await since(2), all.slice(0, 2))
  assert.deepEqual(await listActivity(all[1].seq), all.slice(2))
  assert.equal(newestSeq(), all[2].seq + 1, "the start counts writes activity skips")
  assert.deepEqual(await listActivity(newestSeq()), [])
})

test("upgrading keeps watch's events and leaves them out of activity", () => {
  const upgraded = new DatabaseSync(":memory:")
  const all = migrations()
  const at = all.findIndex((migration) => migration.tag.endsWith("_activity_facts"))
  for (const migration of all.slice(0, at)) upgraded.exec(migration.sql)
  upgraded.exec("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')")
  upgraded.exec(
    "INSERT INTO drops (id, owner_id, kind, title, filename, actor_kind, actor_name, created_at, updated_at) VALUES ('doc', 'owner', 'markdown', 'Doc', 'doc.md', 'browser', 'Owner', 1, 1)",
  )
  upgraded.exec("INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES ('doc', 'mate', 1, 1)")
  for (const migration of all.slice(at)) upgraded.exec(migration.sql)
  upgraded.exec("UPDATE drop_approvals SET version = 2, at = 2")
  assert.deepEqual(
    upgraded.prepare("SELECT kind, version, type, owner_id AS ownerId FROM watch_events ORDER BY seq").all(),
    [
      { kind: "approval", version: 1, type: null, ownerId: null },
      { kind: "approval", version: 2, type: "approval.granted", ownerId: "owner" },
    ].map((row) => Object.assign(Object.create(null), row)),
  )
})
