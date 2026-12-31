import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import {
  sql,
  queries,
  databaseCalls,
  planOf,
  state,
  migrate,
  reset,
  insertDrop,
  insertVersion,
  who,
  objects,
  deferring,
  settle,
} from "../cost/harness.mjs"
const { createDocDrop, findDrop, findDropAt, findDropByBlob, permissions, listDrops, listTree, publishApp } =
  await import("../../server/utils/drops.ts")
const { trashUsageSQL } = await import("../../server/utils/quota-sql.ts")
const { default: emptyTrashHandler } = await import("../../server/api/trash.delete.ts")
const { isHumanVisit, recordVisit } = await import("../../server/utils/expiry.ts")
const { requireBlobAccess } = await import("../../server/utils/content-access.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { default: patchHandler } = await import("../../server/api/drops/[id].patch.ts")
const { default: deleteHandler } = await import("../../server/api/drops/[id].delete.ts")
const { default: visitHandler } = await import("../../server/api/drops/[id]/visit.post.ts")
const { default: cleanup } = await import("../../server/schedules/cleanup.ts")
const { TREE_ROWS } = await import("../../shared/types.ts")
const { DAY_MS, expiryLabel } = await import("../../shared/expiry.ts")

migrate()
beforeEach(reset)

const now = Date.UTC(2026, 9, 13, 12)
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
const beacon = {
  "user-agent": CHROME,
  "sec-fetch-site": "same-origin",
  "sec-fetch-mode": "cors",
  "sec-fetch-dest": "empty",
}
const navigation = {
  "user-agent": CHROME,
  "sec-fetch-site": "none",
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
}
const lastAccess = (id) => sql.prepare("SELECT last_accessed_at AS at FROM drops WHERE id = ?").get(id)?.at
const exists = (id) => Boolean(sql.prepare("SELECT id FROM drops WHERE id = ?").get(id))

function request(path, { method = "GET", headers = {}, body, id } = {}) {
  const event = deferring(
    new Request(`https://drop.example${path}`, {
      method,
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
  event.context.log = { set() {}, error() {} }
  if (id) event.context.params = { id }
  return event
}
const visitedDaysAgo = (days) => now - days * DAY_MS

test("only browsers that ran the page or opened the file count as anonymous visits", () => {
  assert.equal(isHumanVisit(new Headers(beacon), "beacon"), true)
  assert.equal(isHumanVisit(new Headers(navigation), "document"), true)
  for (const agent of [
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "facebookexternalhit/1.1",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/141.0.0.0 Safari/537.36",
    "curl/8.7.1",
    "",
  ])
    assert.equal(isHumanVisit(new Headers({ ...beacon, "user-agent": agent }), "beacon"), false, agent)
  // A cross-site beacon, or an image embedded elsewhere, is not someone reading the drop.
  assert.equal(isHumanVisit(new Headers({ ...beacon, "sec-fetch-site": "cross-site" }), "beacon"), false)
  assert.equal(
    isHumanVisit(new Headers({ ...navigation, "sec-fetch-dest": "image", "sec-fetch-mode": "no-cors" }), "document"),
    false,
  )
})

test("a visit to any version restarts the drop's window, at most once a day", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { version: 2, last_accessed_at: visitedDaysAgo(10) })
  insertVersion("doc", 1)
  const reader = { ...who, userId: "reader" }
  await recordVisit(request("/api/drops/doc?v=1", { headers: beacon }), await findDropAt("doc", 1), reader, "beacon")
  assert.equal(lastAccess("doc"), now)

  vi.advanceTimersByTime(DAY_MS / 2)
  const before = sql.prepare("SELECT total_changes() AS n").get().n
  await recordVisit(request("/api/drops/doc", { headers: beacon }), await findDrop("doc"), reader, "beacon")
  assert.equal(sql.prepare("SELECT total_changes() AS n").get().n, before, "a second visit the same day writes nothing")
  assert.equal(lastAccess("doc"), now)
})

test("the owner opens a visible drop independently of view counts and lifetime", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { lifetime: "keep", last_accessed_at: visitedDaysAgo(3) })
  state.who = who
  const visit = () => visitHandler(request("/api/drops/doc/visit", { method: "POST", id: "doc", headers: beacon }))
  await detailHandler(request("/api/drops/doc", { id: "doc", headers: beacon }))
  await settle()
  state.who = { ...who, actorKind: "agent" }
  await visit()
  assert.equal((await findDrop("doc")).ownerFirstOpenedAt, null)
  state.who = who
  await visit()
  vi.advanceTimersByTime(2 * DAY_MS)
  await visit()
  const doc = await findDrop("doc")
  assert.equal(doc.ownerFirstOpenedAt, now)
  assert.equal(doc.ownerLastOpenedAt, now + 2 * DAY_MS)
  assert.equal(lastAccess("doc"), visitedDaysAgo(3))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_views WHERE viewer = 'person'").get().n, 0)
})

test("anonymous unfurlers don't keep a drop alive; a reader's beacon does", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("shared", { last_accessed_at: visitedDaysAgo(20) })
  await visitHandler(
    request("/api/drops/shared/visit", {
      method: "POST",
      id: "shared",
      headers: { "user-agent": "Slackbot-LinkExpanding 1.0" },
    }),
  )
  assert.equal(lastAccess("shared"), visitedDaysAgo(20))
  await visitHandler(request("/api/drops/shared/visit", { method: "POST", id: "shared", headers: beacon }))
  assert.equal(lastAccess("shared"), now)
})

test("a signed-in prefetch neither renews nor counts a drop until it is opened", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("shared", { last_accessed_at: visitedDaysAgo(20) })
  sql.exec("INSERT INTO user (id, name, email) VALUES ('reader', 'Reader', 'reader@example.com')")
  state.who = { ...who, userId: "reader" }
  const rows = () => [
    sql.prepare("SELECT count(*) AS n FROM drop_viewers WHERE drop_id = 'shared'").get().n,
    sql.prepare("SELECT count(*) AS n FROM drop_visits WHERE drop_id = 'shared'").get().n,
  ]
  const detail = await detailHandler(request("/api/drops/shared?prefetch=1", { id: "shared" }))
  assert.equal(detail.id, "shared")
  assert.equal(lastAccess("shared"), visitedDaysAgo(20))
  assert.deepEqual(rows(), [0, 0])
  await visitHandler(request("/api/drops/shared/visit?prefetched=1", { method: "POST", id: "shared", headers: beacon }))
  assert.equal(lastAccess("shared"), now)
  assert.deepEqual(rows(), [1, 1])
  assert.equal((await findDrop("shared")).ownerFirstOpenedAt, null)
})

test("a raw file counts when opened directly, not when embedded", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("file", { blob_key: "file.png", kind: "image", last_accessed_at: visitedDaysAgo(20) })
  await requireBlobAccess(
    request("/f/file.png", {
      headers: {
        "user-agent": CHROME,
        "sec-fetch-dest": "image",
        "sec-fetch-mode": "no-cors",
        "sec-fetch-site": "cross-site",
      },
    }),
    "file.png",
  )
  assert.equal(lastAccess("file"), visitedDaysAgo(20))
  await requireBlobAccess(request("/f/file.png", { headers: navigation }), "file.png")
  await settle()
  assert.equal(lastAccess("file"), now)
})

test("an expired drop is in the Trash: gone for its link, read-only for its owner, and a visit doesn't revive it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("old", { last_accessed_at: visitedDaysAgo(31) })
  insertDrop("private", { visibility: "private", last_accessed_at: visitedDaysAgo(31) })
  await assert.rejects(detailHandler(request("/api/drops/old", { id: "old" })), (error) => error.status === 410)
  await assert.rejects(
    detailHandler(request("/api/drops/private", { id: "private" })),
    (error) => error.status === 404,
    "private drops never reveal they existed",
  )
  await assert.rejects(
    requireBlobAccess(request("/f/old.md", { headers: navigation }), "old.md"),
    (error) => error.status === 404,
  )

  state.who = who
  const detail = await detailHandler(request("/api/drops/old", { id: "old" }))
  assert.equal(detail.isOwner, true)
  assert.equal(detail.canComment, false)
  assert.equal(detail.trashReason, "expired")
  assert.equal(permissions(await findDropByBlob("old.md"), who).edit, false)
  assert.equal(lastAccess("old"), visitedDaysAgo(31))
  assert.match(expiryLabel(detail, now), /^In the Trash\. Deleted for good in 14 days$/)
  const can = permissions(await findDropByBlob("old.md"), { ...who, userId: "someone", role: "member" })
  assert.equal(can.view, false)
  assert.deepEqual(
    (await listDrops(who)).map((drop) => drop.id),
    [],
  )
  assert.deepEqual((await listDrops(who, undefined, { trash: true })).map((drop) => drop.id).sort(), ["old", "private"])
})

test("restoring brings a drop back from the Trash; new versions and app publishes renew it and keep its lifetime", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  state.who = who
  insertDrop("old", { last_accessed_at: visitedDaysAgo(31) })
  await assert.rejects(
    patchHandler(request("/api/drops/old", { method: "PATCH", id: "old", body: { renew: true } })),
    (error) => error.status === 409,
    "renewing a trashed drop asks to restore it",
  )
  const restored = await patchHandler(
    request("/api/drops/old", { method: "PATCH", id: "old", body: { trashed: false } }),
  )
  assert.equal(restored.expiresAt, now + 30 * DAY_MS)
  assert.equal(restored.trashedAt, null)
  assert.equal((await findDrop("old")).expired, false)

  insertDrop("doc", { last_accessed_at: visitedDaysAgo(25), lifetime: "keep" })
  const next = await createDocDrop(who, {
    filename: "doc.md",
    bytes: new TextEncoder().encode("# Two"),
    supersedes: "doc",
    note: "Second pass",
  })
  assert.equal(lastAccess("doc"), now)
  assert.equal(next.lifetime, "keep", "a new version keeps the chain's lifetime")
  assert.equal(next.note, "Second pass")

  const app = await publishApp(who, { files: { "index.html": "<p>1</p>" }, lifetime: "temporary" })
  sql.prepare("UPDATE drops SET last_accessed_at = ? WHERE id = ?").run(visitedDaysAgo(10), app.id)
  const v2 = await publishApp(who, { id: app.id, files: { "index.html": "<p>2</p>" }, note: "v2" })
  assert.equal(lastAccess(app.id), now)
  assert.equal(v2.lifetime, "temporary")
})

test("temporary drops expire after 14 days, review after 30, kept ones never", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("temp", { lifetime: "temporary", last_accessed_at: visitedDaysAgo(15) })
  insertDrop("review", { last_accessed_at: visitedDaysAgo(15) })
  insertDrop("kept", { lifetime: "keep", last_accessed_at: visitedDaysAgo(400) })
  assert.equal((await findDrop("temp")).expired, true)
  assert.equal((await findDrop("review")).expired, false)
  assert.equal((await findDrop("kept")).expired, false)
  state.expiryDays = 7
  assert.equal((await findDrop("review")).expired, true, "a shorter Drop-wide window caps temporary and review alike")
})

test("agents keep a drop when they say why; people just choose; admins can limit keeping to themselves", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { version: 2 })
  insertVersion("doc", 1)
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  await assert.rejects(
    patchHandler(request("/api/drops/doc", { method: "PATCH", id: "doc", body: { lifetime: "keep" } })),
    (error) => error.status === 400,
  )
  await assert.rejects(
    patchHandler(
      request("/api/drops/doc", {
        method: "PATCH",
        id: "doc",
        body: { lifetime: "keep", keepReason: "x".repeat(281) },
      }),
    ),
    (error) => error.status === 400,
  )
  const kept = await patchHandler(
    request("/api/drops/doc", {
      method: "PATCH",
      id: "doc",
      body: { lifetime: "keep", keepReason: "Screenshot for vite-hub/drop#12." },
    }),
  )
  assert.equal(kept.lifetime, "keep")
  assert.equal(kept.keepReason, "Screenshot for vite-hub/drop#12.")
  assert.equal(kept.expiresAt, null)
  assert.equal(
    sql.prepare("SELECT count(*) AS n FROM drops WHERE lifetime = 'keep' AND keep_reason IS NOT NULL").get().n,
    1,
  )

  state.who = who
  const temporary = await patchHandler(
    request("/api/drops/doc", { method: "PATCH", id: "doc", body: { lifetime: "temporary" } }),
  )
  assert.equal(temporary.keepReason, null)
  assert.equal(temporary.expiresAt, now + 14 * DAY_MS, "choosing a lifetime starts its window now")
  assert.equal(
    (await patchHandler(request("/api/drops/doc", { method: "PATCH", id: "doc", body: { lifetime: "keep" } })))
      .keepReason,
    null,
  )

  state.customExpiry = false
  await patchHandler(request("/api/drops/doc", { method: "PATCH", id: "doc", body: { lifetime: "review" } }))
  await assert.rejects(
    patchHandler(request("/api/drops/doc", { method: "PATCH", id: "doc", body: { lifetime: "keep" } })),
    (error) => error.status === 403,
  )
  state.who = { ...who, role: "admin" }
  assert.equal(
    (await patchHandler(request("/api/drops/doc", { method: "PATCH", id: "doc", body: { lifetime: "keep" } })))
      .lifetime,
    "keep",
  )
})

test("deleting moves a drop to the Trash; only people delete for good", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("doc", { version: 2 })
  insertVersion("doc", 1)
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const trashed = await deleteHandler(request("/api/drops/doc", { method: "DELETE", id: "doc" }))
  assert.equal(trashed.trashReason, "deleted")
  assert.equal(sql.prepare("SELECT trashed_at AS at FROM drops WHERE id = 'doc'").get().at, now)
  const agent = state.who
  state.who = null
  for (const key of ["doc.md", "doc-v1.md"])
    await assert.rejects(
      requireBlobAccess(request(`/f/${key}`, { headers: navigation }), key),
      (error) => error.status === 404,
      "its links stop working, older versions' too",
    )
  state.who = agent
  await assert.rejects(
    deleteHandler(request("/api/drops/doc?forever", { method: "DELETE", id: "doc" })),
    (error) => error.status === 403,
  )
  await patchHandler(request("/api/drops/doc", { method: "PATCH", id: "doc", body: { trashed: false } }))
  assert.equal((await findDrop("doc")).expired, false)

  state.who = who
  await deleteHandler(request("/api/drops/doc?forever", { method: "DELETE", id: "doc" }))
  assert.equal(exists("doc"), false)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_versions").get().n, 0)
  assert.equal(objects.has("doc.md"), false)
  assert.equal(objects.has("doc-v1.md"), false)
})

test("hourly cleanup moves expired drops to the Trash and deletes them 15 days later, with their files", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  insertDrop("gone", { version: 2, last_accessed_at: visitedDaysAgo(46) })
  insertVersion("gone", 1)
  insertDrop("shot", { kind: "image", blob_key: "shot.png", filename: "shot.png", parent_id: "gone" })
  insertDrop("trash", { last_accessed_at: visitedDaysAgo(40) })
  insertDrop("deleted", { trashed_at: now - 16 * DAY_MS, trash_reason: "deleted" })
  insertDrop("temp", { lifetime: "temporary", last_accessed_at: visitedDaysAgo(20) })
  insertDrop("kept", { last_accessed_at: visitedDaysAgo(400), lifetime: "keep" })
  insertDrop("fresh", { last_accessed_at: visitedDaysAgo(1) })
  await cleanup.run({ scheduledAt: new Date(now) })
  assert.deepEqual(["gone", "shot", "trash", "deleted", "temp", "kept", "fresh"].filter(exists), [
    "trash",
    "temp",
    "kept",
    "fresh",
  ])
  assert.equal(objects.has("gone.md"), false)
  assert.equal(objects.has("gone-v1.md"), false)
  assert.equal(objects.has("shot.png"), false, "a doc's attachments go with it")
  assert.equal(objects.has("trash.md"), true)
  const moved = (id) => sql.prepare("SELECT trashed_at AS at, trash_reason AS reason FROM drops WHERE id = ?").get(id)
  assert.deepEqual(
    { ...moved("trash") },
    { at: visitedDaysAgo(10), reason: "expired" },
    "in the Trash as of when it expired",
  )
  assert.deepEqual({ ...moved("temp") }, { at: visitedDaysAgo(6), reason: "expired" })
  assert.equal(moved("fresh").at, null)
})

test("files a doc embeds belong to it: shared, trashed, and counted with the doc", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  state.who = who
  insertDrop("shot", {
    kind: "image",
    blob_key: "11111111-2222-4333-8444-555555555555.png",
    filename: "shot.png",
    visibility: "private",
  })
  insertDrop("theirs", {
    kind: "image",
    blob_key: "66666666-2222-4333-8444-555555555555.png",
    filename: "theirs.png",
    visibility: "private",
    owner_id: "someone",
  })
  const doc = await createDocDrop(who, {
    filename: "doc.md",
    share: "public_comment",
    lifetime: "keep",
    bytes: new TextEncoder().encode(
      "![a](https://drop.example/f/11111111-2222-4333-8444-555555555555.png?raw) ![b](/f/66666666-2222-4333-8444-555555555555.png)",
    ),
  })
  assert.equal((await findDrop("shot")).parentId, doc.id)
  assert.equal((await findDrop("theirs")).parentId, null, "someone else's file never joins your doc")
  const shot = await findDrop("shot")
  assert.equal(shot.share, "public_comment")
  assert.equal(shot.lifetime, "keep")
  state.who = null
  await requireBlobAccess(
    request("/f/11111111-2222-4333-8444-555555555555.png", { headers: navigation }),
    "11111111-2222-4333-8444-555555555555.png",
  )
  state.who = who
  assert.deepEqual(
    (await listDrops(who)).map((drop) => drop.id),
    [doc.id],
    "attachments hide behind their doc",
  )
  const detail = await detailHandler(request(`/api/drops/${doc.id}`, { id: doc.id }))
  assert.deepEqual(
    detail.attachments.map((file) => file.id),
    ["shot"],
  )

  const next = await createDocDrop(who, {
    filename: "doc.md",
    supersedes: doc.id,
    bytes: new TextEncoder().encode("![a](/f/11111111-2222-4333-8444-555555555555.png)"),
  })
  assert.equal((await findDrop("shot")).parentId, next.id, "a new version takes the attachment along")
  await patchHandler(request(`/api/drops/${next.id}`, { method: "PATCH", id: next.id, body: { trashed: true } }))
  state.who = null
  await assert.rejects(
    requireBlobAccess(
      request("/f/11111111-2222-4333-8444-555555555555.png", { headers: navigation }),
      "11111111-2222-4333-8444-555555555555.png",
    ),
    (error) => error.status === 404,
  )
})

test("DROP_EXPIRY_DAYS=0 keeps every drop and hides expiry", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  state.expiryDays = 0
  insertDrop("ancient", { last_accessed_at: visitedDaysAgo(400) })
  await cleanup.run({ scheduledAt: new Date(now) })
  assert.ok(exists("ancient"))
  const [summary] = await listDrops(who)
  assert.equal(summary.expiresAt, null)
  assert.equal(permissions(await findDrop("ancient"), null).view, true)
})

const trashUsage = () => sql.prepare(trashUsageSQL).get("owner", Date.now(), 14 * DAY_MS, 30 * DAY_MS)

test("the Trash lists and empties all the quota counts, not just the 500 latest updated drops", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  state.who = who
  for (let i = 0; i < 510; i++) insertDrop(`live-${i}`, { updated_at: now - i, lifetime: "keep" })
  insertDrop("expired", { updated_at: 1, last_accessed_at: visitedDaysAgo(40) })
  insertDrop("trashed", { updated_at: 1, trashed_at: now - 3 * DAY_MS, trash_reason: "deleted" })
  insertDrop("folder", { kind: "folder", blob_key: null, updated_at: now, lifetime: "keep" })
  insertDrop("inside", { parent_id: "folder", updated_at: 1, trashed_at: now - DAY_MS, trash_reason: "deleted" })
  insertDrop("untouched", { updated_at: 1, lifetime: "keep" })
  await deleteHandler(request("/api/drops/untouched", { method: "DELETE", id: "untouched" }))
  assert.equal(
    sql.prepare("SELECT updated_at AS at FROM drops WHERE id = 'untouched'").get().at,
    1,
    "moving a drop to the Trash leaves it as old as its last update",
  )

  const listed = (await listDrops(who, undefined, { trash: true })).map((drop) => drop.id)
  assert.deepEqual(listed, ["untouched", "inside", "trashed", "expired"], "newest in the Trash first")
  assert.equal(trashUsage().bytes, 4 * 8)

  assert.deepEqual(await emptyTrashHandler(request("/api/trash", { method: "DELETE" })), { deleted: 4 })
  assert.deepEqual({ ...trashUsage() }, { oldest: null, bytes: 0 })
  assert.deepEqual(await listDrops(who, undefined, { trash: true }), [])
  assert.deepEqual(["expired", "trashed", "inside", "untouched"].filter(exists), [])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drops").get().n, 511, "the live drops and the folder stay")
})

test("Empty Trash continues in separate requests for hundreds of drops and a wide folder", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  state.who = who
  insertDrop("trashed-folder", { kind: "folder", blob_key: null, trashed_at: now })
  for (let index = 0; index < 510; index++) insertDrop(`image-${index}`, { kind: "image", trashed_at: now })
  for (let index = 0; index < 60; index++) insertDrop(`leaf-${index}`, { kind: "image", parent_id: "trashed-folder" })
  assert.equal((await listDrops(who, undefined, { trash: true })).length, 511)

  let path = "/api/trash"
  let total = 0
  for (let requestNumber = 0; requestNumber < 40; requestNumber++) {
    const start = queries.length
    const callsBefore = databaseCalls
    const batch = await emptyTrashHandler(request(path, { method: "DELETE" }))
    const calls = databaseCalls - callsBefore
    assert.ok(calls <= 40, `${calls} database calls; reserve 10 of 50 for authentication and middleware`)
    assert.ok(batch.deleted > 0 && batch.deleted <= 20)
    assert.ok(queries.length - start < 1000, "even counting each statement in a D1 batch")
    total += batch.deleted
    if (requestNumber === 0) {
      assert.ok(exists("trashed-folder"), "a wide folder is not deleted before its children")
      insertDrop("newly-trashed", { trashed_at: now + 1 })
      vi.setSystemTime(now + 1)
    }
    if (batch.next === undefined) break
    path = `/api/trash?before=${batch.next}`
  }
  assert.equal(total, 571)
  assert.equal(trashUsage().bytes, 8, "the next operation, not this one, owns the newly trashed bytes")
  assert.deepEqual(await emptyTrashHandler(request("/api/trash", { method: "DELETE" })), { deleted: 1 })
  assert.equal(trashUsage().bytes, 0)
})

test("an already trashed attachment of a live doc is visible and can be restored", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  state.who = who
  insertDrop("live-doc", { lifetime: "keep" })
  insertDrop("adopted-image", { kind: "image", parent_id: "live-doc", trashed_at: now })
  assert.deepEqual(
    (await listDrops(who, undefined, { trash: true })).map((row) => row.id),
    ["adopted-image"],
  )
  await patchHandler(
    request("/api/drops/adopted-image", {
      method: "PATCH",
      id: "adopted-image",
      body: { trashed: false },
    }),
  )
  assert.deepEqual(await emptyTrashHandler(request("/api/trash", { method: "DELETE" })), { deleted: 0 })
  assert.ok(exists("adopted-image"))
  assert.ok(exists("live-doc"))
})

test("the sidebar counts every live root and includes an open drop beyond the first 500", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  for (let i = 0; i < 510; i++) insertDrop(`live-${i}`, { updated_at: now - i })
  insertDrop("team", { kind: "folder", team_folder: 1 })
  insertDrop("nested", { parent_id: "team" })
  insertDrop("other", { owner_id: "someone" })
  insertDrop("trashed", { trashed_at: now })
  insertDrop("expired", { last_accessed_at: visitedDaysAgo(40) })

  const tree = await listTree(who, undefined, "live-509")
  assert.equal(tree.total, 510)
  assert.deepEqual(
    tree.drops.map((drop) => drop.id),
    [...Array.from({ length: TREE_ROWS }, (_, i) => `live-${i}`), "live-509"],
  )
  for (const id of ["live-0", "team", "nested", "other", "trashed", "expired"]) {
    queries.length = 0
    const sidebar = await listTree(who, undefined, id)
    assert.deepEqual(sidebar.drops, tree.drops.slice(0, TREE_ROWS))
    const plans = queries.map(planOf).join("\n")
    assert.match(plans, /SEARCH drops .*\(id=\?\)/, plans)
  }
})

test("drops in the Trash don't take the 500 slots of the drop list", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now })
  for (let i = 0; i < 510; i++)
    insertDrop(`gone-${i}`, { updated_at: now - i, trashed_at: now - i, trash_reason: "deleted" })
  insertDrop("lapsed", { updated_at: now, last_accessed_at: visitedDaysAgo(40) })
  insertDrop("kept", { updated_at: 1, lifetime: "keep", last_accessed_at: visitedDaysAgo(400) })
  assert.deepEqual(
    (await listDrops(who)).map((drop) => drop.id),
    ["kept"],
  )
  const tree = await listTree(who)
  assert.deepEqual(
    tree.drops.map((drop) => drop.id),
    ["kept"],
  )
  assert.equal(tree.total, 1)
})

test("cleanup runs only on its cron, so nobody can start it with a later date and purge the trash early", () => {
  assert.equal(cleanup.cron, "0 * * * *")
  // test/stubs.ts makes defineSchedule return its input, so this reads the declared option.
  assert.equal(cleanup.manual, false)
})
