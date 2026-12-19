import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { NOTICE_STATUSES } from "everyplace-connect/protocol"
import {
  activeMessageSession,
  agentStatusLine,
  answerStatusLine,
  isFinalStatus,
  isFailing,
  sendAgainInput,
  shortSession,
} from "../../app/utils/agent-status.ts"

afterEach(() => vi.unstubAllGlobals())

const LINES = {
  sent: "Sent",
  delivered: "Delivered",
  queued: "Queued while the session is busy",
  working: "Working",
  replied: "Replied",
  failed: "Not delivered",
  gone: "The session is gone",
  cancelled: "Cancelled",
  ended: "The session ended without replying",
}

test("every message status reads in plain words", () => {
  assert.deepEqual(Object.keys(LINES).toSorted(), [...NOTICE_STATUSES].toSorted())
  for (const [status, line] of Object.entries(LINES)) assert.equal(agentStatusLine(status, true), line)
})

test("a sent message waits for a computer that is off, and only a sent one", () => {
  assert.equal(agentStatusLine("sent", false), "Waiting for your computer")
  for (const status of NOTICE_STATUSES.filter((item) => item !== "sent"))
    assert.equal(agentStatusLine(status, false), LINES[status])
})

test("a sent message fails at once while Everyplace must sign in again", () => {
  assert.equal(agentStatusLine("sent", false, true), "Not delivered: reconnect Everyplace")
  for (const status of NOTICE_STATUSES.filter((item) => item !== "sent"))
    assert.equal(agentStatusLine(status, false, true), LINES[status])
  assert.deepEqual(NOTICE_STATUSES.filter((status) => isFailing(status, false)).toSorted(), ["failed", "gone"])
  assert.deepEqual(NOTICE_STATUSES.filter((status) => isFailing(status, true)).toSorted(), ["failed", "gone", "sent"])
})

test("an answer a session took and finished reads as read, since a session never replies to one", () => {
  assert.equal(answerStatusLine("ended", true, false), "Read by the session")
  for (const status of NOTICE_STATUSES.filter((item) => item !== "ended"))
    assert.equal(answerStatusLine(status, false, true), agentStatusLine(status, false, true))
})

test("statuses refresh until nothing more can happen to the message", () => {
  assert.deepEqual(NOTICE_STATUSES.filter(isFinalStatus).toSorted(), [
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

test("a message sent again carries the comments it named and its images", async () => {
  vi.stubGlobal("$fetch", async (url, options) => {
    assert.deepEqual(options, { responseType: "blob" })
    return new Blob([`bytes of ${url}`], { type: "image/png" })
  })
  const shot = { id: "a", filename: "shot.png", contentType: "image/png", size: 15, url: "/files/a" }
  const [data, files] = await sendAgainInput({ body: "Look here", comments: [2, 5], attachments: [shot] })
  assert.deepEqual(
    { ...data, requestId: typeof data.requestId },
    { body: "Look here", comments: [2, 5], requestId: "string" },
  )
  assert.deepEqual(
    files.map((file) => [file.name, file.type]),
    [["shot.png", "image/png"]],
  )
  assert.equal(await files[0].text(), "bytes of /files/a")
})
