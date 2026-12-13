import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, reset, sql } from "../cost/harness.mjs"
import { DAY_MS } from "../../shared/expiry.ts"

const { default: analytics } = await import("../../server/operations/drop/analytics.ts")
const { default: storage } = await import("../../server/operations/drop/storage.ts")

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

  assert.deepEqual(structuredClone(await analytics.run({ days: 7 })), {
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
  const { rows } = await analytics.run({ days: 7 })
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

test("storage counts retained files, previous versions and code images once, including trash", async () => {
  insertDrop("page", { size: 12, version: 2, trashed_at: today })
  insertVersion("page", 1, { size: 5 })
  insertDrop("app", { kind: "app", size: 100 })
  sql.exec(
    "INSERT INTO drop_files VALUES ('app', 'index.html', 'index', 100); INSERT INTO code_images VALUES ('image', 'owner', 23, 1000)",
  )
  assert.deepEqual(structuredClone(await storage.run({})), [
    { category: "apps", kind: "app", items: 1, bytes: 100 },
    { category: "images", kind: "image", items: 1, bytes: 23 },
    { category: "current", kind: "markdown", items: 1, bytes: 12 },
    { category: "history", kind: "markdown", items: 1, bytes: 5 },
  ])
})
