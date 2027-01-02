import assert from "node:assert/strict"
import { useDebounceFn } from "@vueuse/core"
import { computed, effectScope, nextTick, ref, shallowRef, watch } from "vue"
import { afterEach, test, vi } from "vite-plus/test"
import { useAgentDraft } from "../../app/composables/useAgentDraft.ts"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const draftOf = (rev, base = 4) => ({
  rev,
  base,
  version: base + 1,
  updatedAt: rev,
  author: { name: "Ana", image: null },
  agent: { name: "Claude Code", image: null },
  content: `draft ${rev}`,
  html: `<p>draft ${rev}</p>`,
})

/** A Markdown doc at v4 whose latest room and GET .../draft the test drives. */
function setup({ kind = "markdown", answer } = {}) {
  vi.useFakeTimers()
  const drop = ref({ id: "doc", kind, version: 4 })
  const latest = ref({ version: 4, draft: false, rev: 0 })
  const busy = ref(false)
  const enabled = ref(true)
  const fetch = vi.fn(answer)
  for (const [key, value] of Object.entries({
    computed,
    ref,
    shallowRef,
    watch,
    useDebounceFn,
    useMounted: () => ref(true),
    reportClientError: vi.fn(),
    $fetch: fetch,
  }))
    vi.stubGlobal(key, value)
  const scope = effectScope()
  const draft = scope.run(() =>
    useAgentDraft(drop, { latest: () => latest.value, enabled: () => enabled.value, busy: () => busy.value }),
  )
  const settle = async () => {
    await nextTick()
    await vi.advanceTimersByTimeAsync(1500)
    await nextTick()
  }
  return { drop, latest, busy, enabled, fetch, draft, scope, settle }
}

test("the draft digest starts draft mode, each notice refetches once its writes settle, and older answers are dropped", async () => {
  const answers = []
  const { latest, fetch, draft, scope, settle } = setup({
    answer: () => new Promise((resolve) => answers.push(resolve)),
  })
  try {
    await settle()
    assert.equal(fetch.mock.calls.length, 0, "no draft, no fetch")
    latest.value = { version: 4, draft: true, rev: 0 }
    await settle()
    assert.deepEqual(fetch.mock.calls, [["/api/drops/doc/draft"]])
    answers.shift()(draftOf(1))
    await settle()
    assert.equal(draft.shown.value?.content, "draft 1")

    // Three writes inside the debounce make one fetch.
    for (const rev of [2, 3, 4]) {
      latest.value = { ...latest.value, rev }
      await nextTick()
      await vi.advanceTimersByTimeAsync(100)
    }
    await settle()
    assert.equal(fetch.mock.calls.length, 2)
    latest.value = { ...latest.value, rev: 5 }
    await settle()
    assert.equal(fetch.mock.calls.length, 3)
    // The answer to the later fetch lands first; the earlier one, with an older rev, changes nothing.
    answers.pop()(draftOf(5))
    answers.pop()(draftOf(4))
    await settle()
    assert.equal(draft.shown.value?.rev, 5)
  } finally {
    scope.stop()
  }
})

test("resync fetches the latest draft even without a new digest or notice", async () => {
  const { latest, draft, fetch, scope, settle } = setup()
  try {
    fetch.mockResolvedValue(draftOf(1))
    latest.value = { version: 4, draft: true, rev: 1 }
    await settle()
    assert.equal(draft.shown.value?.rev, 1)

    fetch.mockResolvedValue(draftOf(2))
    latest.value = { ...latest.value, resync: 1 }
    await settle()
    assert.equal(fetch.mock.calls.length, 2)
    assert.equal(draft.shown.value?.rev, 2)
  } finally {
    scope.stop()
  }
})

test("a busy reader keeps what they read until they finish, and a 404 ends draft mode", async () => {
  let next = draftOf(1)
  const { latest, busy, draft, scope, settle } = setup({
    answer: async () => {
      if (next) return next
      throw Object.assign(new Error("Not found"), { status: 404 })
    },
  })
  try {
    busy.value = true
    latest.value = { version: 4, draft: true, rev: 1 }
    await settle()
    assert.equal(draft.shown.value, null, "a draft doesn't start under a busy reader")
    busy.value = false
    await settle()
    assert.equal(draft.shown.value?.rev, 1)
    busy.value = true
    next = draftOf(2)
    latest.value = { ...latest.value, rev: 2 }
    await settle()
    assert.equal(draft.shown.value?.rev, 1, "the next write waits")
    busy.value = false
    await settle()
    assert.equal(draft.shown.value?.rev, 2)
    next = null
    latest.value = { ...latest.value, rev: 3 }
    await settle()
    assert.equal(draft.shown.value, null, "the room said draft, the server said none")
  } finally {
    scope.stop()
  }
})

test("a busy reader fetches only the last draft when free and skips drafts that ended", async () => {
  const { latest, busy, draft, fetch, scope, settle } = setup()
  try {
    fetch.mockResolvedValue(draftOf(3))
    busy.value = true
    for (const rev of [1, 2, 3]) {
      latest.value = { version: 4, draft: true, rev }
      await settle()
    }
    assert.equal(fetch.mock.calls.length, 0)
    busy.value = false
    await settle()
    assert.equal(fetch.mock.calls.length, 1)
    assert.equal(draft.shown.value?.rev, 3)

    busy.value = true
    latest.value = { ...latest.value, resync: 1 }
    await settle()
    latest.value = { version: 4, draft: false, rev: 0 }
    await settle()
    busy.value = false
    await settle()
    assert.equal(fetch.mock.calls.length, 1)
    assert.equal(draft.shown.value, null)
  } finally {
    scope.stop()
  }
})

test("Back shows the published version until the next one, and publishing swaps the draft for it in one step", async () => {
  let next = draftOf(1)
  const { drop, latest, fetch, draft, scope, settle } = setup({ answer: async () => next })
  try {
    latest.value = { version: 4, draft: true, rev: 1 }
    await settle()
    assert.equal(draft.shown.value?.rev, 1)
    draft.leave()
    assert.equal(draft.shown.value, null)
    latest.value = { ...latest.value, rev: 2 }
    await settle()
    assert.equal(fetch.mock.calls.length, 1, "no fetches after Back")

    // v5 publishes; the next draft, of v6, shows again.
    drop.value = { ...drop.value, version: 5 }
    next = draftOf(1, 5)
    latest.value = { version: 5, draft: true, rev: 1 }
    await settle()
    assert.equal(draft.shown.value?.version, 6)

    // v6 publishes: the room moves first, and the draft stays until the viewer has v6.
    latest.value = { version: 6, draft: false, rev: 0 }
    await settle()
    assert.equal(draft.shown.value?.version, 6, "no blink of v5 between the draft and v6")
    drop.value = { ...drop.value, version: 6 }
    assert.equal(draft.shown.value, null)
  } finally {
    scope.stop()
  }
})

test("an idle draft that goes away ends draft mode, and only a Markdown doc followed live takes one", async () => {
  const doc = setup({ answer: async () => draftOf(1) })
  try {
    doc.latest.value = { version: 4, draft: true, rev: 1 }
    await doc.settle()
    assert.equal(doc.draft.shown.value?.rev, 1)
    doc.latest.value = { version: 4, draft: false, rev: 0 }
    await doc.settle()
    assert.equal(doc.draft.shown.value, null)
    doc.enabled.value = false
    doc.latest.value = { version: 4, draft: true, rev: 1 }
    await doc.settle()
    assert.equal(doc.fetch.mock.calls.length, 1, "a reader on an older version or in the editor fetches nothing")
  } finally {
    doc.scope.stop()
    vi.unstubAllGlobals()
  }
  const page = setup({ kind: "html", answer: async () => draftOf(1) })
  try {
    page.latest.value = { version: 4, draft: true, rev: 1 }
    await page.settle()
    assert.equal(page.fetch.mock.calls.length, 0)
  } finally {
    page.scope.stop()
  }
})
