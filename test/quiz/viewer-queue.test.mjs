import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, reactive, ref, shallowRef, watch } from "vue"
import { useViewerQueue } from "../../app/composables/useViewerQueue.ts"
import { useViewerQuiz } from "../../app/composables/useViewerQuiz.ts"

const tasks = ["first", "second"].map((id) => ({ id, title: id, options: ["Merge", "Retry"] }))

const scopes = []
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  vi.unstubAllGlobals()
})

const gone = [
  {
    id: "zero",
    title: "zero",
    options: ["Merge", "Retry"],
    version: 1,
    handledAt: 5,
    answer: { choice: ["2"], correct: null, note: "next week", pickedLabel: "Retry" },
  },
]

function viewer(start, initialTasks = tasks) {
  const scope = effectScope()
  scopes.push(scope)
  const allowed = ref(true)
  const drop = ref({ link: "test", id: "test", version: 1, quiz: { answers: {}, results: {} } })
  const comments = ref([])
  const addComment = vi.fn().mockResolvedValue({ value: {} })
  const fetch = vi.fn(async (url, { body } = {}) =>
    url.endsWith("/queue-history")
      ? { scanning: false, tasks: gone, nextOffset: null }
      : { answer: { choice: body.choice, correct: null } },
  )
  for (const [name, value] of Object.entries({ computed, reactive, ref, shallowRef, watch, $fetch: fetch })) {
    vi.stubGlobal(name, value)
  }
  vi.stubGlobal("injectDrop", () => ({ addComment }))
  vi.stubGlobal("useNotify", () => ({ fail: vi.fn() }))
  const send = vi.fn()
  const queue = scope.run(() => {
    const quiz = useViewerQuiz(drop, send)
    return useViewerQueue({
      drop,
      comments,
      quiz,
      canDecide: () => allowed.value,
      latest: () => true,
      start: () => start,
      send,
      key: vi.fn(),
    })
  })
  queue.receive({ type: "queue", tasks: initialTasks })
  return { allowed, addComment, comments, drop, fetch, queue }
}

test("each draft survives navigation and only the submitted draft is cleared", async () => {
  const { queue, addComment } = viewer()
  const image = new File(["hello"], "sample.png", { type: "image/png" })
  const delivery = Promise.withResolvers()
  addComment.mockReturnValueOnce(delivery.promise)
  const first = queue.draft.value
  Object.assign(first, { body: "First draft", files: [image], mentions: ["ada"] })
  queue.next()
  queue.next()
  assert.equal(queue.summary.value, true)
  queue.prev()
  queue.prev()
  assert.equal(queue.draft.value, first)
  assert.deepEqual(first.files, [image])
  assert.deepEqual(first.mentions, ["ada"])

  const send = queue.submit(first.body, first.files, first.mentions)
  queue.next()
  queue.draft.value.body = "Second draft"
  delivery.resolve({ value: {} })
  await send
  assert.equal(first.body, "")
  assert.deepEqual(first.files, [])
  assert.equal(queue.draft.value.body, "Second draft")
})

test("autocomplete users outside comment history are known when a task draft is restored", async () => {
  const { queue, addComment } = viewer()
  const ada = { id: "ada", name: "Ada Example" }
  const search = vi.fn().mockResolvedValue([ada])
  const [picked] = await queue.searchPeople("Ada", search)
  queue.draft.value.body = `@${picked.name} can you review?`
  queue.draft.value.mentions = [picked.id]
  queue.next()
  queue.next()
  assert.equal(queue.summary.value, true)
  queue.open("first")

  const draft = queue.draft.value
  assert.deepEqual([...draft.people.values()], [ada])
  const restoredMentions = draft.mentions.filter((id) => draft.body.includes(`@${draft.people.get(id)?.name}`))
  await queue.submit(draft.body, draft.files, restoredMentions)
  assert.deepEqual(addComment.mock.lastCall[3], ["ada"])
  assert.equal(search.mock.calls.length, 1)
})

test("typed decisions replace an earlier option; guests post the original text", async () => {
  const { queue, fetch, allowed, addComment } = viewer()
  await queue.submit("1", [], [])
  queue.draft.value.body = "2. Please rerun CI"
  assert.equal(queue.match.value, "2")
  await queue.submit(queue.draft.value.body, [], [])
  assert.equal(queue.decision(tasks[0]).key, "2")
  assert.equal(addComment.mock.lastCall[1], "Please rerun CI")

  allowed.value = false
  queue.draft.value.body = "1. This is just a comment"
  assert.equal(queue.match.value, null)
  await queue.submit(queue.draft.value.body, [], [])
  assert.equal(addComment.mock.lastCall[1], "1. This is just a comment")
  assert.equal(fetch.mock.calls.length, 2)
})

test.each(["Merge", "2 tests are failing"])("dictated text is sent intact as a comment (%s)", async (body) => {
  const { queue, fetch, addComment } = viewer()
  Object.assign(queue.draft.value, { body, commentOnly: true })
  assert.equal(queue.match.value, null)
  await queue.submit(body, [], [])
  assert.equal(addComment.mock.lastCall[1], body)
  assert.equal(fetch.mock.calls.length, 0)
  assert.equal(queue.draft.value.commentOnly, false)
  await queue.submit("2", [], [])
  assert.equal(queue.decision(tasks[0]).key, "2")
})

test("a comment and its attachments reach the outbox even if the decision fails", async () => {
  const { queue, fetch, addComment } = viewer()
  const image = new File(["hello"], "sample.png", { type: "image/png" })
  const pending = Promise.withResolvers()
  fetch.mockReturnValueOnce(pending.promise)
  const draft = queue.draft.value
  draft.body = "2. Please rerun CI"
  draft.files = [image]
  const sent = queue.submit(draft.body, draft.files, draft.mentions)
  const comment = addComment.mock.calls[0]
  pending.reject(new Error("Offline"))
  await sent

  assert.equal(comment?.[1], "Please rerun CI")
  assert.deepEqual(comment?.[2], [image])
  assert.equal(draft.body, "2")
  assert.deepEqual(draft.files, [])
  assert.match(draft.error, /save your decision/)
  await queue.submit(draft.body, draft.files, draft.mentions)
  assert.equal(queue.decision(tasks[0]).key, "2")
  assert.equal(addComment.mock.calls.length, 1)
})

test("a delayed decision retains its original action time across tabs", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(10)
  const first = viewer()
  const pending = Promise.withResolvers()
  first.fetch.mockReturnValueOnce(pending.promise)
  const merge = first.queue.submit("1", [], [])
  first.queue.pick("2")
  assert.equal(first.fetch.mock.calls.length, 1)

  clock.mockReturnValue(20)
  const second = viewer()
  second.queue.done()
  const done = second.fetch.mock.calls[0][1].body.order
  vi.stubGlobal("$fetch", first.fetch)
  clock.mockReturnValue(30)
  pending.resolve({ answer: { choice: ["1"], correct: null } })
  await merge
  assert.equal(second.fetch.mock.calls.length, 1)
  const retry = first.fetch.mock.calls[1][1].body.order
  assert.ok(retry.issuedAt < done.issuedAt)
})

test.each(["done", "2"])("undo cannot clear a superseding decision from another tab (%s)", async (choice) => {
  const first = viewer()
  const pending = Promise.withResolvers()
  first.fetch.mockReturnValueOnce(pending.promise)
  const merge = first.queue.submit("1", [], [])
  first.queue.pick("2")

  const second = viewer()
  await second.queue.submit(choice === "done" ? "" : choice, [], [])
  const answer = { choice: [choice], correct: null }
  first.fetch.mockResolvedValueOnce({ answer, applied: false })
  vi.stubGlobal("$fetch", first.fetch)
  pending.reject(new Error("Offline"))
  await merge
  await vi.waitFor(() => assert.equal(first.queue.decision(tasks[0]).kind, choice === "done" ? "done" : "option"))

  assert.equal(await first.queue.undo(), false)
  assert.equal(first.fetch.mock.calls.length, 2)
  assert.equal(first.queue.decision(tasks[0]).key, choice === "done" ? undefined : choice)
})

test("undo keeps decision order across concurrent saves and retries a failed reversal", async () => {
  const { queue, fetch } = viewer()
  const first = Promise.withResolvers()
  fetch.mockReturnValueOnce(first.promise)
  const firstSend = queue.submit("1", [], [])
  queue.next()
  await queue.submit("2", [], [])
  first.resolve({ answer: { choice: ["1"], correct: null } })
  await firstSend

  fetch.mockRejectedValueOnce(new Error("Offline"))
  assert.equal(await queue.undo(), false)
  assert.equal(queue.decision(tasks[1]).key, "2")
  assert.equal(await queue.undo(), true)
  assert.equal(queue.decision(tasks[1]).kind, "open")
  assert.equal(queue.decision(tasks[0]).key, "1")
  assert.equal(await queue.undo(), true)
  assert.equal(queue.decision(tasks[0]).kind, "open")
  assert.deepEqual(
    fetch.mock.calls.map(([, { body }]) => body.id),
    ["first", "second", "second", "second", "first"],
  )
})

test("a note leaves the notes once the agent resolves it", () => {
  const { queue, comments } = viewer()
  comments.value = [
    { id: "old", kind: "page", page: null, resolved: true, createdAt: 1, replies: [{ body: "Handled" }] },
    { id: "new", kind: "page", page: null, resolved: false, createdAt: 2, replies: [] },
  ]
  assert.deepEqual(
    queue.notes.value.map((note) => note.id),
    ["new"],
  )
})

test("a swipe that settles on a task or past the last one moves the queue there", () => {
  const { queue } = viewer()
  queue.receive({ type: "queue-at", id: "second" })
  assert.equal(queue.task.value?.id, "second")
  queue.receive({ type: "queue-at", id: "gone" })
  assert.equal(queue.task.value?.id, "second")
  queue.receive({ type: "queue-at", id: null })
  assert.equal(queue.summary.value, true)
})

test("a link to a task opens the queue on it", () => {
  const { queue } = viewer("second")
  assert.equal(queue.task.value?.id, "second")
})

test("the summary loads the tasks that left the queue once per version, each with the reader's decision", async () => {
  const { queue, fetch, drop } = viewer()
  const history = () => fetch.mock.calls.filter(([url]) => url.endsWith("/queue-history")).length
  queue.go(tasks.length)
  await vi.waitFor(() => assert.equal(queue.handled.value.length, 1))
  assert.deepEqual(queue.decision(queue.handled.value[0]), {
    kind: "option",
    key: "2",
    label: "Retry",
    note: "next week",
  })
  queue.go(0)
  await Promise.resolve()
  queue.go(tasks.length)
  await Promise.resolve()
  assert.equal(history(), 1)
  drop.value = { ...drop.value, version: 2 }
  await Promise.resolve()
  queue.receive({ type: "queue", tasks: [] })
  await vi.waitFor(() => assert.equal(history(), 2))
})

test("an empty queue shows history, resumes scanning, and can load later pages", async () => {
  const { queue, fetch } = viewer(undefined, [])
  const legacy = { ...gone[0], id: "legacy", answer: { ...gone[0].answer, pickedLabel: null } }
  fetch.mockResolvedValueOnce({ scanning: true })
  fetch.mockResolvedValueOnce({ scanning: false, tasks: gone, nextOffset: 200 })
  fetch.mockResolvedValueOnce({ scanning: false, tasks: [legacy], nextOffset: null })
  assert.equal(queue.ready.value, true)
  assert.equal(queue.summary.value, true)
  await vi.waitFor(() => assert.equal(queue.nextOffset.value, 200))
  await queue.loadHandled()
  assert.deepEqual(
    fetch.mock.calls.map(([, { query }]) => query),
    [
      { version: 1, offset: 0 },
      { version: 1, offset: 0 },
      { version: 1, offset: 200 },
    ],
  )
  assert.deepEqual(queue.handled.value, [...gone, legacy])
  assert.equal(queue.decision({ ...gone[0], options: ["Other", "Close"] }).label, "Retry")
  assert.equal(queue.decision(legacy).label, "Option label unavailable")
})

test("a stale history page cannot be retried until the queue version changes", async () => {
  const { queue, fetch, drop } = viewer(undefined, [])
  fetch.mockResolvedValueOnce({ scanning: false, tasks: gone, nextOffset: 200 })
  await vi.waitFor(() => assert.equal(queue.nextOffset.value, 200))
  fetch.mockRejectedValueOnce(Object.assign(new Error("Conflict"), { status: 409 }))
  await queue.loadHandled()
  await queue.loadHandled()
  assert.equal(fetch.mock.calls.length, 2)
  assert.equal(queue.historyError.value, "stale")

  drop.value = { ...drop.value, version: 2 }
  await Promise.resolve()
  queue.receive({ type: "queue", tasks: [] })
  await vi.waitFor(() => assert.equal(queue.nextOffset.value, null))
  assert.equal(queue.historyError.value, null)
  assert.deepEqual(fetch.mock.calls.at(-1)[1].query, { version: 2, offset: 0 })
})

test("a transient history error can retry the same page", async () => {
  const { queue, fetch } = viewer(undefined, [])
  fetch.mockRejectedValueOnce(new Error("Offline"))
  await vi.waitFor(() => assert.equal(queue.historyError.value, "retry"))
  await queue.loadHandled()
  assert.equal(queue.historyError.value, null)
  assert.deepEqual(queue.handled.value, gone)
  assert.deepEqual(fetch.mock.calls[0][1].query, fetch.mock.calls[1][1].query)
})
