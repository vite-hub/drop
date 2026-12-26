import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, objects, reset, roundTrips, sql, state, threads } from "./harness.mjs"

state.liveEditing = true
const { default: comments } = await import("../../server/comments.ts")
const { deleteDrop, findDrop } = await import("../../server/utils/drops.ts")
const { drainCommentCleanup } = await import("../../server/utils/comments.ts")

migrate()
beforeEach(reset)

async function thread(dropId, scope = `drop:${dropId}`) {
  const [kind, id] = scope.split(":")
  const [error] = await comments.create({
    subject: { kind, id },
    body: "A comment",
    author: { id: "owner", name: "Owner" },
    revision: 1,
    metadata: { dropId, kind: "page", selector: "", ox: 0, oy: 0, ow: 0, oh: 0 },
  })
  assert.ifError(error)
}

const draft = (id, version) => objects.set(`drafts/${id}/v${version}.md`, { body: new Blob(["draft"]) })

async function doc(id, parent, commented = true) {
  insertDrop(id, { parent_id: parent, version: 2 })
  insertVersion(id, 1)
  draft(id, 1)
  draft(id, 2)
  if (commented) await thread(id)
}

async function folder(root, docs, commented = true) {
  insertDrop(root, { kind: "folder", blob_key: null })
  insertDrop(`${root}-sub`, { kind: "folder", blob_key: null, parent_id: root })
  for (let index = 0; index < docs; index++) await doc(`${root}-doc${index}`, `${root}-sub`, commented)
  insertDrop(`${root}-app`, { kind: "app", blob_key: null, parent_id: root })
  for (const path of ["index.html", "style.css"]) {
    sql.prepare("INSERT INTO drop_files VALUES (?, ?, ?, 8)").run(`${root}-app`, path, `apps/${root}/${path}`)
    objects.set(`apps/${root}/${path}`, { body: new Blob(["file"]) })
  }
  insertDrop(`${root}-site`, { kind: "site", blob_key: null, parent_id: `${root}-sub` })
  insertDrop(`${root}-shot`, { kind: "image", blob_key: `${root}-shot.png`, parent_id: `${root}-site` })
  await thread(`${root}-site`, `site:${root}-site`)
  await thread(`${root}-shot`, `site:${root}-site`)
}

const TABLES = ["drops", "drop_versions", "drop_files", "vitehub_comment_messages", "blob_cleanup", "comment_cleanup"]
const left = () => ({
  ...Object.fromEntries(TABLES.map((table) => [table, sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n])),
  threads: threads().map((item) => item.scope),
  blobs: [...objects.keys()].sort(),
})

test("deleting a folder for good removes its whole tree and nothing beside it", async () => {
  await doc("beside", null)
  const beside = left()
  await folder("gone", 60)
  await deleteDrop(await findDrop("gone"))
  assert.deepEqual(left(), beside)
})

test("deleting a folder takes the same round trips for 5 docs as for 40, and comments add one wave per 8 drops", async () => {
  const trips = []
  for (const docs of [5, 40]) {
    await folder(`f${docs}`, docs, false)
    const row = await findDrop(`f${docs}`)
    trips.push(await roundTrips(() => deleteDrop(row)))
  }
  assert.equal(trips[1], trips[0])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drops").get().n, 0)
  await folder("c40", 40)
  const row = await findDrop("c40")
  const withComments = await roundTrips(() => deleteDrop(row))
  assert.ok(withComments < trips[0] + 40, `${withComments} round trips for 40 commented docs`)
  assert.deepEqual(threads(), [])
})

test("a folder that contains itself is deleted once", async () => {
  insertDrop("a", { kind: "folder", blob_key: null, parent_id: "b" })
  insertDrop("b", { kind: "folder", blob_key: null, parent_id: "a" })
  insertDrop("kept")
  await deleteDrop(await findDrop("a"))
  assert.deepEqual(
    sql
      .prepare("SELECT id FROM drops")
      .all()
      .map((row) => row.id),
    ["kept"],
  )
})

async function reviewedSite(id, parent) {
  insertDrop(id, { kind: "site", blob_key: null, parent_id: parent })
  insertDrop(`${id}-shot`, { kind: "image", blob_key: `${id}-shot.png`, parent_id: id })
  await thread(id, `site:${id}`)
  await thread(`${id}-shot`, `site:${id}`)
}

test("two review sites in a folder go with their screenshots' comments and a site outside keeps all of its own", async () => {
  await reviewedSite("outside", null)
  const outside = left()
  insertDrop("box", { kind: "folder", blob_key: null })
  await reviewedSite("one", "box")
  await reviewedSite("two", "box")
  await deleteDrop(await findDrop("box"))
  assert.deepEqual(left(), outside)
  assert.equal(threads().length, 2)
})

test("comment removal that fails midway leaves the rows gone and a queue row that the next drain finishes", async () => {
  insertDrop("box", { kind: "folder", blob_key: null })
  await doc("note", "box")
  await reviewedSite("site", "box")
  sql.exec(`CREATE TRIGGER fail_comment_cleanup BEFORE DELETE ON vitehub_comment_threads
    BEGIN SELECT RAISE(ABORT, 'Comments unavailable'); END`)
  try {
    await deleteDrop(await findDrop("box"))
    assert.equal(sql.prepare("SELECT count(*) AS n FROM drops").get().n, 0)
    assert.equal(threads().length, 3)
    assert.ok(sql.prepare("SELECT count(*) AS n FROM comment_cleanup").get().n > 0)
    assert.equal(sql.prepare("SELECT count(*) AS n FROM blob_cleanup").get().n, 0)
  } finally {
    sql.exec("DROP TRIGGER fail_comment_cleanup")
  }
  await drainCommentCleanup()
  assert.deepEqual(threads(), [])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM comment_cleanup").get().n, 0)
})

test("a document moved out between batches keeps its files and comments", async () => {
  insertDrop("box", { kind: "folder", blob_key: null })
  for (let i = 0; i < 51; i++) await doc(`note${i}`, "box")
  // The first batch has committed by the time its blob cleanup rows are drained.
  sql.exec(`CREATE TRIGGER move_remaining AFTER DELETE ON blob_cleanup
    BEGIN UPDATE drops SET parent_id = NULL WHERE parent_id = 'box'; END`)
  try {
    await deleteDrop(await findDrop("box"))
  } finally {
    sql.exec("DROP TRIGGER move_remaining")
  }
  const remaining = sql.prepare("SELECT id FROM drops WHERE parent_id IS NULL").all()
  assert.equal(remaining.length, 1)
  const [{ id }] = remaining
  assert.deepEqual(left().threads, [`drop:${id}`])
  assert.equal(objects.size, 4)
  assert.ok(objects.has(`drafts/${id}/v2.md`))
})
