import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { sql, state, event, migrate, reset, insertDrop, who } from "../cost/harness.mjs"

const { dropDetail, findDrop } = await import("../../server/utils/drops.ts")
const { default: approve } = await import("../../server/api/drops/[id]/approval.put.ts")
const { default: unapprove } = await import("../../server/api/drops/[id]/approval.delete.ts")
const { default: refresh } = await import("../../server/api/drops/[id]/refresh.post.ts")
const { presenceRoom } = await import("../../server/utils/presence.ts")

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

function call(handler, id, person, query = "") {
  state.who = person
  const request = event(`/api/drops/${id}/approval${query}`, handler === approve ? "PUT" : "DELETE")
  request.context.params = { id }
  return handler(request)
}

test("an approval submitted for a stale displayed revision is rejected", async () => {
  const shown = await detailOf("first")
  sql.exec("UPDATE drops SET version = 2 WHERE id = 'first'")
  await assert.rejects(call(approve, "first", who, `?v=${shown.version}`), { status: 409 })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_approvals").get().n, 0)
  assert.equal((await call(approve, "first", who, "?v=2")).approval.version, 2)
})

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

test("approval and undo notify the item's room and a second viewer can refresh the committed state", async () => {
  state.authSecret = "test-secret"
  const request = event("/api/drops/first/refresh", "POST")
  request.context.params = { id: "first" }
  const room = await presenceRoom(request, { id: "first" })
  for (const [handler, approved] of [
    [approve, true],
    [unapprove, false],
  ]) {
    await call(handler, "first", who)
    assert.deepEqual(state.notices.pop(), { definition: "presence", room, body: { type: "approval" } })
    state.who = mate
    assert.deepEqual(await refresh(request), { approved })
  }
})

test("the live approval read does not expose a drop the viewer cannot open", async () => {
  await call(approve, "first", who)
  sql.prepare("UPDATE drops SET quarantined_at = 1 WHERE id = 'first'").run()
  state.who = mate
  const request = event("/api/drops/first/refresh", "POST")
  request.context.params = { id: "first" }
  await assert.rejects(refresh(request), { status: 404 })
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

const linkTo = (id, target, extra = {}) =>
  insertDrop(id, {
    kind: "link",
    blob_key: null,
    parent_id: "folder",
    site_url: `https://drop.example/d/${target}/its-slug`,
    ...extra,
  })

test("a link to a drop in another folder stands for that drop in the review, at the link's place, once", async () => {
  insertDrop("notes", { kind: "folder", blob_key: null, title: "Notes", visibility: "public" })
  insertDrop("weekly", { parent_id: "notes", updated_at: 5, resources: PR })
  linkTo("to-weekly", "weekly", { updated_at: 25 })
  linkTo("to-weekly-again", "weekly", { updated_at: 15 })
  linkTo("to-second", "second", { updated_at: 99 })
  linkTo("to-folder", "sub", { updated_at: 98 })
  linkTo("to-nothing", "missing", { updated_at: 97 })
  const detail = await detailOf("second")
  assert.deepEqual(
    detail.folderReview.items.map(({ id, linked, pr }) => ({ id, linked, pr })),
    [
      { id: "first", linked: undefined, pr: true },
      { id: "weekly", linked: true, pr: true },
      { id: "second", linked: undefined, pr: false },
      { id: "third", linked: undefined, pr: false },
    ],
  )
  assert.equal(detail.folderReview.at, 2)
})

test("linked review items only name source folders the viewer can open", async () => {
  insertDrop("private-folder", { kind: "folder", blob_key: null, title: "Private notes", visibility: "private" })
  insertDrop("shared-note", { parent_id: "private-folder", visibility: "public" })
  linkTo("to-shared-note", "shared-note")
  const visitor = await detailOf("first", null)
  const link = visitor.folderReview.items.find((item) => item.id === "shared-note")
  assert.equal(link.linked, true)
  assert.equal(link.where, undefined)
  const owner = await detailOf("first")
  assert.deepEqual(owner.folderReview.items.find((item) => item.id === "shared-note").where, {
    id: "private-folder",
    title: "Private notes",
  })
})

test("a linked drop opened through the folder counts that folder; opened on its own, its own", async () => {
  insertDrop("notes", { kind: "folder", blob_key: null, title: "Notes", visibility: "public" })
  insertDrop("weekly", { parent_id: "notes", updated_at: 5 })
  insertDrop("other-note", { parent_id: "notes", updated_at: 4 })
  linkTo("to-weekly", "weekly", { updated_at: 25 })
  const through = (folder) =>
    findDrop("weekly").then((row) => dropDetail(row, who, "https://drop.example", undefined, "all", folder))
  const linked = await through("folder")
  assert.equal(linked.folderReview.folder.id, "folder")
  assert.equal(linked.folderReview.at, 1)
  await call(approve, "weekly", who)
  assert.equal((await through("folder")).folderReview.items[1].approved, true)
  assert.equal((await detailOf("first")).folderReview.items[1].approved, true)
  const own = await detailOf("weekly")
  assert.equal(own.folderReview.folder.id, "notes")
  assert.deepEqual(
    own.folderReview.items.map((item) => item.id),
    ["weekly", "other-note"],
  )
  for (const elsewhere of ["notes", "missing", "sub", "first"])
    assert.equal((await through(elsewhere)).folderReview.folder.id, "notes")
  insertDrop("unrelated", { kind: "folder", blob_key: null, title: "Unrelated", visibility: "public" })
  insertDrop("stranger", { parent_id: "unrelated" })
  assert.equal((await through("unrelated")).folderReview.folder.id, "notes")
})

test("a linked drop the viewer can't open, or on another Drop, stays out of the review", async () => {
  insertDrop("secret", { visibility: "private" })
  linkTo("to-secret", "secret", { updated_at: 25 })
  insertDrop("elsewhere", {
    kind: "link",
    blob_key: null,
    parent_id: "folder",
    site_url: "https://other.example/d/first",
  })
  assert.deepEqual(
    (await detailOf("second", mate)).folderReview.items.map((item) => item.id),
    ["first", "second", "third"],
  )
  assert.deepEqual(
    (await detailOf("second")).folderReview.items.map((item) => item.id),
    ["first", "secret", "second", "third"],
  )
  const secret = await findDrop("secret")
  await assert.rejects(dropDetail(secret, mate, "https://drop.example", undefined, "all", "folder"), { status: 404 })
})

test("a quarantined link doesn't bring its drop into the review", async () => {
  insertDrop("away", { visibility: "public" })
  linkTo("to-away", "away", { updated_at: 25, quarantined_at: Date.now() })
  assert.deepEqual(
    (await detailOf("second", mate)).folderReview.items.map((item) => item.id),
    ["first", "second", "third"],
  )
})

test("new external bookmarks don't use up the folder review candidate limit", async () => {
  for (let index = 0; index < 500; index++)
    linkTo(`bookmark-${index}`, "first", { site_url: `https://elsewhere.example/d/first`, updated_at: 100 + index })
  assert.deepEqual(
    (await detailOf("first")).folderReview.items.map((item) => item.id),
    ["first", "second", "third"],
  )
})

test("a folder's children carry their approvals and the drops their links stand for, for agents", async () => {
  const { childReviews, listFolder } = await import("../../server/utils/drops.ts")
  insertDrop("notes", { kind: "folder", blob_key: null, title: "Notes", visibility: "public" })
  insertDrop("weekly", { parent_id: "notes", title: "Weekly notes", version: 3 })
  insertDrop("secret", { visibility: "private" })
  linkTo("to-weekly", "weekly")
  linkTo("to-secret", "secret")
  await call(approve, "weekly", who)
  await call(approve, "first", who)
  const folder = await findDrop("folder")
  const children = await listFolder(folder, undefined, { who: mate })
  const reviews = await childReviews(folder, children, mate, "https://drop.example")
  assert.deepEqual(reviews.get("to-weekly").linked, {
    id: "weekly",
    title: "Weekly notes",
    kind: "markdown",
    version: 3,
  })
  assert.equal(reviews.get("to-weekly").approval.version, 3)
  assert.equal(reviews.get("first").approval.by, "Owner")
  assert.equal(reviews.has("second"), false)
  assert.equal(reviews.has("to-secret"), false)
  assert.equal(reviews.has("link"), false)
})
