import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, ref, shallowRef, watch } from "vue"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const item = (n, extra = {}) => ({
  id: `m:${String(n).padStart(3, "0")}`,
  kind: "message",
  createdAt: 1000 - n,
  read: false,
  author: { id: "ada", name: "Ada" },
  body: `body ${n}`,
  subject: `subject ${n}`,
  ...extra,
})

function server(count, size = 3) {
  const state = { rows: Array.from({ length: count }, (_, index) => item(index)), calls: [], fail: new Set() }
  state.answer = (cursor) => {
    state.calls.push(cursor ?? "first")
    if (state.fail.has(cursor)) throw new Error("offline")
    const start = cursor ? state.rows.findIndex((row) => row.id === cursor) + 1 : 0
    const items = state.rows.slice(start, start + size)
    const last = items.at(-1)
    return {
      items,
      following: [],
      followedFolders: [],
      ...(last && state.rows.indexOf(last) + 1 < state.rows.length ? { next: last.id } : {}),
    }
  }
  return state
}

async function setup(backend, { view = "pending" } = {}) {
  const folder = ref()
  const key = ref("inbox")
  const account = ref("ada")
  const states = {}
  const notices = []
  const holds = new Map()
  const hold = (cursor) => {
    let release
    holds.set(cursor, new Promise((resolve) => (release = resolve)))
    return release
  }
  const silent = new Set()
  const timeoutSignal = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeoutSignal(1))
  const fetchPage = vi.fn(async (_url, { query, timeout, signal }) => {
    if (silent.has(query.cursor ?? "first")) {
      await new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true })
        if (typeof timeout === "number") setTimeout(() => reject(new Error("timeout")), 0)
      })
    }
    await holds.get(query.cursor)
    return backend.answer(query.cursor)
  })
  vi.stubGlobal("$fetch", fetchPage)
  vi.stubGlobal("keys", { inbox: "inbox", inboxDone: "inbox-done" })
  vi.stubGlobal("useInboxDelivery", () => ({
    entries: ref([]),
    settling: ref([]),
    lists: new Map(),
    account: () => account.value,
    enqueue: vi.fn(),
  }))
  vi.stubGlobal("useNotify", () => ({ fail: (message) => notices.push(message) }))
  vi.stubGlobal("useMe", () => ({ data: ref({ id: "ada" }) }))
  vi.stubGlobal("useTimeoutFn", () => ({ start: vi.fn(), stop: vi.fn() }))
  vi.stubGlobal("prefetchedSession", () => () => true)
  const { useInboxCopy } = await import("../../app/composables/useInboxCopy.ts")
  vi.stubGlobal("useInboxCopy", useInboxCopy)
  vi.stubGlobal("useState", (name, init) => (states[name] ??= ref(init())))
  vi.stubGlobal("rememberInbox", vi.fn())
  vi.stubGlobal(
    "savedInbox",
    vi.fn(async () => undefined),
  )
  vi.stubGlobal("inboxGroups", () => [])
  vi.stubGlobal("inboxThread", () => [])
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("useApi", (_url, options) => {
    const data = shallowRef(options.default())
    const error = ref()
    const status = ref("idle")
    return {
      data,
      error,
      status,
      async refresh() {
        error.value = undefined
        try {
          const signal = new AbortController().signal
          const request = { signal }
          options.onRequest({ options: request })
          data.value = await options.middleware[0](
            () => fetchPage("/api/inbox", { query: {}, signal: request.signal }),
            { signal },
          )
        } catch (thrown) {
          data.value = options.default()
          error.value = thrown
        }
      },
    }
  })
  const { useInbox } = await import("../../app/composables/useInbox.ts")
  const list = useInbox(view, () => folder.value)
  return { account, folder, hold, key, list, notices, fetchPage, silent }
}

const ids = (list) => list.items.value.map((entry) => entry.id)
const load = async (backend, list, pages) => {
  await list.refresh()
  for (let index = 1; index < pages; index++) await list.more()
  backend.calls.length = 0
}

test("a refresh keeps every loaded row on screen and swaps the new pages in once", async () => {
  const backend = server(12)
  const { list } = await setup(backend)
  await load(backend, list, 4)
  assert.equal(ids(list).length, 12)
  const seen = []
  watch(
    () => ids(list).length,
    (length) => seen.push(length),
    { flush: "sync" },
  )
  await list.refresh()
  assert.deepEqual(backend.calls, ["first", "m:002", "m:005", "m:008"])
  assert.ok(
    seen.every((length) => length === 12),
    `row count dipped: ${seen}`,
  )
  assert.equal(list.next.value, undefined)
  assert.equal(list.loadingMore.value, false)
})

test("a refresh reloads one page when only one is loaded", async () => {
  const backend = server(12)
  const { list } = await setup(backend)
  await list.refresh()
  backend.calls.length = 0
  await list.refresh()
  assert.deepEqual(backend.calls, ["first"])
  assert.equal(list.next.value, "m:002")
})

test("an item changed or deleted on an older page shows its new state after the refresh", async () => {
  const backend = server(12)
  const { list } = await setup(backend)
  await load(backend, list, 4)
  backend.rows[7] = { ...backend.rows[7], read: true, body: "edited" }
  backend.rows.splice(4, 1)
  await list.refresh()
  const row = list.items.value.find((entry) => entry.id === "m:007")
  assert.equal(row.read, true)
  assert.equal(row.body, "edited")
  assert.ok(!ids(list).includes("m:004"))
  assert.equal(ids(list).length, 11)
})

test("an item that moves from an older page to the first page appears once", async () => {
  const backend = server(12)
  const { list } = await setup(backend)
  await load(backend, list, 4)
  const [moved] = backend.rows.splice(9, 1)
  backend.rows.unshift(moved)
  await list.refresh()
  assert.deepEqual(ids(list).slice(0, 2), [moved.id, "m:000"])
  assert.equal(new Set(ids(list)).size, ids(list).length)
  assert.equal(ids(list).length, 12)
})

test("a page that fails midway keeps the pages before it and lets the next page load from there", async () => {
  const backend = server(12)
  const { list, notices } = await setup(backend)
  await load(backend, list, 4)
  backend.fail.add("m:005")
  await list.refresh()
  assert.deepEqual(notices, ["Couldn't load more"])
  assert.equal(ids(list).length, 6)
  assert.equal(list.next.value, "m:005")
  assert.equal(list.loadingMore.value, false)
  backend.fail.clear()
  await list.more()
  assert.equal(ids(list).length, 9)
})

test("a refresh that finds the first page failing leaves the loaded rows alone", async () => {
  const backend = server(12)
  const { list } = await setup(backend)
  await load(backend, list, 3)
  backend.fail.add(undefined)
  await list.refresh()
  assert.equal(ids(list).length, 9)
})

test("an account switch midway stops the refresh and keeps what was loaded", async () => {
  const backend = server(12)
  const { account, hold, list } = await setup(backend)
  await load(backend, list, 4)
  const release = hold("m:005")
  const running = list.refresh()
  await vi.waitFor(() => assert.deepEqual(backend.calls, ["first", "m:002"]))
  account.value = "bob"
  release()
  await running
  assert.deepEqual(backend.calls, ["first", "m:002", "m:005"])
  assert.equal(ids(list).length, 12)
  assert.equal(list.loadingMore.value, false)
})

test("a folder change midway stops the refresh and keeps the pages fetched so far for the folder it started in", async () => {
  const backend = server(12)
  const { folder, hold, list } = await setup(backend)
  await load(backend, list, 4)
  const release = hold("m:005")
  const running = list.refresh()
  await vi.waitFor(() => assert.deepEqual(backend.calls, ["first", "m:002"]))
  folder.value = "docs"
  release()
  await running
  assert.deepEqual(backend.calls, ["first", "m:002", "m:005"])
  assert.equal(ids(list).length, 3)
  folder.value = undefined
  assert.equal(ids(list).length, 9)
  assert.equal(list.next.value, "m:008")
  assert.equal(list.loadingMore.value, false)
})

test("a refresh asked for midway waits for the running one and then loads again", async () => {
  const backend = server(12)
  const { hold, list } = await setup(backend)
  await load(backend, list, 4)
  const release = hold("m:002")
  const first = list.refresh()
  await vi.waitFor(() => assert.deepEqual(backend.calls, ["first"]))
  const second = list.refresh()
  release()
  await Promise.all([first, second])
  assert.deepEqual(backend.calls, ["first", "m:002", "m:005", "m:008", "first", "m:002", "m:005", "m:008"])
  assert.equal(ids(list).length, 12)
  assert.equal(new Set(ids(list)).size, 12)
  assert.equal(list.loadingMore.value, false)
})

test("a refresh that was asked for midway resolves only once the newest data is shown, so a done item stays hidden", async () => {
  const backend = server(12)
  const { hold, list } = await setup(backend)
  await load(backend, list, 4)
  const release = hold("m:002")
  const first = list.refresh()
  await vi.waitFor(() => assert.deepEqual(backend.calls, ["first"]))
  backend.rows.splice(4, 1)
  const second = list.refresh()
  release()
  await first
  assert.ok(!ids(list).includes("m:004"))
  await second
})

test("a row marked read while a refresh runs stays read after the swap", async () => {
  const backend = server(12)
  const { hold, list } = await setup(backend)
  await load(backend, list, 4)
  const release = hold("m:005")
  const running = list.refresh()
  await vi.waitFor(() => assert.deepEqual(backend.calls, ["first", "m:002"]))
  await list.markRead([list.items.value.find((entry) => entry.id === "m:004")])
  release()
  await running
  assert.equal(list.items.value.find((entry) => entry.id === "m:004").read, true)
  assert.equal(list.items.value.filter((entry) => entry.read).length, 1)
})

test("show older is not stuck loading when a refresh asked for midway fails on its first page", async () => {
  const backend = server(12)
  const { hold, list } = await setup(backend)
  await load(backend, list, 4)
  const release = hold("m:002")
  const first = list.refresh()
  await vi.waitFor(() => assert.deepEqual(backend.calls, ["first"]))
  backend.fail.add(undefined)
  const second = list.refresh()
  release()
  await Promise.all([first, second])
  assert.equal(list.loadingMore.value, false)
})

test("a first page that never answers times out, the loaded rows stay and the refresh asked for meanwhile runs", async () => {
  const backend = server(12)
  const { list, silent } = await setup(backend)
  await load(backend, list, 4)
  silent.add("first")
  const first = list.refresh()
  const second = list.refresh()
  assert.equal(ids(list).length, 12)
  silent.delete("first")
  await Promise.all([first, second])
  assert.deepEqual(backend.calls, ["first", "m:002", "m:005", "m:008"])
  assert.equal(ids(list).length, 12)
  assert.equal(list.loadingMore.value, false)
})

test("a first page that keeps timing out leaves the loaded rows and lets the next refresh start", async () => {
  const backend = server(12)
  const { list, silent } = await setup(backend)
  await load(backend, list, 4)
  silent.add("first")
  await list.refresh()
  assert.equal(ids(list).length, 12)
  silent.clear()
  await list.refresh()
  assert.deepEqual(backend.calls, ["first", "m:002", "m:005", "m:008"])
})

test("an older page that never answers times out, keeps the pages before it and frees show older", async () => {
  const backend = server(12)
  const { list, notices, silent } = await setup(backend)
  await load(backend, list, 4)
  silent.add("m:005")
  const first = list.refresh()
  const second = list.refresh()
  await Promise.all([first, second])
  assert.deepEqual(notices, ["Couldn't load more"])
  assert.equal(ids(list).length, 6)
  assert.equal(list.next.value, "m:005")
  assert.equal(list.loadingMore.value, false)
  silent.clear()
  await list.more()
  assert.equal(ids(list).length, 9)
})

test("a network timeout leaves the saved Inbox visible", async () => {
  const backend = server(1)
  const { list, silent } = await setup(backend)
  const saved = backend.answer()
  globalThis.savedInbox.mockResolvedValue({ at: 1, value: saved })
  silent.add("first")
  await list.refresh()
  assert.deepEqual(list.items.value, saved.items)
})

test("older pages after an empty page show each message once and keep its first copy", async () => {
  const backend = server(0)
  backend.answer = (cursor) => {
    backend.calls.push(cursor ?? "first")
    if (!cursor) return { items: [], next: "a" }
    if (cursor === "a") return { items: [item(1)], next: "b" }
    return { items: [item(1, { body: "stale" }), item(2)] }
  }
  const { list } = await setup(backend)
  await list.refresh()
  await list.more()
  await list.more()
  assert.deepEqual(backend.calls, ["first", "a", "b"])
  assert.deepEqual(list.items.value, [item(1), item(2)])
  await list.refresh()
  assert.deepEqual(list.items.value, [item(1), item(2)])
  assert.equal(list.next.value, undefined)
})

test("refreshing through empty older pages does not offer the same pages again", async () => {
  const backend = server(4)
  const { list } = await setup(backend)
  await load(backend, list, 2)
  backend.answer = (cursor) => {
    backend.calls.push(cursor ?? "first")
    if (!cursor) return { items: [item(1)], next: "a" }
    return { items: [], next: cursor === "a" ? "b" : undefined }
  }
  await list.refresh()
  assert.deepEqual(backend.calls, ["first", "a", "b"])
  assert.equal(list.next.value, undefined)
  assert.deepEqual(ids(list), ["m:001"])
  backend.calls.length = 0
  await list.refresh()
  assert.deepEqual(backend.calls, ["first", "a", "b"])
  assert.equal(list.next.value, undefined)
})

test("refresh keeps older pages loaded while the first request is pending", async () => {
  const backend = server(6)
  const { hold, list } = await setup(backend)
  await load(backend, list, 1)
  const release = hold(undefined)
  const refreshing = list.refresh()
  await list.more()
  assert.equal(ids(list).length, 6)
  release()
  await refreshing
  assert.equal(ids(list).length, 6)
  assert.equal(list.next.value, undefined)
})
