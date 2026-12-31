import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { computed, ref } from "vue"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { dayGroup } from "../../app/utils/day-groups.ts"

// Node reads TZ again whenever it's assigned, so these days are Madrid's, with their daylight-saving changes.
let zone
beforeEach(() => {
  zone = process.env.TZ
  process.env.TZ = "Europe/Madrid"
})
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const local = (text) => new Date(text).getTime()

test("Yesterday starts at the previous midnight on the 25-hour day clocks go back", () => {
  const now = local("2026-10-26T10:00:00")
  assert.equal(dayGroup(local("2026-10-25T00:30:00"), now), "Yesterday")
  assert.equal(dayGroup(local("2026-10-24T23:30:00"), now), "This week")
})

test("Yesterday starts at the previous midnight on the 23-hour day clocks go forward", () => {
  const now = local("2026-03-30T10:00:00")
  assert.equal(dayGroup(local("2026-03-29T00:30:00"), now), "Yesterday")
  assert.equal(dayGroup(local("2026-03-28T23:30:00"), now), "This week")
})

test("This week holds the six days before today, then a drop goes under its month", () => {
  const now = local("2026-11-04T10:00:00")
  assert.equal(dayGroup(local("2026-11-04T00:00:00"), now), "Today")
  assert.equal(dayGroup(local("2026-10-29T00:00:00"), now), "This week")
  assert.equal(dayGroup(local("2026-10-28T23:59:00"), now), "October 2026")
})

test("before hydration the days are UTC's, so the server and the first render agree", () => {
  const now = Date.UTC(2026, 9, 26, 10)
  assert.equal(dayGroup(Date.UTC(2026, 9, 25, 0, 30), now, "UTC"), "Yesterday")
  assert.equal(dayGroup(Date.UTC(2026, 9, 24, 23, 30), now, "UTC"), "This week")
})

test("the dashboard keeps its groups between clock ticks and regroups at local midnight", () => {
  const page = readFileSync(new URL("../../app/pages/drops/index.vue", import.meta.url), "utf8")
  const source = page.slice(page.indexOf("const now = useRelativeNow()"), page.indexOf("const order = computed"))
  const now = ref(local("2026-10-25T23:59:00"))
  const mounted = ref(false)
  const drop = { updatedAt: now.value }
  const bindings = {
    computed,
    dayGroup,
    useRelativeNow: () => now,
    useMounted: () => mounted,
    visible: ref([drop]),
    shown: ref(24),
    current: ref("all"),
    place: ref("all"),
  }
  const groups = new Function(...Object.keys(bindings), stripTypeScriptTypes(source) + "\nreturn groups")(
    ...Object.values(bindings),
  )
  assert.equal(groups.value[0].label, "Today")
  mounted.value = true
  const initial = groups.value
  now.value += 30_000
  assert.equal(groups.value, initial)
  now.value += 30_000
  assert.equal(groups.value[0].label, "Yesterday")
})

test("historical rows share a formatter and follow the local month after a time zone change", () => {
  const formatRow = vi.spyOn(Date.prototype, "toLocaleDateString")
  const now = Date.UTC(2026, 11, 27)
  const summer = Date.UTC(2026, 5, 30, 22, 30)
  const winter = Date.UTC(2026, 0, 31, 22, 30)
  assert.equal(dayGroup(summer, now, "UTC"), "June 2026")
  assert.equal(dayGroup(summer, now), "July 2026")
  assert.equal(dayGroup(winter, now), "January 2026")
  process.env.TZ = "America/New_York"
  assert.equal(dayGroup(summer, now), "June 2026")
  assert.equal(dayGroup(Date.UTC(2026, 0, 1, 2), now), "December 2025")
  assert.equal(formatRow.mock.calls.length, 0)
})
