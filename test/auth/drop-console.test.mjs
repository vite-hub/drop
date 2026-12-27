import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, planOf, queries, reset, sql, state, who } from "../cost/harness.mjs"
import { DAY_MS } from "../../shared/expiry.ts"

const { default: analytics } = await import("../../server/operations/drop/analytics.ts")
const { default: storage } = await import("../../server/operations/drop/storage.ts")
const { publishApp } = await import("../../server/utils/drops.ts")

migrate()
const today = Date.UTC(2026, 11, 13)
const start = today - 7 * DAY_MS
beforeEach(() => {
  reset()
  vi.useFakeTimers({ toFake: ["Date"], now: today + DAY_MS / 2 })
})

test("analytics counts the first publication in complete UTC days, excluding attachments and trashed folders", async () => {
  insertDrop("private", {
    visibility: "private",
    version: 2,
    kind: "html",
    created_at: today,
    publication_intent: "implicit",
    owner_first_opened_at: start + 1,
  })
  insertVersion("private", 1, { created_at: start, actor_kind: "agent" })
  insertDrop("attachment", { parent_id: "private", created_at: start })
  insertDrop("today", { created_at: today })
  insertDrop("earlier", { created_at: start - 1 })
  insertDrop("trash", { kind: "folder", trashed_at: today })
  insertDrop("child", { parent_id: "trash", created_at: start })
  insertDrop("quarantined", { created_at: start, quarantined_at: today })
  state.expiryDays = 7
  insertDrop("expired", { kind: "folder", created_at: start, last_accessed_at: null })
  insertDrop("expired-child", { parent_id: "expired", created_at: start, last_accessed_at: null })

  assert.deepEqual(structuredClone(await analytics.run({ days: 7 }, { app: {} })), {
    until: today,
    rows: [{ day: start, kind: "markdown", source: "implicit", published: 1, eligible: 1, opened: 1 }],
  })
})

test("only tracked publications with a full day count towards first-day openings", async () => {
  insertDrop("folder", { kind: "folder" })
  const common = { parent_id: "folder", created_at: start, publication_intent: "explicit", actor_kind: "agent" }
  insertDrop("late", { ...common, owner_first_opened_at: start + DAY_MS })
  insertDrop("never", { ...common, created_at: start + 6000 })
  insertDrop("untracked", { ...common, publication_intent: null })
  insertDrop("recent", { ...common, created_at: today - 1, owner_first_opened_at: today })
  const { rows } = await analytics.run({ days: 7 }, { app: {} })
  assert.deepEqual(
    rows.map((row) => row.day),
    [start, start, today - DAY_MS],
  )
  assert.deepEqual(
    rows.map(({ source, published, eligible, opened }) => [source, published, eligible, opened]),
    [
      ["explicit", 2, 2, 0],
      ["unknown", 1, 0, 0],
      ["explicit", 1, 0, 0],
    ],
  )
})

test("app analytics keeps the first publisher's source after an edit by another actor", async () => {
  vi.setSystemTime(start + 1)
  const first = await publishApp(
    { ...who, actorKind: "agent", actorName: "Agent" },
    { files: { "index.html": "first" }, publicationIntent: "implicit" },
  )
  sql.prepare("UPDATE drops SET owner_first_opened_at = ? WHERE id = ?").run(start + 2, first.id)
  vi.setSystemTime(today + DAY_MS / 2)
  const before = await analytics.run({ days: 7 }, { app: {} })
  const revised = await publishApp(who, { id: first.id, files: { "index.html": "second" } })
  assert.equal(revised.actorKind, "browser")
  assert.deepEqual((await analytics.run({ days: 7 }, { app: {} })).rows, before.rows)
  assert.deepEqual(structuredClone(before.rows), [
    { day: start, kind: "app", source: "implicit", published: 1, eligible: 1, opened: 1 },
  ])
})

test("revised apps without a recorded first publisher have an unknown source", async () => {
  insertDrop("old-app", { kind: "app", version: 2, blob_key: null, created_at: start, publication_intent: "explicit" })
  await publishApp(who, { id: "old-app", files: { "index.html": "third" } })
  const { rows } = await analytics.run({ days: 7 }, { app: {} })
  assert.deepEqual(structuredClone(rows), [
    { day: start, kind: "app", source: "unknown", published: 1, eligible: 1, opened: 0 },
  ])
})

test("storage counts retained files, previous versions and code images once, including trash", async () => {
  insertDrop("page", { size: 12, version: 2, trashed_at: today, publication_intent: "explicit" })
  insertVersion("page", 1, { size: 5 })
  insertDrop("app", { kind: "app", size: 100, publication_intent: "explicit" })
  insertDrop("link", { kind: "link", blob_key: null, size: 0 })
  insertDrop("opened-link", {
    kind: "link",
    blob_key: null,
    size: 0,
    publication_intent: "explicit",
    owner_first_opened_at: today,
  })
  insertVersion("link", 1, { kind: "link", blob_key: null, size: 0 })
  sql.exec(
    "INSERT INTO drop_files VALUES ('app', 'index.html', 'index', 100); INSERT INTO code_images VALUES ('image', 'owner', 23, 1000)",
  )
  const { rows, unopened } = await storage.run({}, { app: {} })
  assert.equal(unopened, 1)
  assert.deepEqual(structuredClone(rows), [
    { category: "apps", kind: "app", items: 1, bytes: 100 },
    { category: "images", kind: "image", items: 1, bytes: 23 },
    { category: "current", kind: "markdown", items: 1, bytes: 12 },
    { category: "history", kind: "markdown", items: 1, bytes: 5 },
  ])
})

test("console metrics skip hidden subtrees and look up active publications by rowid", async () => {
  state.expiryDays = 30
  insertDrop("root", { kind: "folder" })
  insertDrop("nested", { kind: "folder", parent_id: "root", created_at: 1, last_accessed_at: null })
  insertDrop("hidden", { kind: "folder", parent_id: "nested", quarantined_at: today })
  insertDrop("deleted", { kind: "folder", parent_id: "nested", trashed_at: today })
  const common = { parent_id: "nested", created_at: start, publication_intent: "explicit" }
  insertDrop("page", { ...common, visibility: "private" })
  insertDrop("draft", { ...common, draft_image: 1 })
  insertDrop("note", { ...common, role: "notes" })
  for (const parent_id of ["hidden", "deleted", "page", "missing"]) {
    insertDrop(parent_id + "-child", { ...common, parent_id })
  }

  const { rows } = await analytics.run({ days: 30 }, { app: {} })
  assert.deepEqual(
    rows.map((row) => row.published),
    [1],
  )
  const plan = planOf(queries.at(-1))
  assert.match(plan, /drops_parent_idx/)
  assert.match(plan, /SEARCH d USING INTEGER PRIMARY KEY/)
  assert.equal((await storage.run({}, { app: {} })).unopened, 1)
})
