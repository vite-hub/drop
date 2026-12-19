import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import {
  arrangePill,
  currentPill,
  INBOX_PILL_DEFAULT,
  PILL_ACTIONS,
  PILL_DEFAULT,
  pillShortcut,
  promptInMenu,
  reorderPill,
} from "../../app/utils/pill-layout.ts"
import { promptSlot } from "../../app/utils/agent-status.ts"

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
  assert.deepEqual(currentPill(saved).bar, ["copy-prompt", "comments", "share", "done"])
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

const agent = ({ online = true, canStart = true, allowed = true, last = null, notice = null } = {}) => ({
  machine: { online, canStart },
  start: { project: "drop", last, allowed },
  notice,
})

test("while a computer listens through Everyplace, the prompt's slot shows the agent and Copy prompt moves to the menu", () => {
  assert.deepEqual(promptSlot(agent({ allowed: false, notice: { status: "working", at: 2 } })), {
    kind: "status",
    status: "working",
  })
  assert.deepEqual(promptSlot(agent({ allowed: false, notice: { status: "failed", at: 2 } })), {
    kind: "status",
    status: "failed",
  })
  assert.deepEqual(promptSlot(agent({ allowed: false })), { kind: "status", status: null })
  assert.deepEqual(promptSlot(agent({ last: { status: "queued", at: 1 } })), { kind: "status", status: "starting" })
  assert.deepEqual(promptSlot(agent()), { kind: "start" })
  assert.equal(promptInMenu(PILL_DEFAULT, promptSlot(agent())), true)
  assert.equal(promptInMenu(PILL_DEFAULT, promptSlot(agent({ allowed: false }))), true)
})

test("without Everyplace, with nobody listening or with computers that can't start sessions, Copy prompt keeps its slot", () => {
  for (const slot of [
    promptSlot(undefined),
    promptSlot(agent({ online: false })),
    promptSlot(agent({ online: false, allowed: false, notice: { status: "sent", at: 1 } })),
    promptSlot(agent({ canStart: false })),
  ]) {
    assert.deepEqual(slot, { kind: "copy" })
    assert.equal(promptInMenu(PILL_DEFAULT, slot), false)
  }
  assert.equal(promptInMenu({ bar: ["comments"] }, { kind: "copy" }), true)
})
