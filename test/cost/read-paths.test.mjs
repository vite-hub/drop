import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import {
  sql,
  queries,
  state,
  migrate,
  reset,
  insertDrop,
  insertVersion,
  event,
  who,
  roundTrips,
  planOf,
  deferred,
  deferring,
  settle,
} from "./harness.mjs"

const { childReviews, findDrop, findDropAt, listDrops, listFolder, searchEverything } =
  await import("../../server/utils/drops.ts")
const { reviewPreflight, sitesFor } = await import("../../server/utils/review.ts")
const { folderComments } = await import("../../server/utils/folder-comments.ts")
const { addReply, addThread } = await import("../../server/utils/comments.ts")
const { unseenOn } = await import("../../server/utils/seen.ts")
const { labelsOf } = await import("../../server/utils/labels.ts")
const { default: comments } = await import("../../server/comments.ts")
const { requireBlobAccess } = await import("../../server/utils/content-access.ts")
const { default: listHandler } = await import("../../server/api/drops/index.get.ts")
const { default: treeHandler } = await import("../../server/api/drops/tree.get.ts")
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

test("site review preflight and discovery look up exact and wildcard addresses without scanning drops", async () => {
  const origin = "https://preview.example.org"
  insertDrop("exact", { kind: "site", site_url: origin, blob_key: null, updated_at: 2 })
  insertDrop("preview", { kind: "site", site_url: "https://*.example.org", blob_key: null })
  const request = event("/api/review/comments", "OPTIONS")
  request.req.headers.set("origin", origin)
  queries.length = 0
  assert.equal((await reviewPreflight(request)).status, 204)
  const reviews = await sitesFor(origin, who)
  assert.deepEqual(
    reviews.map(({ site }) => site.id),
    ["exact", "preview"],
  )
  const reads = queries.filter(({ params }) => params.includes(origin))
  assert.equal(reads.length, 2)
  for (const read of reads) {
    const plan = planOf(read)
    assert.match(plan, /SEARCH drops USING INDEX drops_site_url_idx/, plan)
    assert.doesNotMatch(plan, /SCAN drops\b/, plan)
  }
})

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

test("dashboard lists keep page links and file counts without sending app assets", async () => {
  insertDrop("app", { kind: "app", blob_key: null })
  insertFiles("app", ["index.html", "z.js", "a/page.html", "other.HTML", "also.htm", "icon.svg"])
  state.who = who
  const [full] = await listHandler(event("/api/drops"))
  const [compact] = await listHandler(event("/api/drops?omit=assets"))
  assert.deepEqual(compact, { ...full, paths: ["a/page.html", "index.html"], fileCount: 6 })
  const tree = await treeHandler(event("/api/drops/tree?omit=assets"))
  assert.deepEqual(tree.drops, [compact])
  assert.match(planOf(fileQueries().at(-1)), /SEARCH drop_files USING COVERING INDEX drop_files_path_idx/)
})

test("opening a folder skips app files while its sidebar keeps the pages", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, share: "private" })
  insertDrop("app", { kind: "app", parent_id: "folder", blob_key: null, updated_at: 4 })
  insertDrop("doc", { parent_id: "folder", updated_at: 3 })
  insertFiles("app", ["index.html", "assets/main.js"])
  const read = (suffix) => {
    const request = event(`/api/drops/folder${suffix}`)
    request.context.params = { id: "folder" }
    return detailHandler(request)
  }
  state.who = who
  const full = await read("")
  assert.deepEqual(full.children[0].paths, ["assets/main.js", "index.html"])
  queries.length = 0
  const compact = await read("?omit=content")
  assert.equal(fileQueries().length, 0)
  assert.deepEqual(compact.children, [{ ...full.children[0], paths: [] }, full.children[1]])
  assert.deepEqual((await read("?omit=assets")).children, full.children)
  const [sidebar, other] = await Promise.all([
    listHandler(event("/api/drops?folder=folder&omit=assets")),
    listDrops(mate, event("/api/drops?omit=assets")),
  ])
  assert.deepEqual(sidebar, [{ ...full.children[0], paths: ["index.html"], fileCount: 2 }, full.children[1]])
  assert.deepEqual(other, [])
  for (const viewer of [mate, null]) {
    state.who = viewer
    await assert.rejects(read("?omit=content"), { status: 404 })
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

test("repeated findDrop and findDropAt calls sharing event.context.dropPage execute one DB query", async () => {
  insertDrop("memo-doc", { version: 2 })
  insertVersion("memo-doc", 1)
  const page = event("/d/memo-doc")
  const sub1 = event("/api/links/memo-doc")
  const sub2 = event("/api/drops/memo-doc")
  const sub3 = event("/api/drops/memo-doc/comments")
  sub1.context.dropPage = page
  sub2.context.dropPage = page
  sub3.context.dropPage = page

  queries.length = 0
  const [a, b, c] = await Promise.all([
    findDrop("memo-doc", page),
    findDrop("memo-doc", sub1),
    findDropAt("memo-doc", undefined, sub2),
  ])
  assert.equal(a?.id, "memo-doc")
  assert.equal(b?.id, "memo-doc")
  assert.equal(c?.id, "memo-doc")
  assert.equal(queries.filter(({ query }) => /from "drops"/i.test(query)).length, 1)

  const [v1a, v1b] = await Promise.all([findDropAt("memo-doc", 1, sub2), findDropAt("memo-doc", 1, sub3)])
  assert.equal(v1a?.version, 1)
  assert.equal(v1b?.version, 1)
  assert.equal(queries.filter(({ query }) => /from "drops"/i.test(query)).length, 1)
  assert.equal(queries.filter(({ query }) => /from "drop_versions"/i.test(query)).length, 1)

  // Separate requests and write requests bypass the per-request cache.
  const otherRequest = event("/api/drops/memo-doc")
  const writeRequest = event("/api/drops/memo-doc", "POST")
  queries.length = 0
  await findDrop("memo-doc", otherRequest)
  await findDrop("memo-doc", writeRequest)
  await findDrop("memo-doc", writeRequest)
  assert.equal(queries.filter(({ query }) => /from "drops"/i.test(query)).length, 3)
})

test("GET /api/drops/:id supports ?omit=content, keeps folderReview on ?prefetch=1, and exposes canonical link metadata", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review", share: "public" })
  insertDrop("doc", { parent_id: "folder", title: "Latest Title", slug: "latest-slug", version: 2, share: "public" })
  insertVersion("doc", 1, { title: "Older Title" })
  insertDrop("sibling", { parent_id: "folder", share: "public" })
  sql.exec("INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES ('doc', 'owner', 2, 100)")
  state.who = who

  const fullReq = event("/api/drops/doc")
  fullReq.context.params = { id: "doc" }
  const full = await detailHandler(fullReq)
  assert.equal(full.content, "# Source")
  assert.equal(full.latest, 2)
  assert.equal(full.slug, "latest-slug")
  assert.ok(full.folderReview)
  assert.equal(full.folderReview.items.length, 2)
  assert.equal(full.approval?.version, 2)

  const oldReq = event("/api/drops/doc?v=1&omit=content")
  oldReq.context.params = { id: "doc" }
  const old = await detailHandler(oldReq)
  assert.equal(old.version, 1)
  assert.equal(old.latest, 2)
  assert.equal(old.slug, "latest-slug")
  assert.equal("content" in old, false)
  assert.ok(old.html)

  const prefetchReq = event("/api/drops/doc?prefetch=1")
  prefetchReq.context.params = { id: "doc" }
  const prefetched = await detailHandler(prefetchReq)
  assert.equal(prefetched.folderReview?.items.length, 2)
  assert.equal(prefetched.approval?.version, 2)
  assert.equal(prefetched.content, "# Source")
})

const pageMeta = {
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

test("folder comments batch only readable pinned versions and keep the latest available pin per target", async () => {
  addMate()
  insertDrop("folder", { kind: "folder", blob_key: null })
  const pin = (id, version) =>
    insertDrop(`link-${id}-${version}`, {
      kind: "link",
      blob_key: null,
      parent_id: "folder",
      site_url: `https://drop.example/d/${id}?v=${version}`,
    })
  for (let i = 0; i < 120; i++) {
    const id = `target-${i}`
    insertDrop(id, { version: 4, share: i === 3 ? "private" : "public" })
    if (i !== 2) insertVersion(id, 1)
    pin(id, 1)
    if (i < 4) {
      const thread = await addThread(await findDrop(id), {
        fields: pageMeta,
        body: id,
        author: { id: "owner", name: "Owner" },
      })
      sql.prepare("UPDATE vitehub_comment_threads SET created_at = ?, revision = 1 WHERE id = ?").run(i, thread.id)
    }
  }
  insertVersion("target-0", 2)
  pin("target-0", 2)
  pin("target-0", 3)
  const folder = await findDrop("folder")
  queries.length = 0
  const { comments } = await folderComments(folder, mate, event("/api/drops/folder/folder-comments"))
  assert.deepEqual(
    comments.map(({ drop }) => [drop.title, drop.version]),
    [
      ["target-1 v1", 1],
      ["target-0 v2", 2],
    ],
  )
  const lookups = queries.filter(({ query }) => query.includes('from "drop_versions"'))
  assert.equal(lookups.length, 1)
  assert.ok(lookups[0].params.length <= 100)
  assert.equal(sql.prepare(lookups[0].query).all(...lookups[0].params).length, 119)
})

test("childReviews and folderComments batch DB queries instead of N+1", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, share: "public" })
  for (let i = 0; i < 5; i++) {
    insertDrop(`target-${i}`, { title: `Target ${i}`, share: "public" })
    insertDrop(`link-${i}`, {
      kind: "link",
      blob_key: null,
      parent_id: "folder",
      site_url: `https://drop.example/d/target-${i}`,
      updated_at: 100 + i,
    })
    insertDrop(`child-${i}`, { parent_id: "folder", title: `Child ${i}`, updated_at: 200 + i })
    const thread = await addThread(await findDrop(`child-${i}`), {
      fields: pageMeta,
      body: `Open note ${i}`,
      author: { id: "owner", name: "Owner" },
    })
    for (let r = 0; r < 4; r++) await addReply(thread, who, `Reply ${r} on ${i}`)
  }
  const folder = await findDrop("folder")
  const children = await listFolder(folder, event("/api/drops?folder=folder"), { who })

  queries.length = 0
  const reviews = await childReviews(folder, children, who, "https://drop.example", event("/mcp", "POST"))
  assert.equal(reviews.size, 5)
  const linkedTargetQueries = queries.filter(({ query }) => /json_each/i.test(query) && /from "drops"/i.test(query))
  assert.equal(linkedTargetQueries.length, 1, "linked targets load in one batched findDrops query")

  queries.length = 0
  const { comments: folderList } = await folderComments(folder, who, event("/api/drops/folder/folder-comments"))
  assert.equal(folderList.length, 5)
  assert.deepEqual(folderList.map((entry) => entry.body).sort(), [
    "Open note 0",
    "Open note 1",
    "Open note 2",
    "Open note 3",
    "Open note 4",
  ])
  assert.equal(
    queries.filter(({ query }) => /from "vitehub_comment_threads"/i.test(query)).length,
    1,
    "folderComments fetches open threads in one batched query",
  )
  const messageQueries = queries.filter(({ query }) => /from "vitehub_comment_messages"/i.test(query))
  assert.equal(messageQueries.length, 1, "folderComments fetches first messages in one batched query")
  assert.equal(
    sql.prepare(messageQueries[0].query).all(...messageQueries[0].params).length,
    5,
    "folderComments reads only the first message per matched thread instead of every reply",
  )
})

test("unseenOn aggregates per drop in SQL and parallelizes chunked lookups", async () => {
  addMate()
  const ids = []
  const insertThread = sql.prepare(
    "INSERT INTO vitehub_comment_threads (id, scope, n, subject_kind, subject_id, anchor, metadata, revision, status, author_id, author_name, created_at, updated_at) VALUES (?, ?, 1, 'drop', ?, '{\"kind\":\"page\"}', '{}', 1, 'open', 'mate', 'Mate', 10, 10)",
  )
  const insertMessage = sql.prepare(
    "INSERT INTO vitehub_comment_messages (id, thread_id, body, author_id, author_name, mentions, attachments, created_at) VALUES (?, ?, 'Hi', 'mate', 'Mate', '[]', '[]', ?)",
  )
  for (let i = 0; i < 110; i++) {
    const id = `unseen-${i}`
    ids.push(id)
    insertDrop(id, { share: "public" })
    insertThread.run(`ut-${i}`, `drop:${id}`, id)
    for (let m = 0; m < 6; m++) insertMessage.run(`um-${i}-${m}`, `ut-${i}`, 100 + m)
  }

  queries.length = 0
  let summary
  const waves = await roundTrips(async () => {
    summary = await unseenOn(ids, who)
  })
  assert.equal(summary.size, 110)
  assert.deepEqual(summary.get("unseen-0"), { count: 6, at: 105, by: "Mate" })
  assert.equal(waves, 1, "chunked unseenOn batches run in one parallel round trip")
  const rowsReturned = queries.reduce((sum, query) => sum + sql.prepare(query.query).all(...query.params).length, 0)
  assert.equal(rowsReturned, 110, "unseenOn summary returns one row per drop instead of one row per unread message")
})

test("shared drops read only their owners' label pairs through the composite index", async () => {
  state.who = who
  const user = sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)")
  const label = sql.prepare("INSERT INTO drop_labels (owner_id, key, name, color) VALUES (?, ?, ?, '#112233')")
  const visit = sql.prepare("INSERT INTO drop_visits (user_id, drop_id, at) VALUES ('owner', ?, 1)")
  for (let i = 0; i < 120; i++) {
    const owner = `author${i}`
    user.run(owner, owner, `${owner}@example.com`)
    label.run(owner, "PERS", owner)
    label.run(owner, "WORK", "Other")
    insertDrop(owner, { owner_id: owner, label_key: i ? "PERS" : "WORK", label_number: 1, updated_at: i + 1 })
    visit.run(owner)
  }
  insertDrop("repeat", { owner_id: "author1", label_key: "PERS", label_number: 2, updated_at: 121 })
  insertDrop("missing", { owner_id: "author1", label_key: "NONE", label_number: 1, updated_at: 122 })
  visit.run("repeat")
  visit.run("missing")
  queries.length = 0
  const [missing, repeat, ...shared] = await listHandler(event("/api/drops?shared=1"))
  assert.equal(missing.id, "missing")
  assert.ok(!missing.label)
  assert.equal(repeat.label.id, "PERS-2")
  assert.equal(repeat.label.definitionId, shared.at(-2).label.definitionId)
  assert.equal(shared.length, 120)
  assert.equal(shared[0].id, "author119")
  assert.equal(shared.at(-1).label.name, "Other")
  for (const drop of shared.slice(0, -1)) assert.equal(drop.label.name, drop.id)
  assert.equal(new Set(shared.map((drop) => drop.label.definitionId)).size, 120)
  const reads = queries.filter(({ query }) => query.includes('"drop_labels"'))
  assert.ok(reads.length <= 3, `${reads.length} label queries`)
  let returned = 0
  for (const read of reads) {
    assert.ok(read.params.length <= 100)
    assert.match(planOf(read), /SEARCH drop_labels .*\(owner_id=\? AND key=\?\)/)
    returned += sql.prepare(read.query).all(...read.params).length
  }
  assert.equal(returned, 120)
})

test("labelsOf batches owners and readAttachment reuses ancestors without a second drop query", async () => {
  addMate()
  sql
    .prepare(
      "INSERT INTO drop_labels (owner_id, key, project_ref, name, color, next) VALUES ('owner', 'ONEA', 'p1', 'One', '#111111', 2), ('mate', 'TWOB', 'p2', 'Two', '#222222', 2)",
    )
    .run()
  insertDrop("d1", { owner_id: "owner", label_key: "ONEA", label_number: 1 })
  insertDrop("d2", { owner_id: "mate", label_key: "TWOB", label_number: 1 })
  const rows = [await findDrop("d1"), await findDrop("d2")]
  queries.length = 0
  const waves = await roundTrips(async () => {
    const labels = await labelsOf(rows)
    assert.equal(labels.get("d1")?.id, "ONEA-1")
    assert.equal(labels.get("d2")?.id, "TWOB-1")
  })
  assert.equal(waves, 1, "multiple owners' labels load in one parallel wave")

  insertDrop("parent-doc", { share: "public" })
  insertDrop("att-img", {
    parent_id: "parent-doc",
    kind: "image",
    blob_key: "att-img.png",
    content_type: "image/png",
    share: "public",
  })
  queries.length = 0
  const blobFile = await comments.options.readAttachment("att-img", { user: null, thread: {} })
  assert.equal(blobFile?.type, "image/png")
  assert.equal(
    queries.filter(({ query }) => /from "drops"/i.test(query)).length,
    1,
    "readAttachment reuses row.ancestors[0] without querying parentId a second time",
  )
})

test("the folder picker reads personal folders by owner and keeps tied folders in insertion order", async () => {
  addMate()
  state.who = who
  const folder = { kind: "folder", blob_key: null }
  insertDrop("parent", folder)
  insertDrop("second", folder)
  insertDrop("child", { ...folder, parent_id: "parent", updated_at: 2 })
  insertDrop("private", { ...folder, owner_id: "mate" })
  insertDrop("team", { ...folder, owner_id: "mate", team_folder: 1, team_id: "acme", updated_at: 3 })
  insertDrop("other", { ...folder, team_folder: 1, team_id: "other", updated_at: 4 })
  const folders = () => listHandler(event("/api/drops?folders=1"))
  queries.length = 0
  const personal = await folders()
  assert.deepEqual(
    personal.map((row) => row.id),
    ["child", "parent", "second"],
  )
  assert.deepEqual(
    personal[0].path.map((crumb) => crumb.id),
    ["parent"],
  )
  const plan = planOf(queries[0])
  assert.match(plan, /SEARCH drops USING INDEX drops_owner_idx/, plan)

  state.who = { ...who, teams: { acme: "member" } }
  assert.deepEqual(
    (await folders()).map((row) => row.id),
    ["team", "child", "parent", "second"],
  )
  state.who = who
  state.mode = "team"
  assert.deepEqual(
    (await folders()).map((row) => row.id),
    ["other", "team", "child", "parent", "second"],
  )
})
