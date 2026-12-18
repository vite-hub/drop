import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { consentDestination, grantKind } from "../../shared/oauth-consent.ts"

const origin = "https://drop.example.com"
const chrome = "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/"
const firefox = "https://d52f0a3c9b1e4f7a.extensions.allizom.org/"

test("an extension asking for the notes resource gets the comments-only consent", () => {
  assert.deepEqual(consentDestination(chrome), { local: true, label: "an extension in this browser" })
  assert.deepEqual(consentDestination(firefox), { local: true, label: "an extension in this browser" })
  assert.equal(grantKind(`${origin}/api/review/notes`), "notes")
})

test("the same extension redirect asking for /mcp gets the full consent", () => {
  assert.equal(consentDestination(chrome)?.label, "an extension in this browser")
  assert.equal(grantKind(`${origin}/mcp`), "full")
  assert.equal(grantKind([`${origin}/api/review/notes`, `${origin}/mcp`]), "full")
})

test("a request with no resource gets the full consent", () => {
  assert.equal(grantKind(undefined), "full")
  assert.equal(grantKind([]), "full")
  assert.equal(grantKind("not a url"), "full")
})

test("a request for only the agent feed says what the feed grants, not full access", () => {
  assert.equal(grantKind(`${origin}/api/agent/feed`), "feed")
  assert.equal(grantKind([`${origin}/api/agent/feed`]), "feed")
  assert.equal(grantKind([`${origin}/api/agent/feed`, `${origin}/mcp`]), "full")
  assert.equal(grantKind([`${origin}/api/agent/feed`, `${origin}/api/review/notes`]), "full")
})
