import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, nextTick, ref, shallowRef } from "vue"
import { until, useTimeoutFn } from "@vueuse/core"
import { useInboxCopy } from "../../app/composables/useInboxCopy.ts"
import { useInboxSwipe } from "../../app/composables/useInboxSwipe.ts"
import { inboxQuery } from "../../app/utils/inbox.ts"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test.each([-1, 1])(
  "the opaque track stays over the destination until the requested version paints (%i)",
  async (by) => {
    vi.useFakeTimers()
    const el = { clientWidth: 400, style: {} }
    for (const [name, value] of Object.entries({
      computed,
      nextTick,
      ref,
      shallowRef,
      until,
      inboxQuery,
      useTemplateRef: () => ({ value: el }),
    }))
      vi.stubGlobal(name, value)
    const pair = {
      before: { id: "a", kind: "message" },
      after: { id: "c", kind: "review", drop: { id: "doc", url: "/doc?v=2" } },
    }
    const current = ref("b")
    const goal = by < 0 ? pair.before : pair.after
    const swipe = useInboxSwipe(
      () => pair,
      () => current.value,
      () => false,
      async () => {
        current.value = goal.id
        return true
      },
    )
    swipe.drag(-by * 200)
    assert.equal(el.style.transform, `translate3d(${-by * 200}px,0,0)`)
    const finished = swipe.finish(by)
    assert.match(el.style.transition, /90ms/)
    await vi.advanceTimersByTimeAsync(100)
    swipe.painted(by === 1 ? "doc" : "b", 1)
    await nextTick()
    assert.equal(el.style.transform, `translate3d(${-by * 400}px,0,0)`)
    assert.equal(el.style.opacity, undefined)
    swipe.painted(by === 1 ? "doc" : goal.id, 2)
    await finished
    assert.equal(el.style.transform, "")
  },
)

test("overlapping Inbox reads keep their original folder and never save across accounts", () => {
  let owner = "one"
  let key = "inbox:folder-a"
  const remember = vi.fn()
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("useTimeoutFn", useTimeoutFn)
  vi.stubGlobal("useInboxDelivery", () => ({ account: () => owner }))
  vi.stubGlobal("rememberInbox", remember)
  const { options } = useInboxCopy(
    () => key,
    () => undefined,
  )
  const first = { options: {}, response: { ok: true, _data: "a" } }
  const second = { options: {}, response: { ok: true, _data: "b" } }
  options.onRequest(first)
  key = "inbox:folder-b"
  options.onRequest(second)
  options.onResponse(first)
  owner = "two"
  options.onResponse(second)
  assert.deepEqual(remember.mock.calls, [["one", "inbox:folder-a", first.response, "a"]])
})

function inboxCopy({ saved = { at: 5, value: "saved" }, key = () => "inbox" } = {}) {
  const show = vi.fn()
  const savedInbox = vi.fn(async (_owner, _key, error) => (error?.status === 401 ? undefined : saved))
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("useTimeoutFn", useTimeoutFn)
  vi.stubGlobal("useInboxDelivery", () => ({ account: () => "one" }))
  vi.stubGlobal("prefetchedSession", () => () => true)
  vi.stubGlobal("savedInbox", savedInbox)
  const { options, at } = useInboxCopy(key, show)
  const read = (next) => options.middleware[0](next, { signal: new AbortController().signal })
  return { at, read, show }
}

test("a request that never answers shows the saved rows at once and then says how old they are", async () => {
  vi.useFakeTimers()
  const { at, read, show } = inboxCopy()
  void read(() => new Promise(() => {}))
  await vi.advanceTimersByTimeAsync(0)
  assert.deepEqual(show.mock.calls, [["saved"]])
  assert.equal(at.value, undefined)
  await vi.advanceTimersByTimeAsync(3000)
  assert.equal(at.value, 5)
})

test("the server's answer replaces the saved rows, and a later refresh keeps them on screen", async () => {
  vi.useFakeTimers()
  const { at, read, show } = inboxCopy()
  let answer
  const first = read(() => new Promise((resolve) => (answer = resolve)))
  await vi.advanceTimersByTimeAsync(3000)
  answer("live")
  assert.equal(await first, "live")
  assert.equal(at.value, undefined)
  void read(() => new Promise(() => {}))
  await vi.advanceTimersByTimeAsync(0)
  assert.equal(show.mock.calls.length, 1)
})

test("another folder shows its own saved rows while its request hangs", async () => {
  let key = "inbox"
  const { read, show } = inboxCopy({ key: () => key })
  await read(async () => "live")
  key = "inbox:folder"
  void read(() => new Promise(() => {}))
  await vi.waitFor(() => assert.equal(show.mock.calls.length, 1))
})

test("a refusal is never answered with the saved rows", async () => {
  const { at, read } = inboxCopy()
  await assert.rejects(
    read(async () => {
      throw Object.assign(new Error("refused"), { status: 401 })
    }),
  )
  assert.equal(at.value, undefined)
})

test("a server error keeps the saved copy, and a refusal clears it", async () => {
  const clear = vi.fn(async () => undefined)
  vi.resetModules()
  vi.doMock("../../app/lib/inbox-storage.client.ts", () => ({
    inboxCache: () => ({ get: async () => "saved", clear }),
    rememberOwner: () => undefined,
  }))
  const { savedInbox } = await import("../../app/utils/inbox-offline.ts")
  const failed = (status) => savedInbox("one", "inbox", Object.assign(new Error("failed"), { status }))
  assert.equal(await failed(503), "saved")
  assert.equal(await failed(400), undefined)
  assert.equal(clear.mock.calls.length, 0)
  for (const status of [401, 403, 404, 410]) assert.equal(await failed(status), undefined)
  assert.equal(clear.mock.calls.length, 4)
})
