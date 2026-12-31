import assert from "node:assert/strict"
import { useTimeoutFn } from "@vueuse/core"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, toValue, watch } from "vue"
import { afterEach, test, vi } from "vite-plus/test"
import { useLatestVersion } from "../../app/composables/useLatestVersion.ts"

const { room } = vi.hoisted(() => ({ room: { latest: null } }))
vi.mock("../../app/composables/latest-room.ts", () => ({ useLatestRoom: () => room.latest }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(say, refresh, fetchLink) {
  const mounted = ref(false)
  room.latest = ref({ version: 0, draft: false, rev: 0 })
  for (const [key, value] of Object.entries({
    computed,
    effectScope,
    onScopeDispose,
    shallowRef,
    toValue,
    watch,
    useTimeoutFn,
    keys: { comments: (id) => "comments:" + id, drop: (id) => id, dropLink: (id) => id },
    useMe: () => ({ data: ref({ name: "Ana" }) }),
    useMounted: () => mounted,
    useNotify: () => ({ say }),
    useRuntimeConfig: () => ({ public: { realtime: true } }),
    refreshNuxtData: refresh,
    $fetch: fetchLink,
  }))
    vi.stubGlobal(key, value)

  return mounted
}

test("more typing in a version refreshes silently after the reader finishes commenting", async () => {
  const say = vi.fn()
  const refresh = vi.fn()
  const fetchLink = vi.fn()
  const mounted = setup(say, refresh, fetchLink)
  const scope = effectScope()
  const busy = ref(true)
  const drop = ref({ id: "doc", link: "doc", version: 2, updatedAt: 100 })
  try {
    scope.run(() => useLatestVersion(drop, { enabled: true, busy: () => busy.value }))
    mounted.value = true
    await nextTick()
    await vi.dynamicImportSettled()
    room.latest.value = { version: 2, draft: false, rev: 0, updatedAt: 200 }
    await nextTick()
    assert.equal(refresh.mock.calls.length, 0)
    busy.value = false
    await nextTick()
    assert.equal(refresh.mock.calls.length, 1)
    assert.ok(refresh.mock.calls[0][0].includes("comments:doc"))
    drop.value.updatedAt = 200
    room.latest.value = { ...room.latest.value, updatedAt: 199 }
    await nextTick()
    assert.equal(refresh.mock.calls.length, 1)
    room.latest.value = { ...room.latest.value, updatedAt: 300 }
    await nextTick()
    assert.equal(refresh.mock.calls.length, 2)
    assert.equal(say.mock.calls.length, 0)
    assert.equal(fetchLink.mock.calls.length, 0)
  } finally {
    scope.stop()
  }
})

test.each([
  { waiting: false, mine: false, actorName: "Ana" },
  { waiting: true, mine: false, actorName: "Ana" },
  { waiting: false, mine: true, actorName: "Executor" },
  { waiting: true, mine: true, actorName: "Executor" },
  { waiting: true, mine: true, actorName: "Executor", lasting: true },
  { waiting: false, mine: true, actorName: "Executor", lasting: true },
  { waiting: true, mine: false, actorName: "Ana", lagging: true },
  { waiting: true, mine: true, actorName: "Executor", lagging: true },
  { waiting: true, mine: false, actorName: "Ana", lagging: true, disposed: true },
])(
  "publish notice ($waiting busy, $mine own, $lagging lagging, $disposed disposed, $lasting lasting)",
  async ({ waiting, mine, actorName, lagging, disposed, lasting }) => {
    const say = vi.fn()
    const onSeeChanges = vi.fn()
    const drop = ref({ id: "doc", link: "doc", version: 1, versions: [] })
    const refresh = vi.fn(async () => {
      drop.value = { ...drop.value, version: 2, versions: [{ version: 2, actorName }] }
    })
    const fetchLink = vi.fn(async () => ({ latest: 2, latestMine: mine }))
    if (lagging) fetchLink.mockResolvedValueOnce({ latest: 1, latestMine: !mine })
    const mounted = setup(say, refresh, fetchLink)
    const scope = effectScope()
    try {
      scope.run(() =>
        useLatestVersion(drop, { enabled: true, busy: () => waiting, lasting: () => lasting, onSeeChanges }),
      )
      mounted.value = true
      await nextTick()
      await vi.dynamicImportSettled()
      vi.useFakeTimers()
      room.latest.value = { version: 2, draft: false, rev: 0 }
      await nextTick()
      await vi.advanceTimersByTimeAsync(0)
      if (lagging) {
        assert.equal(say.mock.calls.length, 0)
        assert.equal(fetchLink.mock.calls.length, 1)
        if (disposed) {
          scope.stop()
          assert.equal(vi.getTimerCount(), 0)
          return
        }
        await vi.advanceTimersToNextTimerAsync()
        assert.equal(fetchLink.mock.calls.length, 2)
      }

      assert.equal(refresh.mock.calls.length, waiting ? 0 : 1)
      if (!waiting) assert.ok(refresh.mock.calls[0][0].includes("comments:doc"))
      const told = !mine || (waiting && lasting)
      assert.equal(say.mock.calls.length, told ? 1 : 0)
      if (told) {
        const [[message, options]] = say.mock.calls
        assert.equal(message, "v2 published")
        assert.equal(options.action.label, "See changes")
        options.action.onClick()
        await vi.waitFor(() => assert.deepEqual(onSeeChanges.mock.calls, [[2]]))
        assert.equal(drop.value.version, 2)
      }
    } finally {
      scope.stop()
    }
  },
)

test("a newer publication cancels the link check that would hold it up", async () => {
  const say = vi.fn()
  const drop = ref({ id: "doc", link: "doc", version: 1 })
  const refresh = vi.fn(async () => {
    drop.value.version = 3
  })
  const fetchLink = vi.fn(async () => ({ latest: 3 }))
  fetchLink.mockImplementationOnce(
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal.addEventListener("abort", () => reject(options.signal.reason))
      }),
  )
  const mounted = setup(say, refresh, fetchLink)
  const scope = effectScope()
  try {
    scope.run(() => useLatestVersion(drop, { enabled: true, busy: () => false }))
    mounted.value = true
    await nextTick()
    await vi.dynamicImportSettled()
    room.latest.value = { version: 2 }
    await nextTick()
    room.latest.value = { version: 3 }
    await nextTick()
    assert.equal(fetchLink.mock.calls[0][1]?.signal.aborted, true)
    await vi.waitFor(() => assert.equal(say.mock.calls.length, 1))
    assert.equal(say.mock.calls[0][0], "v3 published")
    assert.equal(refresh.mock.calls.length, 1)
  } finally {
    scope.stop()
  }
})
