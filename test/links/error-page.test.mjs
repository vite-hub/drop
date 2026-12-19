import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { errorPage, errorReportDetails } = await import("../../shared/error-page.ts")

test("each cause gets its own message and one primary action", () => {
  const at = (failure, options) => errorPage(failure, "/d/abc/plan", options)
  assert.equal(at({ status: 403 }).reason, "signed-out")
  assert.match(at({ status: 403 }).action.to, /^\/signin\/start/)
  assert.equal(at({ status: 403 }, { signedIn: true }).action.label, "Use another account")
  assert.equal(at({ status: 404 }).reason, "not-found")
  assert.equal(at({ status: 413 }).reason, "too-large")
  assert.equal(at({ message: "Failed to fetch" }).reason, "offline")
  assert.equal(at({ status: 500 }, { online: false }).reason, "offline")
  assert.equal(at({ status: 503 }).reason, "unavailable")
  assert.equal(at({ message: "x is not a function" }).reason, "broken")
  assert.equal(at({ status: 500 }).action.kind, "retry")
})

test("the report carries the drop id, the error and the time", () => {
  const text = errorReportDetails({ reason: "unavailable", status: 503 }, { id: "abc", message: "boom", at: "t" })
  assert.match(text, /unavailable \(HTTP 503\)/)
  assert.match(text, /Drop: abc/)
})

test("the agent prompt names the url, the error and where to look", async () => {
  const { errorAgentPrompt } = await import("../../shared/error-page.ts")
  const text = errorAgentPrompt({ reason: "broken", status: null }, { url: "https://d/d/abc", message: "", at: "t" })
  assert.match(text, /URL: https:\/\/d\/d\/abc/)
  assert.match(text, /Error: broken\n/)
  assert.doesNotMatch(text, /Message:/)
})
