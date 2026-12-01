import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { sql, state, event, migrate, reset, insertDrop, who } from "../cost/harness.mjs"

const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { default: approve } = await import("../../server/api/drops/[id]/approval.put.ts")
const { default: unapprove } = await import("../../server/api/drops/[id]/approval.delete.ts")

migrate()
const mate = { ...who, userId: "mate", name: "Mate", email: "mate@example.com", actorName: "Mate" }
const PR = JSON.stringify([{ url: "https://github.com/acme/app/pull/12" }])

beforeEach(() => {
  reset()
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review", visibility: "public" })
  insertDrop("first", { parent_id: "folder", updated_at: 30, resources: PR })
  insertDrop("second", { parent_id: "folder", updated_at: 20 })
  insertDrop("third", { parent_id: "folder", updated_at: 10 })
  insertDrop("sub", { kind: "folder", blob_key: null, parent_id: "folder", updated_at: 40 })
  insertDrop("link", {
    kind: "link",
    blob_key: null,
    parent_id: "folder",
    site_url: "https://example.com",
    updated_at: 50,
  })
  insertDrop("gone", { parent_id: "folder", updated_at: 60, trashed_at: Date.now(), trash_reason: "deleted" })
})

const detailOf = async (id, person = who) => dropDetail(await findDrop(id), person, "https://drop.example")

function call(handler, id, person) {
  state.who = person
  const request = event(`/api/drops/${id}/approval`, handler === approve ? "PUT" : "DELETE")
  request.context.params = { id }
  return handler(request)
}

test("a drop in a folder lists the folder's items in the folder page's order, without subfolders, links or the Trash", async () => {
  const detail = await detailOf("second")
  assert.deepEqual(detail.folderReview.folder, { id: "folder", link: "folder", slug: "review", title: "Review" })
  assert.equal(detail.folderReview.at, 1)
  assert.deepEqual(
    detail.folderReview.items.map(({ id, pr, approved }) => ({ id, pr, approved })),
    [
      { id: "first", pr: true, approved: false },
      { id: "second", pr: false, approved: false },
      { id: "third", pr: false, approved: false },
    ],
  )
  assert.equal(detail.approval, null)
  assert.equal((await detailOf("third")).folderReview.at, 2)
})

test("a drop outside a folder, and a folder itself, have no folder review", async () => {
  insertDrop("alone")
  const alone = await detailOf("alone")
  assert.equal(alone.folderReview, undefined)
  assert.equal(alone.approval, null)
  const folder = await detailOf("folder")
  assert.equal(folder.folderReview, undefined)
  assert.equal(folder.approval, undefined)
})

test("approving marks the item for everyone, survives a new version, and undo clears it", async () => {
  const { approval } = await call(approve, "first", who)
  assert.equal(approval.version, 1)
  assert.equal(approval.by, "Owner")
  sql.prepare("UPDATE drops SET version = 2 WHERE id = 'first'").run()
  const detail = await detailOf("first")
  assert.equal(detail.approval.version, 1)
  assert.equal(detail.approval.by, "Owner")
  assert.equal(detail.folderReview.items[0].approved, true)
  const visitor = await detailOf("second", null)
  assert.deepEqual(
    visitor.folderReview.items.map((item) => item.approved),
    [true, false, false],
  )
  assert.equal((await detailOf("first", null)).approval.by, undefined)
  await call(approve, "first", who)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_approvals").get().n, 1)
  assert.equal(sql.prepare("SELECT version FROM drop_approvals").get().version, 2)
  assert.deepEqual(await call(unapprove, "first", who), { approval: null })
  assert.equal((await detailOf("first")).approval, null)
})

test("someone who can comment approves; an agent, a visitor, or someone who can't open it can't", async () => {
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'second'").run()
  sql.prepare("UPDATE drops SET share = 'public_comment' WHERE id = 'folder'").run()
  assert.equal((await call(approve, "second", mate)).approval.by, "Mate")
  await call(unapprove, "second", mate)
  await assert.rejects(call(approve, "second", { ...who, actorKind: "agent", actorName: "Agent" }), { status: 403 })
  await assert.rejects(call(unapprove, "second", { ...who, actorKind: "agent", actorName: "Agent" }), { status: 403 })
  await assert.rejects(call(approve, "second", null), { status: 401 })
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'folder'").run()
  await assert.rejects(call(approve, "second", mate), { status: 404 })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_approvals").get().n, 0)
})

test("a folder the viewer can't open gives no folder review", async () => {
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'folder'").run()
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = 'second'").run()
  const detail = await detailOf("second", mate)
  assert.equal(detail.folderReview, undefined)
  assert.equal(detail.approval, null)
})

test("folder review checks the folder and each child's own publisher", async () => {
  sql.exec("UPDATE drops SET team_folder = 1, owner_id = 'mate' WHERE id = 'folder'")
  insertDrop("missing-owner", { parent_id: "folder", owner_id: "deleted", resources: PR })
  sql.exec("INSERT INTO user (id, name, email, banned) VALUES ('banned', 'Banned', 'banned@example.com', 1)")
  insertDrop("banned-owner", { parent_id: "folder", owner_id: "banned", resources: PR })
  assert.deepEqual(
    (await detailOf("first")).folderReview.items.map((item) => item.id),
    ["first", "second", "third"],
  )
  sql.exec("UPDATE user SET banned = 1 WHERE id = 'mate'")
  assert.equal((await detailOf("first")).folderReview, undefined)
})

test("a notes folder orders its notes by domain, as its page does", async () => {
  insertDrop("notes", { kind: "folder", blob_key: null, role: "notes-folder", title: "Notes" })
  insertDrop("plain", { parent_id: "notes", updated_at: 90 })
  insertDrop("site-a", { parent_id: "notes", role: "notes", site_url: "https://a.example.com/x", updated_at: 80 })
  insertDrop("site-b", { parent_id: "notes", role: "notes", site_url: "https://b.example.org/y", updated_at: 95 })
  insertDrop("site-a2", { parent_id: "notes", role: "notes", site_url: "https://a.example.com/z", updated_at: 70 })
  const detail = await detailOf("site-a2")
  assert.deepEqual(
    detail.folderReview.items.map((item) => item.id),
    ["plain", "site-b", "site-a", "site-a2"],
  )
  assert.equal(detail.folderReview.at, 3)
})

test("a team folder checks each item's own owner, and the folder's, before listing it", async () => {
  sql.prepare("INSERT INTO user (id, name, email, banned) VALUES ('gone', 'Gone', 'gone@example.com', 1)").run()
  sql.prepare("UPDATE drops SET team_folder = 1 WHERE id = 'folder'").run()
  sql.prepare("UPDATE drops SET owner_id = 'gone' WHERE id = 'third'").run()
  assert.deepEqual(
    (await detailOf("second")).folderReview.items.map((item) => item.id),
    ["first", "second"],
  )
  sql.prepare("UPDATE drops SET owner_id = 'gone' WHERE id = 'folder'").run()
  assert.equal((await detailOf("second")).folderReview, undefined)
})
