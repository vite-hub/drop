import assert from "node:assert/strict"
import { resolveCacheKeys } from "ocache"
import { beforeEach, test } from "vite-plus/test"
import {
  sql,
  queries,
  state,
  calls,
  migrate,
  reset,
  insertDrop,
  insertVersion,
  who,
  event,
  served,
  planOf,
} from "./harness.mjs"
const { createDocDrop, dropDetail, findDrop, findDropByBlob, listDrops, versionsOf, deleteDrop, publishApp } =
  await import("../../server/utils/drops.ts")
const { requireBlobAccess } = await import("../../server/utils/content-access.ts")
const { default: accessMiddleware } = await import("../../server/middleware/0.drop-access.ts")
const { default: markdownMiddleware } = await import("../../server/middleware/1.markdown-documents.ts")
const { authorize: blobAuthorize } = await import("../../server/blob.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { createCodeImage } = await import("../../server/utils/code-image-store.ts")

migrate()
beforeEach(reset)
const missing = (action) => assert.rejects(action, (error) => error.status === 404)
const serveFile = (pathname, method, path) =>
  blobAuthorize({ event: served(pathname, method, path), session: null, user: null })

test("a drop's versions take one indexed query, at most 100 of them", async () => {
  insertDrop("doc", { version: 150 })
  for (let i = 1; i < 150; i++) insertVersion("doc", i)
  for (let i = 0; i < 500; i++) {
    insertDrop(`unrelated${i}`, { version: 2 })
    insertVersion(`unrelated${i}`, 1)
  }
  const row = await findDrop("doc")
  queries.length = 0
  const versions = await versionsOf(row)
  assert.equal(queries.length, 1)
  assert.equal(versions.length, 100)
  assert.equal(versions[0].version, 150)
  assert.equal(versions.at(-1).version, 51)
  const plan = planOf(queries[0])
  assert.match(plan, /SEARCH drop_versions USING INDEX/)
  assert.doesNotMatch(plan, /SCAN drop_versions/)
})

test("listing reads the owner's newest drops through their index", async () => {
  for (let i = 0; i < 600; i++) insertDrop(`v${i}`, { updated_at: 2000 - i })
  for (let i = 0; i < 500; i++) insertDrop(`other${i}`, { owner_id: "other" })
  const rows = await listDrops(who)
  assert.equal(rows.length, 500)
  assert.equal(rows[0].id, "v0")
  const plan = planOf(queries[0])
  assert.match(plan, /drops_roots_idx/)
  assert.doesNotMatch(plan, /SCAN drops\b/)
})

test("counting what folders hold reads their children, not every live drop", async () => {
  for (let i = 0; i < 8; i++) insertDrop(`folder${i}`, { kind: "folder", blob_key: null, updated_at: 2000 - i })
  insertDrop("inside", { parent_id: "folder0" })
  for (let i = 0; i < 500; i++) insertDrop(`other${i}`, { owner_id: "other" })
  const rows = await listDrops(who)
  assert.equal(rows.find((row) => row.id === "folder0").items, 1)
  const plan = planOf(queries.find(({ query }) => query.includes("count(*)")))
  assert.match(plan, /drops_parent_idx/)
  assert.doesNotMatch(plan, /drops_trash_idx/)
})

test("publishing from an older version's file still extends the latest version", async () => {
  insertDrop("doc", { version: 3 })
  insertVersion("doc", 1)
  insertVersion("doc", 2)
  insertDrop("unrelated", { version: 99 })
  const next = await createDocDrop(who, {
    filename: "plan.md",
    bytes: new TextEncoder().encode("# Fourth"),
    supersedes: "doc-v1.md",
  })
  assert.equal(next.id, "doc")
  assert.equal(next.version, 4)
  assert.deepEqual(
    (await versionsOf(await findDrop("doc"))).map((row) => row.version),
    [4, 3, 2, 1],
  )
})

test("a version keeps who published it once the next one archives it, and old versions read as the owner's", async () => {
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('admin', 'Ada', 'ada@example.com')").run()
  insertDrop("doc", { version: 2, actor_kind: "agent", actor_name: "Claude Code", publisher_id: "admin" })
  insertVersion("doc", 1)
  await createDocDrop(who, { filename: "plan.md", bytes: new TextEncoder().encode("# Third"), supersedes: "doc.md" })
  assert.equal(
    sql.prepare("SELECT publisher_id FROM drop_versions WHERE drop_id = 'doc' AND version = 2").get().publisher_id,
    "admin",
  )
  assert.deepEqual(
    (await versionsOf(await findDrop("doc"))).map(({ version, actorName, publisher }) => ({
      version,
      actorName,
      publisher,
    })),
    [
      { version: 3, actorName: "Owner", publisher: undefined },
      { version: 2, actorName: "Claude Code", publisher: "Ada" },
      { version: 1, actorName: "Owner", publisher: undefined },
    ],
  )
})

test("a renamed browser publisher keeps their original actor label without a second attribution", async () => {
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('teammate', 'Ada Chen', 'ada@example.com')").run()
  insertDrop("doc", { version: 2, actor_name: "Ada", publisher_id: "teammate" })
  insertVersion("doc", 1, { actor_kind: "agent", actor_name: "Claude Code", publisher_id: "teammate" })
  assert.deepEqual(
    (await versionsOf(await findDrop("doc"))).map(({ actorName, publisher }) => ({ actorName, publisher })),
    [
      { actorName: "Ada", publisher: undefined },
      { actorName: "Claude Code", publisher: "Ada Chen" },
    ],
  )
})

test("a warm markdown file and detail render never fetch R2 source", async () => {
  const key = "00000000-0000-4000-8000-000000000001.md"
  insertDrop("doc", { blob_key: key })
  state.objects.set(key, { body: new Blob(["# Source\n\nRead the **first** paragraph."]), uploadedAt: new Date() })
  const row = await findDrop("doc")
  const first = await dropDetail(row, null, "https://drop.example")
  assert.equal(first.excerpt, "Read the first paragraph.")
  const [cacheKey] = await resolveCacheKeys({
    options: { base: "", group: "nitro/functions", name: "markdown", getKey: () => key },
  })
  const cached = state.entries.get(cacheKey).value
  assert.equal(cached.excerpt, first.excerpt)
  cached.excerpt = "Already extracted."
  assert.equal(calls.get, 1)
  state.objects.delete(key) // A warm render remains usable through a source-store outage.
  const second = await dropDetail(row, null, "https://drop.example")
  assert.equal(second.content, first.content)
  assert.equal(second.html, first.html)
  assert.equal(second.excerpt, "Already extracted.")
  cached.excerpt = null
  assert.equal((await dropDetail(row, null, "https://drop.example")).excerpt, undefined)
  delete cached.excerpt
  assert.equal((await dropDetail(row, null, "https://drop.example")).excerpt, first.excerpt)
  const request = event(`/f/${key}`)
  const document = await markdownMiddleware(request)
  assert.match(document, /Source/)
  const head = event(`/f/${key}`, "HEAD")
  assert.equal(await markdownMiddleware(head), "")
  const policy = request.res.headers.get("Content-Security-Policy")
  assert.match(policy, /script-src 'self' 'sha256-/)
  assert.equal(head.res.headers.get("Content-Security-Policy"), policy)
  assert.equal(calls.get, 1)
  assert.equal(calls.head, 0)
  assert.equal(request.res.headers.get("Cache-Control"), "private, no-store")
})

test("a banned owner's shared doc, downloads, page, app, and code image all return 404", async () => {
  const key = "00000000-0000-4000-8000-000000000001.md"
  insertDrop("doc", { blob_key: key })
  insertDrop("app", { kind: "app", blob_key: null })
  const imageKey = `code-images/${Date.now() + 300000}/image.svg`
  sql.prepare("INSERT INTO code_images VALUES (?, ?, ?, ?)").run(imageKey, "owner", 1, Date.now() + 300000)
  sql.exec("UPDATE user SET banned = 1 WHERE id = 'owner'")
  for (const method of ["GET", "HEAD", "POST"]) {
    for (const [pathname, path] of [[key], [key, `/f/${key}?raw`], [imageKey], ["apps/app/file.html"]])
      await missing(() => serveFile(pathname, method, path))
    for (const path of ["/d/doc", "/d/app"]) await missing(() => accessMiddleware(event(path, method)))
  }
  // The address a share page settles on, with the doc's slug, passes the same gate.
  await missing(() => accessMiddleware(event("/d/doc/the-doc")))
  // A malformed escape is a 404 too, not an unhandled URIError.
  for (const path of ["/f/%E0%A4", "/d/%E0%A4", "/d/%E0%A4/slug"]) await missing(() => accessMiddleware(event(path)))
  const request = event(`/f/${key}`)
  await missing(() => markdownMiddleware(request))
  for (const id of ["doc", "app"]) {
    const request = event(`/api/drops/${id}`)
    request.context.params = { id }
    await missing(() => detailHandler(request))
    const row = await findDrop(id)
    await missing(() => dropDetail(row, { ...who, role: "admin" }, "https://drop.example"))
  }
  assert.equal(calls.get, 0)
  assert.equal(calls.head, 0)
})

test("normal shared files and code images use one owner join, and unban restores access", async () => {
  insertDrop("doc")
  const imageKey = `code-images/${Date.now() + 300000}/image.svg`
  sql.prepare("INSERT INTO code_images VALUES (?, ?, ?, ?)").run(imageKey, "owner", 1, Date.now() + 300000)
  for (const key of ["doc.md", imageKey]) {
    queries.length = 0
    await requireBlobAccess(event(`/f/${key}`), key)
    assert.equal(queries.length, 1)
    assert.match(queries[0].query, /join "user"/)
  }
  sql.exec("UPDATE user SET banned = 1")
  await missing(() => requireBlobAccess(event(`/f/${imageKey}`), imageKey))
  sql.exec("UPDATE user SET banned = 0")
  await requireBlobAccess(event(`/f/${imageKey}`), imageKey)
})

test("review policy reuses the owner join for IDs, blobs, pages and raw downloads", async () => {
  state.shareApproval = true
  insertDrop("doc", { share_review: "pending" })
  for (const lookup of [() => findDrop("doc", event("/d/doc")), () => findDropByBlob("doc.md", event("/f/doc.md"))]) {
    queries.length = 0
    assert.equal((await lookup()).shareReview, "pending")
    assert.equal(queries.length, 1)
  }
  await missing(() => requireBlobAccess(event("/f/doc.md?raw"), "doc.md"))
  for (const path of ["/d/doc", "/d/doc/the-doc"])
    await assert.rejects(accessMiddleware(event(path)), (error) => error.status === 403)
  for (const identity of [who, { ...who, userId: "admin", role: "admin" }]) {
    state.who = identity
    await requireBlobAccess(event("/f/doc.md"), "doc.md")
    await accessMiddleware(event("/d/doc"))
  }
  state.who = null
  for (const approval of [
    "UPDATE user SET share_approved_at = 1",
    "UPDATE user SET share_approved_at = NULL, role = 'admin'",
  ]) {
    sql.exec(approval)
    queries.length = 0
    await requireBlobAccess(event("/f/doc.md"), "doc.md")
    assert.equal(queries.length, 1)
    assert.equal((await findDrop("doc", event("/d/doc"))).shareReview, null)
    await accessMiddleware(event("/d/doc"))
  }
  sql.exec("UPDATE user SET banned = 1")
  await missing(() => accessMiddleware(event("/d/doc")))
  await missing(() => requireBlobAccess(event("/f/doc.md"), "doc.md"))
  sql.exec("UPDATE user SET banned = 0, role = NULL")
  state.shareApproval = false
  queries.length = 0
  await requireBlobAccess(event("/f/doc.md"), "doc.md")
  assert.equal(queries.length, 1)
  state.shareApproval = true
  sql.exec("UPDATE drops SET share_review = 'rejected'")
  await missing(() => requireBlobAccess(event("/f/doc.md"), "doc.md"))
})

test("quarantine and missing owners block warm renders, raw content, apps and pages for every caller", async () => {
  const key = "00000000-0000-4000-8000-000000000001.md"
  insertDrop("doc", { blob_key: key })
  insertDrop("app", { kind: "app", blob_key: null })
  await dropDetail(await findDrop("doc"), null, "https://drop.example")
  assert.ok(state.entries.size)
  const reads = calls.get
  for (const blocked of [
    "UPDATE drops SET quarantined_at = 1",
    "UPDATE drops SET quarantined_at = NULL, owner_id = 'deleted-owner'",
  ]) {
    sql.exec(blocked)
    for (const identity of [null, who, { ...who, role: "admin" }]) {
      state.who = identity
      for (const method of ["GET", "HEAD", "POST"]) {
        for (const path of [`/f/${key}`, `/f/${key}?raw`]) await missing(() => serveFile(key, method, path))
        for (const path of ["/d/doc", "/d/app"]) await missing(() => accessMiddleware(event(path, method)))
      }
      await missing(() => markdownMiddleware(event(`/f/${key}`)))
      for (const id of ["doc", "app"])
        await missing(async () => dropDetail(await findDrop(id), identity, "https://drop.example"))
    }
  }
  assert.equal(calls.get, reads)
  assert.equal(calls.head, 0)
})

test("code-image quarantine uses an indexed target lookup independent of other reports", async () => {
  const imageKey = `code-images/${Date.now() + 300000}/image.svg`
  sql.prepare("INSERT INTO code_images VALUES (?, ?, ?, ?)").run(imageKey, "owner", 1, Date.now() + 300000)
  const report = sql.prepare(
    "INSERT OR REPLACE INTO abuse_reports (id, target, reason, details, status, created_at) VALUES (?, ?, 'spam', '', 'quarantined', 1)",
  )
  for (let index = 0; index < 1000; index++) report.run(`drop${index}`, `/d/drop${index}`)
  queries.length = 0
  assert.equal(await serveFile(imageKey), true)
  assert.equal(queries.length, 1)
  assert.match(
    planOf(queries[0]),
    /SEARCH abuse_reports USING INDEX abuse_reports_file_target_idx \(<expr>=\? AND status=\?\)/,
  )
  for (const target of [`/f/${imageKey}`, `/f///${imageKey}`]) {
    report.run(imageKey, target)
    for (const pathname of [imageKey, `/${imageKey}`, encodeURIComponent(`/${imageKey}`)]) {
      queries.length = 0
      await missing(() => serveFile(pathname))
      assert.equal(queries.length, 1)
    }
  }
  assert.equal(calls.head, 0)
})

test("an HTML file's HEAD checks existence without downloading the file", async () => {
  const key = "00000000-0000-4000-8000-000000000001.html"
  insertDrop("html", { kind: "html", blob_key: key })
  const get = event(`/f/${key}`)
  assert.match(await markdownMiddleware(get), /<iframe/)
  const head = event(`/f/${key}`, "HEAD")
  assert.equal(await markdownMiddleware(head), "")
  assert.deepEqual([...head.res.headers], [...get.res.headers])
  assert.equal(calls.get, 1)
  assert.equal(calls.head, 1)
  state.objects.delete(key)
  await missing(() => markdownMiddleware(event(`/f/${key}`, "HEAD")))
})

test("failed blob deletion never turns a private file public, and retries remove its cache", async () => {
  insertDrop("doc", { visibility: "private" })
  const row = await findDrop("doc")
  await dropDetail(row, who, "https://drop.example")
  const [cacheKey] = await resolveCacheKeys({
    options: { base: "", group: "nitro/functions", name: "markdown", getKey: () => "doc.md" },
  })
  state.entries.set(cacheKey, { value: "old html" })
  state.failDelete = true
  await deleteDrop(row)
  assert.equal(await findDrop("doc"), null)
  assert.ok(state.objects.has("doc.md"))
  assert.equal(state.entries.size, 0)
  await missing(() => serveFile("doc.md"))
  assert.equal(calls.head, 0)
  state.failDelete = false
  await publishApp(who, { files: { "index.html": "new app" } })
  assert.ok(!state.objects.has("doc.md"))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM blob_cleanup").get().n, 0)
})

test("cache deletion failure leaves content inaccessible and retryable", async () => {
  insertDrop("doc", { visibility: "private" })
  await dropDetail(await findDrop("doc"), who, "https://drop.example")
  state.failCacheDelete = true
  await deleteDrop(await findDrop("doc"))
  await missing(() => serveFile("doc.md"))
  assert.ok(state.entries.size > 0)
  state.failCacheDelete = false
  await publishApp(who, { files: { "index.html": "new app" } })
  assert.equal(state.entries.size, 0)
  assert.ok(!state.objects.has("doc.md"))
})

test("a blob with no drop behind it is never served, and access needs no storage read", async () => {
  for (const uploadedAt of [new Date(0), new Date(), undefined]) {
    state.objects.set("orphan.md", { uploadedAt })
    await missing(() => requireBlobAccess(event("/f/orphan.md"), "orphan.md"))
  }
  await missing(() => requireBlobAccess(event("/f/missing.md"), "missing.md"))
  assert.equal(calls.head, 0)
})

test("app publishing keeps only the latest file set", async () => {
  const first = await publishApp(who, { files: { "index.html": "first", "old.js": "old", "keep.css": "a{}" } })
  const keys = () => [...state.objects.keys()]
  const firstKeys = keys()
  const keepKey = firstKeys.find((key) => key.endsWith("/keep.css"))
  queries.length = 0
  const next = await publishApp(who, {
    id: first.id,
    files: { "index.html": "second", "new.js": "new" },
    removes: ["old.js"],
  })
  assert.equal(next.id, first.id)
  assert.equal(next.version, 2)
  // Replaced and removed files lose their blobs; the untouched one keeps its blob and isn't written again.
  assert.ok(firstKeys.filter((key) => key !== keepKey).every((key) => !state.objects.has(key)))
  assert.ok(state.objects.has(keepKey))
  assert.ok(!queries.some(({ params }) => params.includes(keepKey)), "the unchanged file row stays in place")
  const detail = await dropDetail(await findDrop(first.id), who, "https://drop.example")
  assert.deepEqual(detail.files, { "index.html": "second", "keep.css": "a{}", "new.js": "new" })
  assert.equal(detail.versions.length, 1)
})

test("an app's file path can't climb out of its folder through an escape the blob store decodes", async () => {
  const before = [...state.objects.keys()]
  for (const path of [
    "%2e%2e/%2e%2e/%2e%2e/victim.md",
    "a/%2E%2E/%2e%2e/b.js",
    "%252e%252e/x.js",
    "..%5c..%5cx.js",
    "a%2fb.js",
    "a%5cb.js",
    "a%252fb.js",
  ])
    await assert.rejects(
      publishApp(who, { files: { "index.html": "app", [path]: "x" } }),
      (error) => error.status === 400 && /Invalid file path/.test(error.message),
    )
  assert.deepEqual([...state.objects.keys()], before)
  // A name that only contains a percent sign still publishes.
  await publishApp(who, { files: { "index.html": "app", "100%.txt": "x" } })
})

test("an app's next version deletes a file only when removes names it", async () => {
  const app = await publishApp(who, { files: { "index.html": "one", "data.json": "{}" } })
  const before = [...state.objects.keys()]
  await assert.rejects(publishApp(who, { id: app.id, files: {}, removes: ["gone.js"] }), /gone\.js, which isn't in v1/)
  await assert.rejects(
    publishApp(who, { id: app.id, files: { "data.json": "[]" }, removes: ["data.json"] }),
    /removes and files both name data\.json/,
  )
  await assert.rejects(publishApp(who, { id: app.id, files: {}, removes: ["index.html"] }), /without an index\.html/)
  await assert.rejects(publishApp(who, { id: app.id, files: {} }), /Send the files that changed/)
  assert.deepEqual([...state.objects.keys()], before)
  const v2 = await publishApp(who, { id: app.id, files: { "index.html": "two" } })
  assert.equal(v2.version, 2)
  assert.deepEqual((await dropDetail(await findDrop(app.id), who, "https://drop.example")).files, {
    "data.json": "{}",
    "index.html": "two",
  })
  await publishApp(who, { id: app.id, files: {}, removes: ["data.json"] })
  assert.deepEqual((await dropDetail(await findDrop(app.id), who, "https://drop.example")).files, {
    "index.html": "two",
  })
})

test("new code images record an owner and become unavailable when they are banned", async () => {
  const result = await createCodeImage(event("/api/code", "POST"), who, {
    code: "const value = 1",
    format: "svg",
    scale: 4,
  })
  const key = new URL(result.url).pathname.slice(3)
  assert.equal(sql.prepare("SELECT owner_id FROM code_images WHERE blob_key = ?").get(key).owner_id, who.userId)
  await requireBlobAccess(event(`/f/${key}`), key)
  sql.exec("UPDATE user SET banned = 1")
  await missing(() => requireBlobAccess(event(`/f/${key}`), key))
})

test("quota publishing keeps share review and uses one owner burst bucket for docs, apps and images", async () => {
  state.quotasEnabled = true
  state.shareApproval = true
  const { getUsage, quotaToolResult } = await import("../../server/utils/quotas.ts")
  const first = await createDocDrop(
    who,
    { filename: "review.md", bytes: new TextEncoder().encode("# Review"), share: "public_comment" },
    event("/mcp", "POST"),
  )
  assert.equal(first.shareReview, "pending")
  assert.equal((await findDrop(first.id)).shareReview, "pending")
  assert.equal((await getUsage(who.userId)).writes.used, 1)
  await publishApp(who, { files: { "index.html": "app" } }, event("/mcp", "POST"))
  await createCodeImage(event("/mcp", "POST"), who, { code: "const x = 1", format: "svg", scale: 4 })
  assert.equal((await getUsage(who.userId)).writes.used, 3)
  assert.equal(state.bursts.filter((call) => call.bucket === "file-upload").length, 3)
  assert.ok(state.bursts.every((call) => call.key === who.userId))
  state.failBurst = true
  const result = await quotaToolResult(() =>
    createDocDrop(who, { filename: "denied.md", bytes: new TextEncoder().encode("denied") }, event("/mcp", "POST")),
  )
  assert.equal(result.isError, true)
  assert.equal(result.structuredContent.quota.unit, "burstPublishes")
  assert.equal(result.structuredContent.retryAfterSeconds, 42, "the limiter's own wait")
  assert.equal((await getUsage(who.userId)).writes.used, 3)
})

test("cleanup releases image quota only after deleting its blob and retains OAuth cleanup", async () => {
  state.quotasEnabled = true
  const { default: cleanup } = await import("../../server/schedules/cleanup.ts")
  const { getUsage } = await import("../../server/utils/quotas.ts")
  const result = await createCodeImage(event("/mcp", "POST"), who, { code: "const x = 1", format: "svg", scale: 4 })
  const key = new URL(result.url).pathname.slice(3)
  assert.ok((await getUsage(who.userId)).bytes.used > 0)
  const scheduledAt = new Date(Date.now() + 60 * 60 * 1000)
  state.failDelete = true
  await assert.rejects(cleanup.run({ scheduledAt }), /injected blob delete/)
  assert.ok((await getUsage(who.userId)).bytes.used > 0)
  assert.ok(sql.prepare("SELECT blob_key FROM code_images WHERE blob_key = ?").get(key))
  state.failDelete = false
  const sweeps = state.mcpCleanups ?? 0
  await cleanup.run({ scheduledAt })
  assert.equal(state.mcpCleanups, sweeps + 1, "the cleanup deletes unused MCP clients")
  assert.equal((await getUsage(who.userId)).bytes.used, 0)
  assert.equal((await getUsage(who.userId)).writes.used, 1)
  assert.ok(!state.objects.has(key))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM code_images").get().n, 0)
})

test("full-history deletion queues every blob beyond the version display bounds", async () => {
  insertDrop("long", { version: 300 })
  for (let i = 1; i < 300; i++) insertVersion("long", i)
  state.failDelete = true
  await deleteDrop(await findDrop("long"))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drops").get().n, 0)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_versions").get().n, 0)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM blob_cleanup").get().n, 300)
})

test("doc embeds read metadata without opening the body unless it is HTML", async () => {
  const embed = (id, version = "") => {
    const request = event(`/api/drops/${id}?embed=1${version}`)
    request.context.params = { id }
    return detailHandler(request)
  }
  insertDrop("doc")
  insertDrop("deck", { kind: "file", filename: "slides.pdf", blob_key: "new.pdf", version: 2 })
  insertVersion("deck", 1, { kind: "file", filename: "slides.pdf", blob_key: "old.pdf" })
  insertDrop("page", { kind: "html", filename: "page.html", visibility: "private" })
  assert.deepEqual(await embed("doc"), { kind: "markdown", title: "doc", filename: "doc.md" })
  assert.deepEqual(await embed("deck"), {
    kind: "file",
    title: "deck",
    filename: "slides.pdf",
    url: "https://drop.example/f/new.pdf?raw",
  })
  assert.equal((await embed("deck", "&v=1")).url, "https://drop.example/f/old.pdf?raw")
  await missing(() => embed("page"))
  state.who = { ...who, userId: "another" }
  await missing(() => embed("page"))
  assert.equal(calls.get, 0)
  state.who = who
  assert.deepEqual(await embed("page"), { kind: "html", title: "page", filename: "page.html", content: "# Source" })
  assert.equal(calls.get, 1)
})

test("comparisons read the requested source and file metadata without rendering either revision", async () => {
  const read = (id, version) => {
    const request = event(`/api/drops/${id}?diff=1&v=${version}`)
    request.context.params = { id }
    return detailHandler(request)
  }
  insertDrop("doc", { version: 2 })
  insertVersion("doc", 1)
  const source = "---\ntitle: Old\n---\n\n# First 🐝\r\n\n"
  await state.blob.put("doc-v1.md", source)
  assert.deepEqual(await read("doc", 1), {
    kind: "markdown",
    version: 1,
    filename: "doc.md",
    size: 8,
    url: "https://drop.example/f/doc-v1.md?raw",
    content: source,
  })
  assert.equal((await read("doc", 2)).content, "# Source")
  await missing(() => read("doc", 3))
  insertDrop("page", { kind: "html", visibility: "private" })
  await missing(() => read("page", 1))
  state.who = { ...who, userId: "another" }
  await missing(() => read("page", 1))
  state.who = who
  assert.equal((await read("page", 1)).content, "# Source")
  state.who = null
  insertDrop("photo", { kind: "image", blob_key: "photo.png" })
  insertDrop("sheet", { kind: "file", filename: "sheet.csv" })
  const reads = calls.get
  assert.equal((await read("photo", 1)).url, "https://drop.example/f/photo.png?raw")
  assert.equal((await read("sheet", 1)).filename, "sheet.csv")
  assert.equal(calls.get, reads)
})
