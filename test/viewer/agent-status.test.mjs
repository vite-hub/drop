import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { AGENT_FEED_STATUSES } from "../../shared/agent-feed.ts"
import { activeMessageSession, agentStatusLine, isFinalStatus, shortSession } from "../../app/utils/agent-status.ts"

const LINES = {
  sent: "Sent",
  delivered: "Delivered",
  queued: "Queued behind the session’s current work",
  working: "Working",
  replied: "Replied",
  failed: "Could not be delivered",
  gone: "The session is gone",
  cancelled: "Cancelled",
  ended: "The session ended without replying",
}

test("every message status reads in plain words", () => {
  assert.deepEqual(Object.keys(LINES).toSorted(), [...AGENT_FEED_STATUSES].toSorted())
  for (const [status, line] of Object.entries(LINES)) assert.equal(agentStatusLine(status, true), line)
})

test("a sent message waits for a computer that is off, and only a sent one", () => {
  assert.equal(agentStatusLine("sent", false), "Waiting for your computer")
  for (const status of AGENT_FEED_STATUSES.filter((item) => item !== "sent"))
    assert.equal(agentStatusLine(status, false), LINES[status])
})

test("statuses refresh until nothing more can happen to the message", () => {
  assert.deepEqual(AGENT_FEED_STATUSES.filter(isFinalStatus).toSorted(), [
    "cancelled",
    "ended",
    "failed",
    "gone",
    "replied",
  ])
})

test("a session shows as the start of its own id", () => {
  assert.equal(shortSession("t3-thread://v2/slimbook/96d69c8c-b778-4c85"), "96d69c8c")
  assert.equal(shortSession("t3:mcp:34d1acc7-cbb1-431c"), "34d1acc7")
  assert.equal(shortSession("t3-thread://v2/slimbook/mcp%3A34d1acc7-cbb1-431c"), "34d1acc7")
  assert.equal(shortSession("claude:a9c34149-802d-467d"), "a9c34149")
  assert.equal(shortSession("ses_01"), "ses_01")
})

test("the live view stays with working messages across queued and cancelled follow-ups", () => {
  const working = { status: "working", session: "A" }
  const queued = { status: "queued", session: "B" }
  const cancelled = { status: "cancelled", session: "C" }
  assert.equal(activeMessageSession({ working, queued, cancelled }), "A")
  assert.equal(activeMessageSession({ queued, cancelled }), "B")
  assert.equal(activeMessageSession({ cancelled }), undefined)
})
