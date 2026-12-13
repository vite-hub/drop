import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import {
  arrangePill,
  currentPill,
  PILL_ACTIONS,
  PILL_DEFAULT,
  pillShortcut,
  reorderPill,
} from "../../app/utils/pill-layout.ts"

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
  assert.deepEqual(order.slice(0, 3), ["comments", "details", "share"])
  assert.equal(order.length, PILL_ACTIONS.length)
  assert.equal(order.indexOf("download"), PILL_ACTIONS.indexOf("download"))
  assert.equal(order.indexOf("edit"), PILL_ACTIONS.indexOf("edit"))
})

test("existing customizations keep Comments and Done visible until explicitly hidden", () => {
  const saved = { order: ["pin", "share"], bar: ["pin"], named: [] }
  const upgraded = currentPill(saved)
  assert.deepEqual(upgraded.order, ["comments", "pin", "share", "draft", "done"])
  assert.deepEqual(upgraded.bar, ["comments", "pin", "draft", "done"])
  assert.deepEqual(upgraded.named, ["comments", "draft", "done"])
  assert.deepEqual(currentPill({ ...upgraded, bar: [] }).bar, [])
})

test("adding Draft to a saved layout preserves hidden actions and shortcut overrides through reorder", () => {
  const shortcuts = { share: "F", done: "Shift+D" }
  const layout = currentPill({ order: ["comments", "share", "edit", "done"], bar: ["share"], named: [], shortcuts })
  const moved = currentPill({ ...layout, order: reorderPill(layout.order, ["edit", "share"]) })
  assert.deepEqual(moved.bar, ["share", "draft"])
  assert.deepEqual(moved.named, ["draft"])
  assert.deepEqual(moved.shortcuts, shortcuts)
  assert.deepEqual(currentPill({ ...moved, bar: [], named: [] }).bar, [])
})

test("Done is unbound until the user picks a letter or Shift and a letter", () => {
  assert.equal(PILL_DEFAULT.shortcuts?.done, undefined)
  assert.equal(pillShortcut({ key: "f" }), "F")
  assert.equal(pillShortcut({ key: "D", shiftKey: true }), "Shift+D")
  assert.equal(pillShortcut({ key: "Enter" }), undefined)
})
