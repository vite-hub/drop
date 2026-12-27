import assert from "node:assert/strict"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, migrate, queries, reset, state } from "./harness.mjs"

const { recordRuntimeErrors, runtimeErrors } = await import("../../server/utils/runtime-errors.ts")
const report = { kind: "error", message: "boom" }

migrate()
beforeEach(() => {
  reset()
  insertDrop("app")
})

test("concurrent browser reports each take one query and return their own stored counts", async () => {
  queries.length = 0
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => recordRuntimeErrors("app", 1, [report, { ...report, page: String(i) }])),
  )
  assert.equal(queries.length, 10)
  assert.deepEqual(
    results.map((errors) => errors.find((error) => !error.page).count).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  )
  const errors = await runtimeErrors("app", 1)
  assert.equal(errors.length, 11)
  assert.equal(errors.find((error) => !error.page).count, 10)
})

test("equal timestamps keep previous order, then report order, up to 20 distinct errors", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(100)
  try {
    const reports = Array.from({ length: 20 }, (_, i) => ({ ...report, source: String(i) }))
    await recordRuntimeErrors("app", 1, reports)
    clock.mockReturnValue(200)
    const mixed = await recordRuntimeErrors("app", 1, [
      report,
      reports[19],
      report,
      { ...report, source: "" },
      reports[2],
    ])
    assert.deepEqual(mixed, [
      { ...reports[2], count: 2, lastAt: 200 },
      { ...reports[19], count: 2, lastAt: 200 },
      { ...report, count: 2, lastAt: 200 },
      { ...report, source: "", count: 1, lastAt: 200 },
      ...reports
        .filter((_, i) => i !== 2)
        .slice(0, 16)
        .map((error) => ({ ...error, count: 1, lastAt: 100 })),
    ])
  } finally {
    clock.mockRestore()
  }
})

test("a failed write and a late older version leave the current errors intact", async () => {
  const stored = await recordRuntimeErrors("app", 2, [report, report])
  state.holdWrites = () => Promise.reject(new Error("interrupted"))
  await assert.rejects(recordRuntimeErrors("app", 2, [report]))
  delete state.holdWrites
  assert.equal(await recordRuntimeErrors("app", 1, [report]), undefined)
  assert.deepEqual(await runtimeErrors("app", 2), stored)
  assert.equal((await recordRuntimeErrors("app", 3, [report]))[0].count, 1)
})

test("an earlier request arriving late adds to the count without moving the latest report back", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(100)
  const blocked = Promise.withResolvers()
  const started = Promise.withResolvers()
  try {
    state.holdWrites = () => {
      started.resolve()
      return blocked.promise
    }
    const earlier = recordRuntimeErrors("app", 1, [report])
    await started.promise
    delete state.holdWrites
    clock.mockReturnValue(200)
    await recordRuntimeErrors("app", 1, [report])
    blocked.resolve()
    assert.deepEqual(await earlier, [{ ...report, count: 2, lastAt: 200 }])
  } finally {
    blocked.resolve()
    clock.mockRestore()
  }
})
