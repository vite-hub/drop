import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, reactive, ref, shallowRef, watch } from "vue"
import { useViewerQueue } from "../../app/composables/useViewerQueue.ts"
import { useViewerQuiz } from "../../app/composables/useViewerQuiz.ts"

const tasks = ["first", "second"].map((id) => ({ id, title: id, options: ["Merge", "Retry"] }))

let scope
afterEach(() => {
  scope?.stop()
  vi.unstubAllGlobals()
})

function viewer() {
  scope = effectScope()
  const allowed = ref(true)
  const drop = ref({ link: "test", id: "test", version: 1, quiz: { answers: {}, results: {} } })
  const comments = ref([])
  const addComment = vi.fn().mockResolvedValue({ value: {} })
  const fetch = vi.fn(async (_url, { body }) => ({ answer: { choice: body.choice, correct: null } }))
  for (const [name, value] of Object.entries({ computed, reactive, ref, shallowRef, watch, $fetch: fetch })) {
    vi.stubGlobal(name, value)
  }
  vi.stubGlobal("injectDrop", () => ({ addComment }))
  vi.stubGlobal("useNotify", () => ({ fail: vi.fn() }))
  const send = vi.fn()
  const queue = scope.run(() => {
    const quiz = useViewerQuiz(drop, send)
    return useViewerQueue({ drop, comments, quiz, canDecide: () => allowed.value, send, key: vi.fn() })
  })
  queue.receive({ type: "queue", tasks })
  return { allowed, addComment, comments, fetch, queue }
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

test("typed decisions replace an earlier option; guests post the original text", async () => {
  const { queue, fetch, allowed, addComment } = viewer()
  await queue.submit("1", [], [])
  queue.draft.value.body = "2. Please rerun CI"
  assert.equal(queue.match.value, "2")
  fetch.mockRejectedValueOnce(new Error("Offline"))
  await queue.submit(queue.draft.value.body, [], [])
  assert.equal(queue.draft.value.body, "2. Please rerun CI")
  assert.equal(addComment.mock.calls.length, 0)
  await queue.submit(queue.draft.value.body, [], [])
  assert.equal(queue.decision(tasks[0]).key, "2")
  assert.equal(addComment.mock.lastCall[1], "Please rerun CI")

  allowed.value = false
  queue.draft.value.body = "1. This is just a comment"
  assert.equal(queue.match.value, null)
  await queue.submit(queue.draft.value.body, [], [])
  assert.equal(addComment.mock.lastCall[1], "1. This is just a comment")
  assert.equal(fetch.mock.calls.length, 3)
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

test("handled page notes still show their replies", () => {
  const { queue, comments } = viewer()
  comments.value = [{ kind: "page", page: null, resolved: true, replies: [{ body: "Handled" }] }]
  assert.equal(queue.notes.value[0].resolved, true)
  assert.equal(queue.notes.value[0].replies[0].body, "Handled")
})
