import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { DAY_MS, expiryLabel, lifetimeHint, lifetimeLabel, LIFETIMES } = await import("../../shared/expiry.ts")

test("people see each lifetime as how long it lasts, never its API value", () => {
  assert.deepEqual(
    LIFETIMES.map((lifetime) => lifetimeLabel(lifetime, 30)),
    ["14 days", "30 days", "Forever"],
  )
  assert.deepEqual(
    LIFETIMES.map((lifetime) => lifetimeHint(lifetime, 30)),
    ["Moves to Trash if unopened for 14 days.", "Moves to Trash if unopened for 30 days.", "Kept until deleted."],
  )
})

test("the labels follow an admin's window", () => {
  assert.deepEqual(
    LIFETIMES.map((lifetime) => lifetimeLabel(lifetime, 60)),
    ["14 days", "60 days", "Forever"],
  )
  assert.equal(lifetimeLabel("temporary", 7), "7 days")
  assert.equal(lifetimeHint("review", 1), "Moves to Trash if unopened for 1 day.")
})

test("the status line says when the drop goes to the Trash, and when the Trash deletes it", () => {
  const now = Date.UTC(2026, 10, 5)
  assert.equal(expiryLabel({ expiresAt: now + 6 * DAY_MS, trashedAt: null }, now), "Moves to Trash in 6 days")
  assert.equal(expiryLabel({ expiresAt: now + DAY_MS, trashedAt: null }, now), "Moves to Trash in 1 day")
  assert.equal(expiryLabel({ expiresAt: null, trashedAt: null }, now), "Never expires")
  assert.equal(
    expiryLabel({ expiresAt: null, trashedAt: now - 13 * DAY_MS }, now),
    "In Trash. Permanently deleted in 2 days",
  )
})
