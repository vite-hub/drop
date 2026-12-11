import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import {
  sql,
  queries,
  state,
  migrate,
  reset,
  insertDrop,
  event,
  who,
  roundTrips,
  planOf,
  deferred,
  deferring,
  settle,
} from "./harness.mjs"

const { listDrops, searchEverything } = await import("../../server/utils/drops.ts")
const { requireBlobAccess } = await import("../../server/utils/content-access.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { DAY_MS } = await import("../../shared/expiry.ts")

migrate()
beforeEach(reset)

const mate = { ...who, userId: "mate", name: "Mate", email: "mate@example.com", actorName: "Mate" }
const addMate = () =>
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
const insertFiles = (dropId, paths) => {
  const insert = sql.prepare("INSERT INTO drop_files (drop_id, path, blob_key, size) VALUES (?, ?, ?, 1)")
  for (const path of paths) insert.run(dropId, path, `apps/${dropId}/${path}`)
}
const navigation = {
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
  "sec-fetch-site": "none",
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
}
const fileQueries = () => queries.filter(({ query }) => /from "drop_files"/i.test(query))

test("a list reads the files of the apps it shows, through their index, in statements under D1's 100 bindings", async () => {
  for (let i = 0; i < 130; i++) {
    insertDrop(`app${i}`, { kind: "app", blob_key: null, updated_at: 1000 - i })
    insertFiles(`app${i}`, ["index.html", "app.js"])
  }
  // Another 300 apps of the same owner, inside a folder, that the top level doesn't show.
  insertDrop("box", { kind: "folder", blob_key: null, updated_at: 2000 })
  for (let i = 0; i < 300; i++) {
    insertDrop(`inner${i}`, { kind: "app", blob_key: null, parent_id: "box" })
    insertFiles(`inner${i}`, ["index.html"])
  }
  queries.length = 0
  const listed = await listDrops(who)
  assert.equal(listed.filter((drop) => drop.kind === "app").length, 130)
  assert.deepEqual(listed.find((drop) => drop.id === "app7").paths, ["app.js", "index.html"], "sorted once per app")
  const reads = fileQueries()
  assert.ok(reads.length >= 2, "130 apps take more than one statement")
  assert.ok(
    reads.every(({ params }) => params.length <= 100),
    reads.map(({ params }) => params.length),
  )
  const asked = reads.flatMap(({ params }) => params)
  assert.deepEqual(new Set(asked), new Set(listed.filter((drop) => drop.kind === "app").map((drop) => drop.id)))
  assert.ok(!asked.some((id) => id.startsWith("inner")), "never the files of apps the list doesn't show")
  for (const read of reads) {
    const plan = planOf(read)
    assert.match(plan, /SEARCH drop_files USING (COVERING )?INDEX drop_files_path_idx/, plan)
    assert.doesNotMatch(plan, /SCAN drop_files/, plan)
  }
})

test("a list without apps reads no files", async () => {
  insertDrop("doc")
  queries.length = 0
  await listDrops(who)
  assert.equal(fileQueries().length, 0)
})

test("search reads your own drops and the ones shared with you side by side, own first", async () => {
  state.mode = "team"
  addMate()
  insertDrop("mine", { owner_id: "mate", title: "Kiwi mine", share: "private", updated_at: 3 })
  insertDrop("team", { title: "Kiwi team", share: "team", updated_at: 2 })
  insertDrop("other", { title: "Pear", share: "team" })
  let found
  queries.length = 0
  await roundTrips(async () => (found = await searchEverything(mate, "kiwi", event("/"))))
  assert.deepEqual(
    found.map((drop) => drop.id),
    ["mine", "team"],
  )
  // Each search starts with one query on drops: yours by owner_id = ?, the shared one by owner_id <> ?.
  const first = (pattern) => queries.find(({ query }) => /from "drops"/i.test(query) && pattern.test(query))
  const own = first(/"drops"\."owner_id" = \?/)
  const shared = first(/"drops"\."owner_id" <> \?/)
  assert.ok(own && shared, queries.map(({ query }) => query).join("\n"))
  assert.equal(shared.wave, own.wave, "shared search goes out in the same round trip as your own")
})

test("opening a drop answers before its visit and view are written, and the Worker writes them after", async () => {
  addMate()
  insertDrop("doc", { share: "public", last_accessed_at: Date.now() - 2 * DAY_MS })
  state.who = mate
  const writes = Promise.withResolvers()
  state.holdWrites = writes.promise
  const request = event("/api/drops/doc")
  request.context.params = { id: "doc" }
  const detail = await Promise.race([
    detailHandler(request),
    new Promise((resolve) => setTimeout(() => resolve("waited"), 1000)),
  ])
  assert.notEqual(detail, "waited", "the response waited for the held writes")
  assert.equal(detail.id, "doc")
  assert.ok(deferred.length > 0, "the visit and view go to waitUntil")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_viewers").get().n, 0, "not written yet")
  writes.resolve()
  await settle()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_viewers WHERE drop_id = 'doc'").get().n, 1)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_visits WHERE drop_id = 'doc'").get().n, 1)
})

test("a raw file a signed-in reader opens answers after reading the drop, writing its visit after", async () => {
  addMate()
  insertDrop("photo", {
    kind: "image",
    blob_key: "photo.png",
    share: "team",
    last_accessed_at: Date.now() - 2 * DAY_MS,
  })
  state.mode = "team"
  state.who = mate
  const request = deferring(new Request("https://drop.example/f/photo.png", { headers: navigation }))
  request.context.log = { set() {}, error() {} }
  const count = await roundTrips(() => requireBlobAccess(request, "photo.png"))
  assert.equal(count, 1, "one round trip finds the drop; its visit waits for no one")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_viewers").get().n, 0, "not written yet")
  await settle()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_viewers WHERE drop_id = 'photo'").get().n, 1)
  assert.ok(sql.prepare("SELECT last_accessed_at AS at FROM drops WHERE id = 'photo'").get().at > Date.now() - DAY_MS)
})

test("detail reads await the shared visit when H3 has no request lifetime hook", async () => {
  addMate()
  insertDrop("doc-nowu", { share: "public", last_accessed_at: Date.now() - 2 * DAY_MS })
  state.who = mate
  const request = event("/api/drops/doc-nowu")
  request.context.params = { id: "doc-nowu" }
  delete request.req.waitUntil
  assert.equal(typeof request.waitUntil, "function", "H3 still exposes its method")
  const detail = await detailHandler(request)
  assert.equal(detail.id, "doc-nowu")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_visits WHERE drop_id = 'doc-nowu'").get().n, 1)
})

test("an in-process detail read gives its writes to the outer page request", async () => {
  addMate()
  insertDrop("doc-ssr", { share: "public", last_accessed_at: Date.now() - 2 * DAY_MS })
  state.who = mate
  const page = event("/d/doc-ssr")
  const request = event("/api/drops/doc-ssr")
  delete request.req.waitUntil
  request.context.dropPage = page
  request.context.params = { id: "doc-ssr" }
  await detailHandler(request)
  assert.equal(deferred.length, 1, "the outer request owns the visit work")
  await settle()
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_visits WHERE drop_id = 'doc-ssr'").get().n, 1)
})

test("a raw file read awaits its view without a request lifetime hook", async () => {
  addMate()
  insertDrop("photo-nowu", { kind: "image", blob_key: "photo.png", share: "team" })
  state.mode = "team"
  state.who = mate
  const request = deferring(new Request("https://drop.example/f/photo.png", { headers: navigation }))
  delete request.req.waitUntil
  request.context.log = { set() {}, error() {} }
  await requireBlobAccess(request, "photo.png")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_viewers WHERE drop_id = 'photo-nowu'").get().n, 1)
})
