import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, ref, watch } from "vue"
import { commentSubject, toThread } from "../../app/utils/comment-threads.ts"

afterEach(() => vi.unstubAllGlobals())

test("the viewer pages scoped threads past 200 even when the boundary shares a timestamp", async () => {
  vi.stubGlobal("createInjectionState", (setup) => [setup])
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("watch", watch)
  vi.stubGlobal("injectDrop", () => ({ drop: { data: ref({ id: "doc", ancestors: [] }) } }))
  vi.stubGlobal("useMe", () => ({ data: ref(null) }))
  vi.stubGlobal("commentSubject", commentSubject)
  vi.stubGlobal("toThread", toThread)
  const { provideDropComments } = await import("../../app/composables/useDropComments.ts")

  const row = (id, createdAt) => ({ id, createdAt, authorId: "ada", attachments: [], replies: [] })
  const tied = Array.from({ length: 200 }, (_, i) => String(100 + i))
  const rows = [row("hidden", 4), row("z", 1), ...tied.map((id) => row(id, 2)), { ...row("a", 1), editedAt: 3 }]
  const visible = ["a", ...tied.toReversed(), "z"]
  const { comments } = provideDropComments({ source: () => rows, scope: () => visible, page: () => undefined })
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
})
