import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import {
  arrangePill,
  currentPill,
  INBOX_PILL_DEFAULT,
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
  assert.deepEqual(order.slice(0, 4), ["copy-prompt", "comments", "details", "share"])
  assert.equal(order.length, PILL_ACTIONS.length)
  assert.equal(order.indexOf("download"), PILL_ACTIONS.indexOf("download"))
  assert.equal(order.indexOf("edit"), PILL_ACTIONS.indexOf("edit"))
})

test("existing customizations keep Comments and Done visible until explicitly hidden", () => {
  const saved = { order: ["pin", "share"], bar: ["pin"], named: [] }
  const upgraded = currentPill(saved)
  assert.deepEqual(upgraded.order, ["copy-prompt", "comments", "pin", "share", "done"])
  assert.deepEqual(upgraded.bar, ["copy-prompt", "comments", "pin", "done"])
  assert.deepEqual(upgraded.named, ["comments", "done"])
  assert.deepEqual(currentPill({ ...upgraded, bar: [] }).bar, [])
})

test("Draft stays in the menu by default, and a saved copy of the old default moves it back there", () => {
  assert.equal(PILL_DEFAULT.bar.includes("draft"), false)
  const saved = {
    order: PILL_ACTIONS.filter((id) => id !== "copy-prompt"),
    bar: ["comments", "share", "draft", "done"],
    named: ["comments", "share", "draft", "done"],
  }
  assert.deepEqual(currentPill(saved).bar, ["copy-prompt", "comments", "share", "agent", "done"])
  assert.deepEqual(currentPill(saved).named, ["comments", "share", "done"])
  for (const custom of [
    { ...saved, named: saved.named.filter((id) => id !== "share") },
    { ...saved, order: saved.order.toReversed() },
    { ...saved, shortcuts: { draft: "D" } },
  ])
    assert.ok(currentPill(custom).bar.includes("draft"))
  const chosen = { ...saved, bar: ["share", "draft"], named: ["draft"] }
  assert.deepEqual(currentPill(chosen).bar, ["copy-prompt", "share", "draft"])
})

test("Chat joins the pill for a saved copy of the old default and for nobody who customized it", () => {
  assert.deepEqual(PILL_DEFAULT.bar, ["copy-prompt", "comments", "share", "agent", "done"])
  const saved = {
    order: PILL_ACTIONS.filter((id) => id !== "copy-prompt"),
    bar: ["comments", "share", "done"],
    named: ["comments", "share", "done"],
  }
  assert.deepEqual(currentPill(saved).bar, ["copy-prompt", "comments", "share", "agent", "done"])
  assert.deepEqual(currentPill({ ...saved, bar: ["comments", "done"] }).bar, ["copy-prompt", "comments", "done"])
})

test("Done is unbound until the user picks a letter or Shift and a letter", () => {
  assert.equal(PILL_DEFAULT.shortcuts?.done, undefined)
  assert.equal(pillShortcut({ key: "f" }), "F")
  assert.equal(pillShortcut({ key: "D", shiftKey: true }), "Shift+D")
  assert.equal(pillShortcut({ key: "Enter" }), undefined)
})

test("Copy prompt starts as an icon before Comments and respects a saved layout", () => {
  assert.deepEqual(PILL_DEFAULT.bar.slice(0, 2), ["copy-prompt", "comments"])
  assert.ok(!PILL_DEFAULT.named.includes("copy-prompt"))
  const saved = { order: ["share", "comments"], bar: ["share", "comments"], named: ["comments"] }
  const upgraded = currentPill(saved)
  assert.deepEqual(upgraded.order, ["share", "copy-prompt", "comments"])
  assert.deepEqual(currentPill(saved, true).bar, saved.bar)
  assert.ok(!INBOX_PILL_DEFAULT.bar.includes("copy-prompt"))
  const hidden = { ...upgraded, bar: saved.bar }
  assert.deepEqual(currentPill(hidden), hidden)
})
