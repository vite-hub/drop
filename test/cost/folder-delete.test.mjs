import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import {
  insertDrop,
  insertVersion,
  migrate,
  objects,
  queries,
  reset,
  roundTrips,
  sql,
  state,
  threads,
} from "./harness.mjs"

state.liveEditing = true
const { default: comments } = await import("../../server/comments.ts")
const { deleteDrop, deleteExpiredDrops, drainBlobCleanup, findDrop } = await import("../../server/utils/drops.ts")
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

const count = (table) => sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n

async function appFolder(root, apps, files) {
  insertDrop(root, { kind: "folder", blob_key: null })
  for (let app = 0; app < apps; app++) {
    const id = `${root}-app${app}`
    insertDrop(id, { kind: "app", blob_key: null, parent_id: root })
    for (let file = 0; file < files; file++) {
      const key = `apps/${id}/file${file}.txt`
      sql.prepare("INSERT INTO drop_files VALUES (?, ?, ?, 8)").run(id, `file${file}.txt`, key)
      objects.set(key, { body: new Blob(["file"]) })
    }
  }
}

test("a folder of apps with many files stays inside D1's limits on bound parameters and statement size", async () => {
  await appFolder("big", 60, 120)
  const before = queries.length
  await deleteDrop(await findDrop("big"))
  assert.equal(objects.size, 0)
  assert.equal(count("blob_cleanup"), 0)
  assert.equal(count("drops"), 0)
  for (const { query, params } of queries.slice(before)) {
    assert.ok(params.length <= 100, `${params.length} bound parameters in ${query.slice(0, 80)}`)
    assert.ok(query.length <= 100_000, `${query.length} characters in ${query.slice(0, 80)}`)
  }
})

test("storage failing for one batch leaves its files queued, no row pointing at a missing file, and a drain finishes", async () => {
  await folder("gone", 120, false)
  const remove = state.blob.delete
  let calls = 0
  state.blob.delete = async (keys) => (++calls === 2 ? [new Error("injected blob delete failure")] : remove(keys))
  try {
    await deleteDrop(await findDrop("gone"))
  } finally {
    state.blob.delete = remove
  }
  assert.equal(count("drops"), 0)
  assert.equal(count("drop_versions"), 0)
  assert.ok(objects.size > 0)
  assert.deepEqual(
    [...objects.keys()].sort(),
    sql
      .prepare("SELECT blob_key FROM blob_cleanup ORDER BY blob_key")
      .all()
      .map((row) => row.blob_key),
  )
  await drainBlobCleanup()
  assert.equal(count("blob_cleanup"), 0)
  assert.equal(objects.size, 0)
})

test("one hourly cleanup finishes the backlog that a storage outage left", async () => {
  await folder("gone", 120, false)
  state.failDelete = true
  await deleteDrop(await findDrop("gone"))
  state.failDelete = false
  assert.ok(count("blob_cleanup") > 400)
  assert.equal(objects.size, count("blob_cleanup"))
  await deleteExpiredDrops(new Date())
  assert.equal(count("blob_cleanup"), 0)
  assert.equal(objects.size, 0)
})

test("one hourly cleanup removes the comments that an outage left behind", async () => {
  await folder("gone", 60)
  sql.exec(`CREATE TRIGGER fail_comment_cleanup BEFORE DELETE ON vitehub_comment_threads
    BEGIN SELECT RAISE(ABORT, 'Comments unavailable'); END`)
  try {
    await deleteDrop(await findDrop("gone"))
  } finally {
    sql.exec("DROP TRIGGER fail_comment_cleanup")
  }
  assert.ok(count("comment_cleanup") > 60)
  await deleteExpiredDrops(new Date())
  assert.equal(count("comment_cleanup"), 0)
  assert.deepEqual(threads(), [])
})

test("a database error in the second batch leaves the first one gone and a tree that a second delete finishes", async () => {
  await folder("gone", 120, false)
  await doc("beside", null, false)
  const total = count("drops")
  sql.exec(`CREATE TRIGGER fail_second_batch BEFORE DELETE ON drops
    WHEN (SELECT count(*) FROM drops) <= ${total - 50}
    BEGIN SELECT RAISE(ABORT, 'Database unavailable'); END`)
  try {
    await assert.rejects(deleteDrop(await findDrop("gone")), /Database unavailable|Failed query/)
  } finally {
    sql.exec("DROP TRIGGER fail_second_batch")
  }
  assert.equal(count("drops"), total - 50)
  assert.equal(
    sql
      .prepare(
        "SELECT count(*) AS n FROM drops WHERE parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM drops)",
      )
      .get().n,
    0,
  )
  for (const { blob_key: key } of sql.prepare("SELECT blob_key FROM drops WHERE blob_key IS NOT NULL").all())
    assert.ok(objects.has(key), `${key} is missing`)
  await deleteDrop(await findDrop("gone"))
  assert.deepEqual(
    sql
      .prepare("SELECT id FROM drops")
      .all()
      .map((row) => row.id),
    ["beside"],
  )
  assert.equal(count("drop_versions"), 1)
  assert.deepEqual([...objects.keys()].sort(), [
    "beside-v1.md",
    "beside.md",
    "drafts/beside/v1.md",
    "drafts/beside/v2.md",
  ])
  assert.equal(count("blob_cleanup"), 0)
})

test("two deletes of the same folder at once end with the tree gone and no queue left", async () => {
  await doc("beside", null)
  const beside = left()
  await folder("gone", 120)
  const row = await findDrop("gone")
  await Promise.all([deleteDrop(row), deleteDrop(row)])
  assert.deepEqual(left(), beside)
})

test("a document added while a folder is deleted becomes an orphan that the hourly cleanup removes", async () => {
  insertDrop("box", { kind: "folder", blob_key: null })
  for (let i = 0; i < 51; i++) await doc(`note${i}`, "box", false)
  sql.exec(`CREATE TRIGGER add_late AFTER DELETE ON blob_cleanup
    WHEN NOT EXISTS (SELECT 1 FROM drops WHERE id = 'late')
    BEGIN INSERT INTO drops (id, owner_id, kind, title, filename, blob_key, size, version, share, actor_kind, actor_name, created_at, updated_at, placed_at, last_accessed_at, parent_id)
      SELECT 'late', owner_id, 'folder', 'late', 'late', NULL, 0, 1, share, actor_kind, actor_name, created_at, updated_at, placed_at, last_accessed_at, 'box' FROM drops WHERE id = 'box';
    END`)
  try {
    await deleteDrop(await findDrop("box"))
  } finally {
    sql.exec("DROP TRIGGER add_late")
  }
  assert.deepEqual(
    sql
      .prepare("SELECT id FROM drops")
      .all()
      .map((row) => row.id),
    ["late"],
  )
  const result = await deleteExpiredDrops(new Date())
  assert.equal(result.orphans, 1)
  assert.equal(count("drops"), 0)
  assert.equal(count("blob_cleanup"), 0)
})
