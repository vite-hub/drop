import assert from "node:assert/strict"
import { afterAll, test, vi } from "vite-plus/test"
import { apiFailureDetails } from "../../app/utils/client-errors.ts"
import {
  canReplay,
  nextStep,
  quotaText,
  sameScope,
  scopeText,
  sourceText,
  templateOf,
  urlProblem,
  webhookErrorCode,
  webhookErrorText,
} from "../../app/utils/webhooks.ts"

vi.stubGlobal("apiFailureDetails", apiFailureDetails)
afterAll(() => vi.unstubAllGlobals())

const NOW = Date.UTC(2026, 11, 12, 12)
const hook = (patch = {}) => ({
  id: "w1",
  owner: { kind: "user", id: "u1" },
  managerId: "u1",
  name: "Status board",
  description: null,
  host: "hooks.example.com",
  events: ["approval.granted", "decision.changed"],
  scope: { kind: "folder", id: "f1", title: "Budget" },
  status: "unverified",
  verified: false,
  pausedReason: null,
  code: null,
  rotating: false,
  createdBy: "u1",
  createdAt: NOW,
  updatedAt: NOW,
  activatedAt: null,
  ...patch,
})
// What $fetch throws for an HTTPError({ status, statusText, data: { code } }).
const fetchError = (code, statusText = "") => ({ data: { status: 409, statusText, data: { code } } })

test("a template names the events it picks, in any order, and anything else is custom", () => {
  assert.equal(templateOf(["decision.changed", "approval.granted"]), "review")
  assert.equal(templateOf(["comment.created"]), "comments")
  assert.equal(templateOf(["comment.created", "approval.granted", "decision.changed"]), "activity")
  assert.equal(templateOf(["comment.created", "approval.granted"]), "custom")
  assert.equal(templateOf([]), "custom")
})

test("the next step walks draft, code, verified, active, and a paused one by why it paused", () => {
  assert.equal(nextStep(hook(), NOW).label, "Send a test")
  const waiting = hook({ status: "awaiting_code", code: { expiresAt: NOW + 60_000, attemptsLeft: 4 } })
  assert.equal(nextStep(waiting, NOW).label, "Enter the code")
  assert.match(nextStep(waiting, NOW).hint, /4 tries left/)
  assert.equal(nextStep(waiting, NOW + 120_000).label, "Send a test", "an expired code asks for a new test")
  assert.equal(nextStep(hook({ status: "verified", verified: true }), NOW).label, "Activate")
  assert.equal(nextStep(hook({ status: "active", verified: true }), NOW).label, "Sending")

  const moved = hook({ status: "paused", verified: false, pausedReason: "url_changed" })
  assert.equal(nextStep({ ...moved, code: waiting.code }, NOW).label, "Enter the code")
  assert.equal(nextStep({ ...moved, code: waiting.code }, NOW + 60_000).label, "Send a test")
  assert.equal(nextStep(moved, NOW).label, "Send a test", "a new URL needs verifying again")
  assert.match(nextStep(moved, NOW).hint, /URL changed/)
  assert.match(nextStep(hook({ status: "paused", pausedReason: "backlog" }), NOW).hint, /delivery history/)
  const lost = hook({ status: "paused", verified: true, pausedReason: "manager_lost" })
  assert.equal(nextStep(lost, NOW).label, "Resume")
  assert.match(nextStep(lost, NOW).hint, /Another manager has to resume it/)
  assert.match(nextStep(hook({ status: "paused", verified: true, pausedReason: "gone" }), NOW).hint, /410/)
})

test("the source reads as the folder's name, a doc's name, or every doc of the owner", () => {
  assert.equal(scopeText({ kind: "folder", id: "f1", title: "Budget" }, "user"), "Budget and everything in it")
  assert.equal(scopeText({ kind: "drop", id: "d1", title: "Q4 plan" }, "user"), "Q4 plan")
  assert.equal(scopeText({ kind: "all", id: null, title: null }, "team"), "All the team's docs")
  assert.equal(sourceText({ kind: "all", id: null, title: null }, "user"), "all your docs")
  assert.equal(sourceText({ kind: "drop", id: "d1", title: "Acme brief" }, "user"), "Acme brief")
})

test("a scope is the same only with the same kind and id", () => {
  assert.ok(sameScope({ kind: "all", id: null, title: null }, { kind: "all" }))
  assert.ok(sameScope({ kind: "folder", id: "f1", title: "Budget" }, { kind: "folder", id: "f1" }))
  assert.ok(!sameScope({ kind: "folder", id: "f1", title: "Budget" }, { kind: "drop", id: "f1" }))
  assert.ok(!sameScope({ kind: "folder", id: "f1", title: "Budget" }, { kind: "all" }))
})

test("the quota counts drafts and paused ones, and a full group says how to make room", () => {
  assert.equal(quotaText({ used: 1, limit: 3 }), "1 of 3 used")
  assert.equal(quotaText({ used: 3, limit: 3 }), "All 3 in use. Delete one to add another")
})

test("a URL must be https, on the default port, without credentials, and on an allowed host", () => {
  const hosts = ["hooks.example.com", "ci.example.org"]
  assert.equal(urlProblem("", hosts), null)
  assert.equal(urlProblem("https://hooks.example.com/drop?token=x", hosts), null)
  assert.match(urlProblem("http://hooks.example.com/drop", hosts), /https/)
  assert.match(urlProblem("https://hooks.example.com:8443/drop", hosts), /default port/)
  assert.match(urlProblem("https://me:pw@hooks.example.com/drop", hosts), /user name and password/)
  assert.equal(
    urlProblem("https://evil.example.net/", hosts),
    "This Drop sends only to hooks.example.com or ci.example.org.",
  )
  assert.match(urlProblem("hooks.example.com", hosts), /full URL/)
})

test("server codes read as plain sentences, and a wrong code keeps the server's tries-left count", () => {
  assert.equal(webhookErrorCode(fetchError("WEBHOOK_SIGN_IN_AGAIN")), "WEBHOOK_SIGN_IN_AGAIN")
  assert.equal(webhookErrorCode(new Error("offline")), undefined)
  assert.equal(
    webhookErrorText(fetchError("WEBHOOK_LIMIT"), "x"),
    "You're at the limit. Delete a webhook to add another.",
  )
  assert.match(webhookErrorText(fetchError("WEBHOOK_BUSY"), "x"), /Too many tries this hour/)
  assert.equal(
    webhookErrorText(fetchError("WEBHOOK_CODE_WRONG", "That's not the code. 3 tries left."), "x"),
    "That's not the code. 3 tries left.",
  )
  assert.equal(webhookErrorText(fetchError("SOMETHING_NEW"), "Couldn't save"), "Couldn't save")
})

test("only an active webhook sends a finished delivery again", () => {
  const delivery = (status) => ({
    id: "x",
    eventId: "e",
    type: "comment.created",
    occurredAt: NOW,
    attempts: 1,
    status,
    httpStatus: 500,
    durationMs: 20,
  })
  const active = hook({ status: "active", verified: true })
  assert.ok(canReplay(delivery("failed"), active))
  assert.ok(canReplay(delivery("sent"), active))
  assert.ok(!canReplay(delivery("pending"), active), "a pending one is still on its way")
  assert.ok(!canReplay(delivery("failed"), hook({ status: "paused", verified: true })))
})
