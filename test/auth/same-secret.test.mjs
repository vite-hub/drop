import assert from "node:assert/strict"
import { test } from "vite-plus/test"

const { sameSecret } = await import("../../server/utils/same-secret.ts")

test("sameSecret matches only identical strings", () => {
  assert.equal(sameSecret("abc123", "abc123"), true)
  assert.equal(sameSecret("abc123", "abc124"), false)
  assert.equal(sameSecret("abc", "abc123"), false)
  assert.equal(sameSecret("", ""), true)
})

test("sameSecret rejects missing values", () => {
  assert.equal(sameSecret(null, null), false)
  assert.equal(sameSecret(undefined, "abc"), false)
  assert.equal(sameSecret("abc", null), false)
})
