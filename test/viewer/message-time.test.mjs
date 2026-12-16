import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { createSSRApp, ref } from "vue"
import { provideRelativeNow } from "vite-hub/ui"
import { useRelativeNow } from "../../app/composables/usePreferences.ts"
import { messageTime } from "../../app/utils/format.ts"

const now = new Date(2026, 11, 3, 14, 30).getTime()
const minutes = (n) => now - n * 60_000

test("a question thread's message says how long ago for 50 minutes, then the clock time", () => {
  assert.equal(messageTime(now - 10_000, now), "just now")
  assert.equal(messageTime(minutes(5), now), "5 min. ago")
  assert.equal(messageTime(minutes(49), now), "49 min. ago")
  assert.equal(messageTime(minutes(51), now), "13:39")
  assert.equal(messageTime(new Date(2026, 11, 3, 0, 5).getTime(), now), "00:05")
  assert.equal(messageTime(new Date(2026, 11, 2, 22, 15).getTime(), now), "Yesterday, 22:15")
  assert.equal(messageTime(new Date(2026, 10, 28, 9, 0).getTime(), now), "Nov 28, 09:00")
  assert.equal(messageTime(new Date(2025, 10, 28, 9, 0).getTime(), now), "Nov 28, 2025, 09:00")
})

test("a message saved after the last tick of the shared clock still says just now", () => {
  assert.equal(messageTime(now + 20_000, now), "just now")
})

test("custom timestamps follow the clock that ViteHub provides for this app", () => {
  const app = createSSRApp({})
  const clock = ref(now)
  provideRelativeNow(clock, app)
  const shared = app.runWithContext(() => useRelativeNow())
  assert.equal(shared, clock)
  clock.value += 60_000
  assert.equal(messageTime(now, shared.value), "1 min. ago")
})
