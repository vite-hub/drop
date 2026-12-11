import assert from "node:assert/strict"
import { useIntervalFn, useNow } from "@vueuse/core"
import { effectScope, nextTick, ref, watch } from "vue"
import { afterEach, test, vi } from "vite-plus/test"
import { useIdleClock } from "../../app/composables/useIdleClock.ts"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test("the clock stays still while nothing is pending and ticks again, at once, when something is", async () => {
  vi.stubGlobal("useNow", useNow)
  vi.stubGlobal("useIntervalFn", useIntervalFn)
  vi.stubGlobal("watch", watch)
  vi.useFakeTimers({ now: 1_000 })
  const pending = ref(false)
  const scope = effectScope()
  const now = scope.run(() => useIdleClock(() => pending.value))

  vi.advanceTimersByTime(5_000)
  assert.equal(now.value.getTime(), 1_000, "no tick while idle")
  assert.equal(vi.getTimerCount(), 0, "no interval is armed while idle")

  pending.value = true
  await nextTick()
  assert.equal(now.value.getTime(), 6_000, "reads the time at once on resume")
  assert.equal(vi.getTimerCount(), 1)
  vi.advanceTimersByTime(3_000)
  assert.equal(now.value.getTime(), 9_000)

  pending.value = false
  await nextTick()
  assert.equal(vi.getTimerCount(), 0, "paused again once nothing is pending")
  scope.stop()
})
