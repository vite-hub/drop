import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, nextTick, ref, shallowRef } from "vue"
import { until } from "@vueuse/core"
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
  vi.stubGlobal("useInboxDelivery", () => ({ account: () => owner }))
  vi.stubGlobal("rememberInbox", remember)
  const { options } = useInboxCopy(() => key)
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
