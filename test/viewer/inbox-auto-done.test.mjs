import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { inboxAutoDone } from "../../app/utils/inbox-auto-done.ts"
import { inboxDoneTargets, inboxFinishTargets } from "../../app/utils/inbox.ts"
import { offlinePage } from "../../app/utils/inbox-offline.ts"

const item = (id) => ({
  id,
  kind: "message",
  createdAt: 0,
  read: true,
  author: { id: "a", name: "A" },
  subject: id,
  body: "",
})

function setup() {
  const done = []
  let leaving = new Map()
  const later = inboxAutoDone({
    ms: 3000,
    done: (entry, closing) => done.push({ id: entry.id, closing }),
    change: (next) => (leaving = next),
  })
  return { later, done, leaving: () => leaving }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test.each([false, true])("auto-Done retains hidden incoming replies for Undo (closing: %s)", (closing) => {
  const attachment = item("attachment")
  const followup = item("text-only")
  const previous = { ...item("already-done"), done: true }
  const sent = { ...item("sent"), recipientName: "B" }
  const done = vi.fn()
  const later = inboxAutoDone({ done, change: () => {} })
  const conversation = [attachment, followup, previous, sent]
  later.act(attachment, attachment.id, conversation)
  later.leave(attachment.id)
  if (closing) later.flush(true)
  else vi.advanceTimersByTime(3000)
  assert.deepEqual(done.mock.calls, [[attachment, closing, conversation]])
  assert.deepEqual(inboxDoneTargets(conversation, true), [attachment, followup])
  assert.deepEqual(inboxDoneTargets(conversation, false), [previous])
  assert.deepEqual(inboxFinishTargets(conversation, true), [attachment, followup])
  assert.deepEqual(inboxFinishTargets([sent], true), [sent])
  const restored = { ...sent, done: false }
  const snoozed = { ...attachment, snoozedUntil: Date.now() + 60_000 }
  assert.deepEqual(inboxFinishTargets([restored, snoozed], true), [restored])
  const mixed = [restored, snoozed, followup]
  assert.deepEqual(inboxFinishTargets(mixed, true), [followup])
  assert.deepEqual(inboxDoneTargets(mixed, true), [followup])
  assert.deepEqual(inboxFinishTargets([previous, { ...sent, done: true }], false), [previous, { ...sent, done: true }])
})

test("an answered item counts down only after you leave it, then goes to Done", () => {
  const { later, done, leaving } = setup()
  later.act(item("a"))
  vi.advanceTimersByTime(10_000)
  assert.deepEqual(done, [])
  later.leave("a")
  assert.equal(leaving().get("a")?.paused, false)
  assert.equal(leaving().get("a")?.duration, 3000)
  vi.advanceTimersByTime(2999)
  assert.deepEqual(done, [])
  vi.advanceTimersByTime(1)
  assert.deepEqual(done, [{ id: "a", closing: false }])
  assert.equal(leaving().size, 0)
})

test("items you only read never count down", () => {
  const { later, done, leaving } = setup()
  later.leave("a")
  vi.advanceTimersByTime(5000)
  assert.deepEqual(done, [])
  assert.equal(leaving().size, 0)
})

test("answering another thread waits for you to leave the open row but completes only the answered item", () => {
  const { later, done, leaving } = setup()
  later.act(item("answered"), "open")
  vi.advanceTimersByTime(5000)
  assert.equal(leaving().size, 0)
  later.leave("open")
  assert.deepEqual([...leaving().keys()], ["answered"])
  later.back("answered")
  vi.advanceTimersByTime(5000)
  assert.deepEqual(done, [])
  later.leave("answered")
  vi.advanceTimersByTime(3000)
  assert.deepEqual(done, [{ id: "answered", closing: false }])
})

test("coming back stops the countdown, and leaving again starts it from the full time", () => {
  const { later, done, leaving } = setup()
  later.act(item("a"))
  later.leave("a")
  const first = leaving().get("a").run
  vi.advanceTimersByTime(2000)
  later.back("a")
  assert.equal(leaving().size, 0)
  vi.advanceTimersByTime(5000)
  assert.deepEqual(done, [])
  later.leave("a")
  assert.notEqual(leaving().get("a").run, first)
  vi.advanceTimersByTime(2999)
  assert.deepEqual(done, [])
  vi.advanceTimersByTime(1)
  assert.equal(done.length, 1)
})

test("resting the pointer on the row or hiding the tab pauses the countdown where it was", () => {
  const { later, done, leaving } = setup()
  later.act(item("a"))
  later.act(item("b"))
  later.leave("a")
  later.leave("b")
  vi.advanceTimersByTime(1000)
  later.hold("a")
  assert.equal(leaving().get("a").paused, true)
  assert.equal(leaving().get("b").paused, false)
  vi.advanceTimersByTime(5000)
  assert.deepEqual(
    done.map((entry) => entry.id),
    ["b"],
  )
  later.hold()
  later.hide(true)
  vi.advanceTimersByTime(5000)
  assert.equal(done.length, 1)
  later.hide(false)
  vi.advanceTimersByTime(1999)
  assert.equal(done.length, 1)
  vi.advanceTimersByTime(1)
  assert.deepEqual(
    done.map((entry) => entry.id),
    ["b", "a"],
  )
})

test("reopening a hovered row clears its hold even if pointer leave never fires", () => {
  const { later, done, leaving } = setup()
  later.act(item("a"))
  later.leave("a")
  later.hold("a")
  assert.equal(leaving().get("a").paused, true)
  later.back("a")
  later.leave("a")
  assert.equal(leaving().get("a").paused, false)
  vi.advanceTimersByTime(3000)
  assert.equal(done.length, 1)
})

test("closing the page sends what is counting down, and forgetting drops it", () => {
  const { later, done } = setup()
  later.act(item("a"))
  later.act(item("b"))
  later.act(item("c"))
  later.leave("a")
  later.leave("b")
  later.forget(["b"])
  later.flush(true)
  assert.deepEqual(done, [{ id: "a", closing: true }])
  vi.advanceTimersByTime(5000)
  assert.equal(done.length, 1)
})

test("only completing all questions schedules Done and clearing a pick cancels it", async () => {
  const { later, done } = setup()
  later.clearAnswers("partial")
  later.answer(item("complete"), new Set(["vote"]), "complete")
  later.answer(item("cleared"), new Set(["vote"]), "cleared")
  later.clearAnswers("cleared")
  for (const id of ["partial", "complete", "cleared"]) later.leave(id)
  await later.settled("vote")
  vi.advanceTimersByTime(3000)
  assert.deepEqual(done, [{ id: "complete", closing: false }])
})

test("a comment still schedules Done after a partial or cleared answer", () => {
  const { later, done } = setup()
  const card = item("card")
  later.act(card)
  later.clearAnswers("drop")
  later.answer(card, new Set(["vote"]), "drop")
  later.clearAnswers("drop")
  later.leave(card.id)
  vi.advanceTimersByTime(3000)
  assert.deepEqual(done, [{ id: card.id, closing: false }])
})

test("leaving before delivery waits for every answer to settle", async () => {
  const { later, done } = setup()
  later.answer(item("card"), new Set(["first", "last"]), "drop")
  later.leave("card")
  await later.settled("last")
  vi.advanceTimersByTime(5000)
  assert.deepEqual(done, [])
  await later.settled("first")
  vi.advanceTimersByTime(3000)
  assert.deepEqual(done, [{ id: "card", closing: false }])
})

test("clearing a pick cancels all answer countdowns for the drop", async () => {
  const { later, done } = setup()
  for (const id of ["one", "two"]) {
    later.answer(item(id), new Set([id]), "drop")
    await later.settled(id)
    later.leave(id)
  }
  later.clearAnswers("drop")
  vi.advanceTimersByTime(3000)
  assert.deepEqual(done, [])
})

test("delivery without a saved pick keeps the card open", async () => {
  const done = vi.fn()
  const later = inboxAutoDone({ done, change: () => {}, confirmAnswers: async () => false })
  later.answer(item("card"), new Set(["vote"]), "drop")
  later.leave("card")
  await later.settled("vote")
  vi.advanceTimersByTime(3000)
  assert.equal(done.mock.calls.length, 0)
})

test("a pick removed during the countdown keeps the card open", async () => {
  const done = vi.fn()
  let complete = true
  const later = inboxAutoDone({ done, change: () => {}, confirmAnswers: async () => complete })
  later.answer(item("card"), new Set(["vote"]), "drop")
  await later.settled("vote")
  later.leave("card")
  complete = false
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(done.mock.calls.length, 0)
})

test("closing during answer delivery cannot start a countdown after disposal", async () => {
  const done = vi.fn()
  const later = inboxAutoDone({ done, change: () => {}, confirmAnswers: async () => true })
  later.answer(item("card"), new Set(["vote"]), "drop")
  later.leave("card")
  const delivery = later.settled("vote")
  later.flush(true)
  await delivery
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(done.mock.calls.length, 0)
})

test("discarding an older delivery lets saved answers decide completion", async () => {
  const done = vi.fn()
  const confirmAnswers = vi.fn(async () => true)
  const later = inboxAutoDone({ done, change: () => {}, confirmAnswers })
  later.answer(item("card"), new Set(["failed", "current"]), "drop")
  later.leave("card")
  await later.settled("current")
  assert.equal(confirmAnswers.mock.calls.length, 0)
  await later.settled("failed")
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(done.mock.calls.length, 1)
})

test("a later queued decision delays completion and preserves the answered thread", async () => {
  const done = vi.fn()
  const later = inboxAutoDone({ done, change: () => {}, confirmAnswers: async () => true })
  const card = item("card")
  const thread = [card, item("mention")]
  later.answer(card, new Set(["vote"]), "drop", thread)
  later.leave(card.id)
  await later.settled("vote")
  vi.advanceTimersByTime(2000)
  later.queued("drop", "edit")
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(done.mock.calls.length, 0)
  await later.settled("edit")
  await vi.advanceTimersByTimeAsync(3000)
  assert.deepEqual(done.mock.calls, [[card, false, thread]])
})

test("closing during final confirmation completes the expired countdown once", async () => {
  const done = vi.fn()
  const later = inboxAutoDone({ done, change: () => {}, confirmAnswers: async () => true })
  const card = item("card")
  later.answer(card, new Set(["vote"]), "drop")
  await later.settled("vote")
  later.leave(card.id)
  vi.advanceTimersByTime(3000)
  later.flush(true)
  later.flush(true)
  await vi.advanceTimersByTimeAsync(0)
  assert.deepEqual(done.mock.calls, [[card, true, undefined]])
})

test("answer completion skips snoozed messages and newer deliveries", async () => {
  const done = vi.fn()
  const card = item("card")
  const sibling = item("sibling")
  let pending = [card, sibling]
  const later = inboxAutoDone({ done, change: () => {}, pendingItems: () => pending, confirmAnswers: async () => true })
  later.answer(card, new Set(["vote"]), "drop", pending)
  await later.settled("vote")
  later.leave(card.id)
  pending = [item("new")]
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(done.mock.calls.length, 0)
})

test("Undo targets the remaining delivery when the answered card was snoozed", async () => {
  const done = vi.fn()
  const card = item("card")
  const sibling = item("sibling")
  const sent = { ...item("sent"), recipientName: "Ada" }
  let pending = [card, sent, sibling]
  const later = inboxAutoDone({
    done,
    change: () => {},
    pendingItems: () => inboxDoneTargets(pending, true),
    confirmAnswers: async () => true,
  })
  later.answer(card, new Set(["vote"]), "drop", pending)
  await later.settled("vote")
  later.leave(card.id)
  pending = [sent, sibling]
  await vi.advanceTimersByTimeAsync(3000)
  assert.deepEqual(done.mock.calls, [[sibling, false, [sibling]]])
})

test("restoring a sent message leaves completed snoozed replies alone", () => {
  const sent = { ...item("sent"), recipientName: "B", done: true }
  const reply = { ...item("reply"), done: true, snoozedUntil: Date.now() + 60_000 }
  assert.deepEqual(inboxFinishTargets([sent, reply], false), [sent])
})

test("auto-Done skips snoozed replies in cached conversations", () => {
  const reply = { ...item("reply"), snoozedUntil: Date.now() + 60_000 }
  const cached = offlinePage({ items: [reply] })
  assert.deepEqual(inboxDoneTargets(cached.items, true), [])
})
