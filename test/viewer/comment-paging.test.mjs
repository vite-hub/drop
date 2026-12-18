import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, watch } from "vue"
import { commentSubject, toThread } from "../../app/utils/comment-threads.ts"

afterEach(() => vi.unstubAllGlobals())

function stubDropComments(dropData = ref({ id: "doc", ancestors: [] }), extraState = {}) {
  vi.stubGlobal("createInjectionState", (setup) => [setup])
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("watch", watch)
  vi.stubGlobal("onScopeDispose", onScopeDispose)
  vi.stubGlobal("injectDrop", () => ({ drop: { data: dropData }, ...extraState }))
  vi.stubGlobal("useMe", () => ({ data: ref(null) }))
  vi.stubGlobal("commentSubject", commentSubject)
  vi.stubGlobal("toThread", toThread)
  return import("../../app/composables/useDropComments.ts")
}

test("the viewer pages scoped threads past 200 even when the boundary shares a timestamp", async () => {
  const { provideDropComments } = await stubDropComments()

  const row = (id, createdAt) => ({ id, createdAt, authorId: "ada", attachments: [], replies: [] })
  const tied = Array.from({ length: 200 }, (_, i) => String(100 + i))
  const rows = [row("hidden", 4), row("z", 1), ...tied.map((id) => row(id, 2)), { ...row("a", 1), editedAt: 3 }]
  const visible = ["a", ...tied.toReversed(), "z"]
  const scope = effectScope()
  const { comments } = scope.run(() =>
    provideDropComments({ source: () => rows, scope: () => visible, page: () => undefined }),
  )
  const { list } = comments.client.transport

  assert.deepEqual(await list({ status: "resolved" }), [])
  const first = await list({ limit: 200 })
  assert.equal(first.length, 200)
  const next = await list({ before: first.at(-1), limit: 1 })
  assert.equal(next.length, 1)
  const last = await list({ before: next.at(-1), limit: 200 })
  assert.deepEqual(
    [...first, ...next, ...last].map((thread) => thread.id),
    visible,
  )
  assert.deepEqual(await list({ before: last.at(-1), limit: 200 }), [])
  scope.stop()
})

test("useDropComments clears stashed upload files on validation failure, draft cancel, drop change, and dispose", async () => {
  const dropData = ref({ id: "drop-1", ancestors: [] })
  const added = []
  const missing = ref(["priority"])
  vi.stubGlobal("window", { innerWidth: 1200 })
  vi.stubGlobal("document", { querySelector: () => null, querySelectorAll: () => [] })
  const { provideDropComments } = await stubDropComments(dropData, {
    addComment: async (_place, body, attached) => {
      added.push(attached)
      return { value: { id: "c1", n: 1, createdAt: 1, authorId: "ada", body, attachments: [], replies: [] } }
    },
  })

  const scope = effectScope()
  const state = scope.run(() =>
    provideDropComments({
      source: () => [],
      page: () => undefined,
      fields: { missing, take: () => ({}) },
    }),
  )
  const file = new File(["png"], "shot.png", { type: "image/png" })

  // Failed create still consumes stashed files instead of leaving them orphaned.
  const rejectedKeys = await state.upload([file])
  await assert.rejects(() => state.comments.client.transport.create({ body: "Hi", attachments: rejectedKeys }))
  missing.value = []
  await state.comments.client.transport.create({ body: "Retry", attachments: rejectedKeys })
  assert.deepEqual(added.at(-1), [])

  // Cancelling a draft clears stashed files.
  state.comments.startDraft("page")
  const cancelledKeys = await state.upload([file])
  state.comments.cancelDraft()
  await nextTick()
  await state.comments.client.transport.create({ body: "After cancel", attachments: cancelledKeys })
  assert.deepEqual(added.at(-1), [])

  // Switching drops clears stashed files.
  const switchedKeys = await state.upload([file])
  dropData.value = { id: "drop-2", ancestors: [] }
  await nextTick()
  await state.comments.client.transport.create({ body: "After switch", attachments: switchedKeys })
  assert.deepEqual(added.at(-1), [])

  // Disposing the scope clears stashed files.
  const disposedKeys = await state.upload([file])
  scope.stop()
  await state.comments.client.transport.create({ body: "After dispose", attachments: disposedKeys })
  assert.deepEqual(added.at(-1), [])
})
