import assert from "node:assert/strict"
import { createEventHook } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { effectScope, nextTick, ref, shallowRef, watch } from "vue"
import { useInboxDelivery } from "../../app/composables/useInboxDelivery.ts"
import { deferDropRefresh, dropRefreshGuards } from "../../app/utils/drop-refresh.ts"

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const entries = shallowRef([])
  const fetch = vi.fn(async () => ({}))
  const refreshNuxtData = vi.fn(async () => {})
  const app = { runWithContext: (run) => run() }
  let queue
  for (const [name, value] of Object.entries({
    deferDropRefresh,
    dropRefreshGuards,
    createEventHook,
    effectScope,
    shallowRef,
    watch,
    refreshNuxtData,
    $fetch: fetch,
    keys: { me: "me", drop: (id, v) => `drop:${id}:${v ?? ""}` },
    invalidatePrefetchedDrop: vi.fn(),
    useNuxtApp: () => app,
    useNuxtData: () => ({ data: ref({ id: "ada" }) }),
    useDelivery: (options) => {
      queue = options
      return { entries, dismiss: vi.fn() }
    },
  }))
    vi.stubGlobal(name, value)
  const delivery = useInboxDelivery()
  return { delivery, entries, fetch, queue, refreshNuxtData }
}

test("a Done row stays hidden until each open list, with its older pages, has reloaded", async () => {
  const { delivery, entries, queue } = setup()
  let finish
  const load = vi.fn(() => new Promise((resolve) => (finish = resolve)))
  delivery.lists.set(() => "inbox", load)
  delivery.lists.set(() => "inbox", load)
  const input = { kind: "read", body: { ids: ["a"], done: true } }
  entries.value = [{ id: "1", input }]
  entries.value = []
  queue.onSent("1")
  assert.equal(load.mock.calls.length, 1)
  assert.deepEqual(delivery.settling.value, [input])
  finish()
  await vi.waitFor(() => assert.deepEqual(delivery.settling.value, []))
})

test("a sent Done row stays hidden between leaving the queue and the lists reloading", async () => {
  const { delivery, entries, queue } = setup()
  let finish
  delivery.lists.set(
    () => "inbox",
    () => new Promise((resolve) => (finish = resolve)),
  )
  const input = { kind: "read", body: { ids: ["a"], done: true } }
  entries.value = [{ id: "1", input }]
  assert.deepEqual(await queue.send({ id: "1", account: "ada", input }), { sent: true })
  assert.deepEqual(delivery.settling.value, [input])
  entries.value = []
  queue.onSent("1")
  assert.deepEqual(delivery.settling.value, [input])
  finish()
  await vi.waitFor(() => assert.deepEqual(delivery.settling.value, []))
})

test("marking a row read doesn't reload the lists", async () => {
  const { delivery, entries, queue, refreshNuxtData } = setup()
  const load = vi.fn(async () => {})
  delivery.lists.set(() => "inbox", load)
  entries.value = [{ id: "1", input: { kind: "read", body: { ids: ["a"] } } }]
  queue.onSent("1")
  await nextTick()
  assert.equal(load.mock.calls.length, 0)
  assert.equal(refreshNuxtData.mock.calls.length, 0)
})

test("a cleared answer is delivered as a delete for the account that cleared it", async () => {
  const { fetch, queue } = setup()
  const input = { kind: "decision", dropId: "doc", v: 2, revision: 5, question: "q1", answer: null }
  assert.deepEqual(await queue.send({ id: "key", account: "ada", input }), { sent: true })
  const [url, options] = fetch.mock.calls[0]
  assert.equal(url, "/api/drops/doc/decision")
  assert.equal(options.method, "DELETE")
  assert.deepEqual(options.query, { v: 2, revision: 5, question: "q1" })
  assert.deepEqual(options.headers, { "idempotency-key": "key", "x-drop-account": "ada" })
})

test("a delivered decision refreshes only the pinned version while the viewer holds the latest", () => {
  const { delivery, entries, queue, refreshNuxtData } = setup()
  const defer = (id) => id === "doc"
  const reconcile = vi.fn()
  delivery.onHeldDecision(reconcile)
  delivery.deferLatest.add(defer)
  const input = { kind: "decision", dropId: "doc", v: 2, question: "q1", answer: null }
  entries.value = [{ id: "1", input }]
  queue.onSent("1")
  assert.deepEqual(refreshNuxtData.mock.calls, [[["drop:doc:2"]]])
  assert.deepEqual(reconcile.mock.calls, [[input]])
  delivery.deferLatest.delete(defer)
  entries.value = [{ id: "2", input }]
  queue.onSent("2")
  assert.deepEqual(refreshNuxtData.mock.calls[1], [["drop:doc:", "drop:doc:2"]])
})
