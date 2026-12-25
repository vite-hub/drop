import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { calls, migrate, objects, queries, reset, sql, state, who } from "../cost/harness.mjs"
const { deleteDrop, drainBlobCleanup, findDrop, publishApp, restoreDrop, trashDrop } =
  await import("../../server/utils/drops.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = who
  state.identities = { owner: who }
})

const files = (count, extra = {}) => ({
  "index.html": "<p>home</p>",
  ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`assets/f${i}.js`, `export default ${i}`])),
  ...extra,
})
const rows = (id) => sql.prepare("SELECT path, blob_key, size FROM drop_files WHERE drop_id = ? ORDER BY path").all(id)
const bodies = async () =>
  Object.fromEntries(await Promise.all([...objects].map(async ([key, file]) => [key, await file.body.text()])))

/** Every file the app lists is in storage with its own text, and nothing else is kept. */
async function assertServes(id, expected) {
  const stored = await bodies()
  const listed = rows(id)
  assert.deepEqual(
    listed.map((row) => row.path),
    Object.keys(expected).sort(),
  )
  for (const row of listed) assert.equal(stored[row.blob_key], expected[row.path], row.path)
  assert.deepEqual(Object.keys(stored).sort(), listed.map((row) => row.blob_key).sort())
}

test("an update that sends every file writes and deletes only the files that changed", async () => {
  const first = await publishApp(who, { files: files(40) })
  const before = rows(first.id)
  const puts = []
  const put = state.blob.put
  state.blob.put = async (key, ...rest) => (puts.push(key), put(key, ...rest))
  calls.del = 0
  queries.length = 0
  try {
    await publishApp(who, { id: first.id, files: files(40, { "assets/f7.js": "export default 'seven'" }) })
  } finally {
    state.blob.put = put
  }
  const after = rows(first.id)
  assert.equal(puts.length, 1)
  assert.deepEqual(
    after.filter((row, i) => row.blob_key !== before[i].blob_key).map((row) => row.path),
    ["assets/f7.js"],
  )
  assert.equal(calls.del, 1)
  assert.deepEqual(
    queries.filter(({ query }) => /^insert into "drop_files"/i.test(query)).map(({ params }) => params.length),
    [5],
  )
  await assertServes(first.id, { ...files(40), "assets/f7.js": "export default 'seven'" })
})

test("full resends charge write quota only for changed files", async () => {
  const { id } = await publishApp(who, { files: files(39) })
  const writes = () => sql.prepare("SELECT sum(writes) AS n FROM quota_reservations WHERE committed = 1").get().n
  const updated = files(39, { "assets/f7.js": "export default 'seven'" })
  assert.equal(writes(), 40)
  await publishApp(who, { id, files: updated })
  assert.equal(writes(), 41)
  await publishApp(who, { id, files: updated })
  assert.equal(writes(), 41)
})

test("a first update after the file keys had no hash writes everything once, then reuses", async () => {
  const first = await publishApp(who, { files: files(3) })
  // Keys written before content hashes joined them: apps/<id>/<uuid>/<path>.
  for (const row of rows(first.id)) {
    const legacy = `apps/${first.id}/old/${row.path}`
    objects.set(legacy, objects.get(row.blob_key))
    objects.delete(row.blob_key)
    sql.prepare("UPDATE drop_files SET blob_key = ? WHERE drop_id = ? AND path = ?").run(legacy, first.id, row.path)
  }
  await publishApp(who, { id: first.id, files: files(3) })
  assert.ok(rows(first.id).every((row) => !row.blob_key.includes("/old/")))
  await assertServes(first.id, files(3))
  const settled = rows(first.id)
  await publishApp(who, { id: first.id, files: files(3) })
  assert.deepEqual(rows(first.id), settled)
  await assertServes(first.id, files(3))
})

test("an update that changes 999 of 1,000 files inserts at most 32 rows per statement", async () => {
  const first = await publishApp(who, { files: files(999) })
  queries.length = 0
  const changed = Object.fromEntries(
    Array.from({ length: 999 }, (_, i) => [`assets/f${i}.js`, `export default '${i}!'`]),
  )
  await publishApp(who, { id: first.id, files: changed })
  const inserts = queries.filter(({ query }) => /^insert into "drop_files"/i.test(query))
  assert.equal(inserts.length, Math.ceil(999 / 32))
  assert.ok(inserts.every(({ params }) => params.length <= 100))
  assert.ok(inserts.every(({ query }) => /"publish_token" = \?/.test(query)))
  await assertServes(first.id, { "index.html": "<p>home</p>", ...changed })
})

test("two updates at once keep one winner's files and delete only the loser's", async () => {
  const first = await publishApp(who, { files: files(5) })
  const results = await Promise.allSettled([
    publishApp(who, { id: first.id, files: files(5, { "assets/f1.js": "a" }) }),
    publishApp(who, { id: first.id, files: files(5, { "assets/f1.js": "b", "assets/f2.js": "b" }) }),
  ])
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1)
  const winner = results.findIndex((result) => result.status === "fulfilled")
  await assertServes(
    first.id,
    winner === 0 ? files(5, { "assets/f1.js": "a" }) : files(5, { "assets/f1.js": "b", "assets/f2.js": "b" }),
  )
})

test("two updates at once that write the same new text never delete the winner's file", async () => {
  const first = await publishApp(who, { files: files(5) })
  const same = files(5, { "assets/f1.js": "same" })
  const results = await Promise.allSettled([
    publishApp(who, { id: first.id, files: same }),
    publishApp(who, { id: first.id, files: same }),
  ])
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1)
  await assertServes(first.id, same)
})

test("a publish that fails after staging deletes only what it wrote, and the app keeps serving", async () => {
  const first = await publishApp(who, { files: files(5) })
  const live = rows(first.id)
  const put = state.blob.put
  state.blob.put = async (key, ...rest) =>
    key.endsWith("/assets/f9.js") ? [new Error("injected put failure")] : put(key, ...rest)
  try {
    await assert.rejects(
      publishApp(who, {
        id: first.id,
        files: files(5, { "assets/f1.js": "one", "assets/f2.js": "two", "assets/f9.js": "nine" }),
      }),
    )
  } finally {
    state.blob.put = put
  }
  assert.deepEqual(rows(first.id), live)
  await assertServes(first.id, files(5))
  await publishApp(who, { id: first.id, files: files(5, { "assets/f1.js": "one" }) })
  await assertServes(first.id, files(5, { "assets/f1.js": "one" }))
})

test("a publish that loses after staging deletes only its own files, never the keys it reused", async () => {
  const first = await publishApp(who, { files: files(5) })
  const winner = files(5, { "assets/f3.js": "winner" })
  const put = state.blob.put
  let raced = false
  state.blob.put = async (...args) => {
    if (!raced) {
      raced = true
      await publishApp(who, { id: first.id, files: winner })
    }
    return put(...args)
  }
  try {
    await assert.rejects(publishApp(who, { id: first.id, files: files(5, { "assets/f4.js": "loser" }) }), {
      status: 409,
    })
  } finally {
    state.blob.put = put
  }
  await assertServes(first.id, winner)
})

test("an update, then the app's deletion, leaves no file in storage", async () => {
  const first = await publishApp(who, { files: files(5) })
  await publishApp(who, { id: first.id, files: files(5, { "assets/f1.js": "one" }) })
  await publishApp(who, { id: first.id, files: files(5, { "assets/f1.js": "one", "assets/f2.js": "two" }) })
  await deleteDrop(await findDrop(first.id))
  await drainBlobCleanup()
  assert.deepEqual([...objects.keys()], [])
  assert.deepEqual(rows(first.id), [])
})

test("an update, then the Trash and a restore, serves every file", async () => {
  const first = await publishApp(who, { files: files(5) })
  const next = files(5, { "assets/f1.js": "one" })
  await publishApp(who, { id: first.id, files: next })
  const row = await findDrop(first.id)
  await trashDrop(row)
  await restoreDrop(row)
  await assertServes(first.id, next)
  await publishApp(who, { id: first.id, files: next })
  await assertServes(first.id, next)
})

test("deleting another app never removes a file this app reused", async () => {
  const mine = await publishApp(who, { files: files(5) })
  const other = await publishApp(who, { files: files(5) })
  await publishApp(who, { id: mine.id, files: files(5, { "assets/f1.js": "one" }) })
  await deleteDrop(await findDrop(other.id))
  await drainBlobCleanup()
  await assertServes(mine.id, files(5, { "assets/f1.js": "one" }))
})
