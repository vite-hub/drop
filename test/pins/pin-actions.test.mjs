import assert from "node:assert/strict"
import { useEventBus } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, reactive, ref, toRaw, toRef } from "vue"
import { warmDrop } from "../../app/composables/useFolderReview"
import { deferDropRefresh } from "../../app/utils/drop-refresh"
import { keys } from "../../app/utils/keys"
import {
  clearPrefetched,
  invalidatePrefetchedDrop,
  prefetch,
  prefetchedDropKey,
  prefetchedOptions,
  prefetchedSession,
  readKept,
} from "../../app/utils/prefetched"

vi.stubGlobal("keys", keys)
const { useDropActions, useDropPin, usePinned } = await import("../../app/composables/useDrops")
vi.unstubAllGlobals()

afterEach(() => {
  clearPrefetched()
  vi.unstubAllGlobals()
})

function setup(data, fetch) {
  vi.stubGlobal("deferDropRefresh", deferDropRefresh)
  const state = new Map()
  const refresh = vi.fn()
  vi.stubGlobal("useNuxtApp", () => ({ payload: { data } }))
  vi.stubGlobal("useNuxtData", (key) => ({ data: toRef(data, key) }))
  vi.stubGlobal("useState", (key, init) => {
    if (!state.has(key)) state.set(key, ref(init()))
    return state.get(key)
  })
  vi.stubGlobal("keys", keys)
  vi.stubGlobal("invalidatePrefetchedDrop", invalidatePrefetchedDrop)
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("useEventBus", useEventBus)
  vi.stubGlobal("useNotify", () => ({ say: vi.fn(), done: vi.fn(), fail: vi.fn(), privateEmbeds: vi.fn() }))
  vi.stubGlobal("useConfirm", () => undefined)
  vi.stubGlobal("useRoute", () => ({ query: {} }))
  vi.stubGlobal("onMounted", () => {})
  vi.stubGlobal("useSiteDialog", () => undefined)
  vi.stubGlobal("effectScope", effectScope)
  vi.stubGlobal("refreshNuxtData", refresh)
  vi.stubGlobal("$fetch", fetch)
  return refresh
}

test("a held design keeps its document while metadata and folder lifetime change", async () => {
  const key = keys.drop("doc")
  const data = { [key]: { id: "doc", version: 1, title: "Before", content: "original", folderReview: { at: 1 } } }
  const folder = { id: "folder", title: "New folder" }
  const result = { id: "doc", title: "After", version: 2, content: "published", lifetime: "keep", expiresAt: null }
  const refresh = setup(data, async () => result)
  vi.stubGlobal("deferDropRefresh", (_, id) => id === "doc")
  const actions = useDropActions()
  Object.assign(result, { share: "public", shareReview: "pending" })
  await actions.setShare(data[key], "public")
  assert.equal(data[key].shareReview, "pending")
  await actions.rename(data[key], "After")
  assert.equal(data[key].title, "After")
  await actions.setLifetime(data[key], { lifetime: "keep" })
  assert.equal(data[key].expiresAt, null)
  Object.assign(result, { parentId: folder.id, ancestors: [folder], expiresAt: 123, shareReview: null })
  await actions.move(data[key], folder)
  assert.equal(data[key].folderReview, undefined)
  assert.equal(data[key].shareReview, null)
  assert.equal(data[key].parentId, folder.id)
  assert.deepEqual(data[key].ancestors, [folder])
  assert.equal(data[key].expiresAt, 123)
  Object.assign(result, { id: folder.id, expiresAt: 456 })
  await actions.setLifetime(folder, { renew: true }, "doc")
  assert.equal(data[key].expiresAt, 456)
  assert.equal(data[key].version, 1)
  assert.equal(data[key].content, "original")
  assert.ok(!refresh.mock.calls.flat(2).includes(key))
})

test("moving a card out of a folder signals the open Inbox to reload membership", async () => {
  const doc = { id: "doc", title: "Task", parentId: "folder" }
  setup({}, async () => ({ ...doc, parentId: null }))
  const refresh = vi.fn()
  const off = useEventBus("drop:moved").on(refresh)
  try {
    assert.equal(await useDropActions().move(doc, null), true)
    assert.equal(refresh.mock.calls.length, 1)
  } finally {
    off()
  }
})

test("sharing refreshes the open revision without replacing it with the latest summary", async () => {
  const doc = { id: "doc", version: 1, share: "private" }
  const key = keys.drop(doc.id, 1)
  const other = keys.drop("other", 1)
  const data = { [key]: doc, [other]: { id: "other" } }
  const refresh = setup(data, async () => ({ ...doc, version: 2, share: "public" }))
  assert.equal(await useDropActions().setShare(doc, "public"), true)
  assert.ok(refresh.mock.calls.flat(2).includes(key))
  assert.ok(!refresh.mock.calls.flat(2).includes(other))
  assert.equal(data[key].version, 1)
})

test("opening a warmed row after renaming shows the saved title", async () => {
  const doc = { id: "doc", link: "share", parentId: "folder", title: "Before" }
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith("/comments")) return []
    if (options?.method === "PATCH") doc.title = options.body.title
    return { ...doc }
  })
  setup({}, fetch)
  for (const [name, value] of Object.entries({ prefetch, prefetchedDropKey, prefetchedSession, toRaw }))
    vi.stubGlobal(name, value)

  warmDrop(doc)
  await new Promise(setImmediate)
  assert.equal(await useDropActions().rename(doc, "After"), true)
  warmDrop(doc)
  await new Promise(setImmediate)

  const viewer = prefetchedOptions(() => keys.drop(doc.id), undefined, prefetchedDropKey)
  const detail = viewer.getCachedData(keys.drop(doc.id), { isHydrating: false }, { cause: "initial" })
  assert.equal(detail?.title, "After")
})

test("pinning and unpinning preserve downloaded details and links for offline reopening", async () => {
  const doc = { id: "doc", link: "share", title: "Doc", pinned: false, body: "Downloaded text" }
  const link = { id: doc.id, link: doc.link, slug: "doc", version: 2, latest: 2 }
  const network = { onLine: true }
  setup({}, vi.fn())
  vi.stubGlobal("toRaw", toRaw)
  vi.stubGlobal("navigator", network)
  const detailKeys = [
    prefetchedDropKey(keys.drop(doc.id)),
    prefetchedDropKey(keys.drop(doc.id), "folder"),
    prefetchedDropKey(keys.drop(doc.id, 1)),
  ]
  const linkKey = keys.dropLink(doc.link)
  for (const key of detailKeys) await readKept(key, async () => doc)
  await readKept(linkKey, async () => link)
  await prefetch(detailKeys[0], async () => doc)

  const reload = async (key) => {
    const viewer = prefetchedOptions(() => key)
    const data = viewer.getCachedData(key, { isHydrating: false }, { cause: "initial" })
    return (
      data ??
      viewer.middleware[0](async () => Promise.reject(new Error("offline")), { signal: new AbortController().signal })
    )
  }
  const { setPinned } = useDropActions()
  for (const pinned of [true, false]) {
    network.onLine = true
    assert.equal(await setPinned(doc, pinned), true)
    network.onLine = false
    for (const key of detailKeys) assert.deepEqual(await reload(key), { ...doc, pinned })
    assert.deepEqual(await reload(linkKey), link)
  }
  assert.equal(doc.pinned, false)
  invalidatePrefetchedDrop(doc)
  for (const key of [...detailKeys, linkKey]) await assert.rejects(reload(key), /offline/)
})

test("card actions reflect confirmed writes through failed or stale list refreshes", async () => {
  const doc = { id: "doc" }
  const other = { id: "other", pinned: true }
  const data = reactive({ [keys.pinned]: [other] })
  const refresh = setup(data, vi.fn())
  vi.stubGlobal("useApi", (_, options) => options)
  const { onRequest, onResponse } = usePinned()
  const startRead = (signal) => {
    const options = { signal }
    onRequest({ options })
    return (list, ok = true) => {
      onResponse({ options, response: { ok } })
      if (ok && !signal?.aborted) data[keys.pinned] = list
    }
  }
  const pin = useDropPin(() => doc)
  const otherPin = useDropPin(() => ({ id: "other" }))
  const { setPinned } = useDropActions()
  refresh.mockImplementation(() => Promise.resolve())

  assert.equal(pin.value, false)
  const stalePinRead = startRead()
  await setPinned(doc, true)
  assert.equal(pin.value, true)
  assert.deepEqual(data[keys.pinned], [other])
  assert.equal(otherPin.value, true)
  const pinned = { ...doc, pinned: true }
  stalePinRead([other])
  startRead()([], false)
  const canceled = new AbortController()
  const canceledRead = startRead(canceled.signal)
  canceled.abort()
  canceledRead([other])
  assert.equal(pin.value, true)
  startRead()([other])
  assert.equal(pin.value, false)
  startRead()([pinned, other])
  assert.equal(pin.value, true)
  const pinnedCard = useDropPin(() => pinned)
  const staleUnpinRead = startRead()
  await setPinned(doc, false)
  staleUnpinRead([pinned, other])
  assert.equal(pin.value, false)
  assert.equal(pinnedCard.value, false)
  startRead()([pinned, other])
  assert.equal(pin.value, true)
  assert.equal(pinnedCard.value, true)
  startRead()([other])
  assert.equal(otherPin.value, true)
  assert.equal(pin.value, false)
})

test("confirmed pin and unpin update the current and archived viewers", async () => {
  const data = {
    [keys.drop("doc")]: { id: "doc", version: 2 },
    [keys.drop("doc", 1)]: { id: "doc", version: 1 },
    [keys.drop("other", 1)]: { id: "other", version: 1 },
  }
  const fetch = vi.fn()
  const refresh = setup(data, fetch)
  const { setPinned } = useDropActions()
  for (const pinned of [true, false]) {
    assert.equal(await setPinned(data[keys.drop("doc", 1)], pinned), true)
    assert.equal(data[keys.drop("doc")].pinned, pinned)
    assert.deepEqual(data[keys.drop("doc", 1)], { id: "doc", version: 1, pinned })
    assert.equal(data[keys.drop("other", 1)].pinned, undefined)
    assert.deepEqual(fetch.mock.lastCall, ["/api/drops/doc/pin", { method: pinned ? "PUT" : "DELETE" }])
    assert.deepEqual(refresh.mock.lastCall, [keys.pinned])
  }
})

test("same-drop writes cannot overlap across controls and a failure leaves other pins alone", async () => {
  const slow = Promise.withResolvers()
  const existing = { id: "existing", pinned: true }
  const other = { id: "other", pinned: true }
  const data = { [keys.pinned]: [existing], [keys.drop("doc")]: { id: "doc" } }
  const fetch = vi.fn().mockReturnValueOnce(slow.promise)
  const refresh = setup(data, fetch)
  refresh.mockImplementation(() => (data[keys.pinned] = [other, existing]))
  const doc = data[keys.drop("doc")]
  const inFlight = useDropActions().setPinned(doc, true)
  assert.equal(doc.pinned, undefined)
  assert.equal(await useDropActions().setPinned(doc, false), false)
  assert.equal(fetch.mock.calls.length, 1)
  assert.equal(await useDropActions().setPinned(other, true), true)
  slow.reject(new Error("Write rejected"))
  assert.equal(await inFlight, false)
  assert.deepEqual(data[keys.pinned], [other, existing])
  assert.equal(data[keys.drop("doc")].pinned, undefined)
  assert.equal(await useDropActions().setPinned(doc, true), true)
})
