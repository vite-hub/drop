import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { arrangePill, PILL_ACTIONS, reorderPill } from "../../app/utils/pill-layout.ts"

const rows = (...ids) => ids.map((id) => ({ id }))

test("actions follow the saved order, and one it doesn't know takes its menu place", () => {
  const order = ["zen", "share", "details"]
  assert.deepEqual(
    arrangePill(rows("share", "details", "zen"), order).map((row) => row.id),
    ["zen", "share", "details"],
  )
  assert.deepEqual(
    arrangePill(rows("share", "details"), PILL_ACTIONS).map((row) => row.id),
    ["share", "details"],
  )
})

test("reordering the actions a drop has keeps the others in their slots", () => {
  const order = reorderPill(PILL_ACTIONS, ["details", "share", "edit"])
  assert.deepEqual(order.slice(0, 2), ["details", "share"])
  assert.equal(order.length, PILL_ACTIONS.length)
  assert.equal(order.indexOf("download"), PILL_ACTIONS.indexOf("download"))
  assert.equal(order.indexOf("edit"), PILL_ACTIONS.indexOf("edit"))
})
