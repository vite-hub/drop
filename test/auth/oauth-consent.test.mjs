import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { consentDestination, grantsOnlyNotes } from "../../shared/oauth-consent.ts"

const origin = "https://drop.example.com"
const chrome = "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/"
const firefox = "https://d52f0a3c9b1e4f7a.extensions.allizom.org/"

test("an extension asking for the notes resource gets the comments-only consent", () => {
  assert.deepEqual(consentDestination(chrome), { local: true, label: "an extension in this browser" })
  assert.deepEqual(consentDestination(firefox), { local: true, label: "an extension in this browser" })
  assert.equal(grantsOnlyNotes(`${origin}/api/review/notes`), true)
})

test("the same extension redirect asking for /mcp gets the full consent", () => {
  assert.equal(consentDestination(chrome)?.label, "an extension in this browser")
  assert.equal(grantsOnlyNotes(`${origin}/mcp`), false)
  assert.equal(grantsOnlyNotes([`${origin}/api/review/notes`, `${origin}/mcp`]), false)
})

test("a request with no resource gets the full consent", () => {
  assert.equal(grantsOnlyNotes(undefined), false)
  assert.equal(grantsOnlyNotes([]), false)
  assert.equal(grantsOnlyNotes("not a url"), false)
})
