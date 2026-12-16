import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ScriptTarget, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { computed, ref, shallowRef, watch } from "vue"
import { inboxDropTarget, inboxGroups, inboxRowUpdates, inboxThread, inboxTrail } from "../../app/utils/inbox.ts"

// The viewer's swipe setup, run with plain state in place of the page's: which list a sideways swipe steps through.
const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const setup = transpileModule(source.match(/const folderSwipe = computed[\s\S]*?\n\}\)\n/)[0], {}).outputText

function viewer({ inbox, folder = [] }) {
  const stepped = []
  return {
    stepped,
    swipe: new Function(
      "inboxNav",
      "folderItems",
      "stepped",
      `
      const ref = (value) => ({ value })
      const computed = (get) => ({ get value() { return get() } })
      const inboxStep = inboxNav ? async (by) => (stepped.push(["inbox", by]), true) : undefined
      const folderShown = ref(folderItems.value.length > 0), folderAt = ref(0)
      const inFolder = { step: (by) => (stepped.push(["folder", by]), true) }
      const galleryShown = ref(false), galleryItems = ref([]), galleryAt = ref(-1), gallery = {}
      const tool = ref("browse"), editing = ref(false), lightbox = ref(false), canvasShown = ref(false)
      const drop = ref({ id: "b", kind: "markdown", folderReview: { at: 0 } })
      const card = ref(null)
      const useCardSwipe = (options) => options
      ${setup}
      return { swipeable, inboxSwipe, options: cardSwipe }
    `,
    )(inbox && { hasMore: false, ...inbox }, ref(folder), stepped),
  }
  function ref(value) {
    return { value }
  }
}

test("a sideways swipe on a drop opened from the Inbox steps through the Inbox's rows", async () => {
  const { swipe, stepped } = viewer({ inbox: { at: 1, count: 3 } })
  assert.equal(swipe.swipeable.value, true)
  assert.equal(swipe.options.enabled(), true)
  const forward = swipe.options.step(1)
  assert.ok(forward instanceof Promise)
  assert.equal(await forward, true)
  assert.equal(await swipe.options.step(-1), true)
  assert.deepEqual(stepped, [
    ["inbox", 1],
    ["inbox", -1],
  ])
})

test("a swipe can load the next Inbox page from the last visible row", () => {
  const { swipe } = viewer({ inbox: { at: 0, count: 1, hasMore: true } })
  assert.equal(swipe.options.enabled(), true)
  assert.equal(swipe.options.can(1), true)
  assert.equal(swipe.options.can(-1), false)
})

test("the Done list stops at both ends", () => {
  assert.equal(viewer({ inbox: { at: 0, count: 3 } }).swipe.options.can(-1), false)
  assert.equal(viewer({ inbox: { at: 0, count: 3 } }).swipe.options.can(1), true)
  assert.equal(viewer({ inbox: { at: 2, count: 3 } }).swipe.options.can(1), false)
})

test("a lone Done row or a missing row leaves the swipe to the page", () => {
  assert.equal(viewer({ inbox: { at: 0, count: 1 } }).swipe.swipeable.value, false)
  assert.equal(viewer({ inbox: { at: -1, count: 3 } }).swipe.swipeable.value, false)
})

test("outside the Inbox a swipe still steps through the folder", () => {
  const { swipe, stepped } = viewer({ folder: [{ id: "a" }, { id: "b" }] })
  assert.equal(swipe.inboxSwipe.value, undefined)
  assert.equal(swipe.swipeable.value, true)
  swipe.options.step(1)
  assert.deepEqual(stepped, [["folder", 1]])
})

const page = readFileSync(new URL("../../app/pages/inbox.vue", import.meta.url), "utf8")
const pageSetup = transpileModule(
  [
    "let navigation = 0",
    page.match(/const nav = computed[\s\S]*?\n\)/)[0],
    page.match(/async function step\([\s\S]*?\n\}/)[0],
  ].join("\n"),
  { target: ScriptTarget.ESNext },
).outputText

function inboxPage({ done = false, more, preceding = [] } = {}) {
  const visits = []
  const rows = { value: [...preceding, { id: "last" }] }
  const next = { value: !!more }
  const atEnd = { value: false }
  const go = (query) => {
    visits.push(query)
    atEnd.value = !!query.end
  }
  const bindings = {
    swipe: {},
    detail: { value: true },
    review: { step: () => undefined, settle() {} },
    computed: (get) => ({
      get value() {
        return get()
      },
    }),
    document: { querySelector: () => null },
    showList: { value: false },
    composing: { value: false },
    scroll: { value: null },
    status: { value: "success" },
    viewQuery: { value: {} },
    rowIndex: {
      get value() {
        return atEnd.value ? -1 : rows.value.findIndex((row) => row.id === "last")
      },
    },
    done: { value: done },
    list: { value: { more: () => more(rows.value, next) } },
    itemId: { value: "last" },
    inboxQuery: (item) => ({ item: item.id }),
    close: () => go({}),
    rows,
    next,
    atEnd,
    go,
  }
  return {
    visits,
    ...new Function(...Object.keys(bindings), pageSetup + "\nreturn { step, nav }")(...Object.values(bindings)),
  }
}

test("a single Inbox row can swipe to the end, stay there on J and go back on K", async () => {
  const { visits, step, nav } = inboxPage()
  assert.equal(viewer({ inbox: nav.value }).swipe.options.can(1), true)
  assert.equal(await step(1), true)
  assert.equal(await step(1), false)
  assert.equal(await step(-1), true)
  assert.deepEqual(visits, [{ end: "1" }, { item: "last" }])
})

test("Done and failed pagination never lead to the end message", async () => {
  for (const { step, visits } of [inboxPage({ done: true }), inboxPage({ more: () => false })]) {
    assert.equal(await step(1), false)
    assert.deepEqual(visits, [])
  }
})

test("an older page folded into existing rows doesn't hide the next row", async () => {
  let pages = 0
  const { step, visits } = inboxPage({
    more(rows, next) {
      if (++pages === 2) {
        rows.push({ id: "older" })
        next.value = false
      }
      return true
    },
  })
  await step(1)
  assert.deepEqual(visits, [{ item: "older" }])
})

test("rows loaded ahead of the current one keep forward navigation anchored to it", async () => {
  for (const hasNextRow of [false, true]) {
    const { step, visits } = inboxPage({
      preceding: [{ id: "a1" }, { id: "a2" }],
      more(rows, next) {
        rows.splice(2, 0, { id: "a3" })
        if (hasNextRow) {
          rows.splice(3, 0, { id: "a4" })
          rows.push({ id: "older" })
        }
        next.value = false
        return true
      },
    })
    await step(1)
    assert.deepEqual(visits, [hasNextRow ? { item: "older" } : { end: "1" }])
  }
})

// Done inside an open item: which updates it finishes, and where the page goes after it.
const pageScript = readFileSync(new URL("../../app/pages/inbox.vue", import.meta.url), "utf8")
const doneSetup = transpileModule(
  [
    ["const groups = computed", "\n"],
    ["const listed = computed", "const loadingDrop = ref", true],
    ["async function finish(", "\n}\n"],
    ["function inboxAction(", "\n}\n"],
  ]
    .map(([start, end, before]) => {
      const from = pageScript.indexOf(start)
      const to = pageScript.indexOf(end, from)
      return pageScript.slice(from, before ? to : to + end.length)
    })
    .join("\n"),
  {},
).outputText

function openPage({ items, open, wide = false }) {
  const finished = []
  const visits = []
  const itemId = ref(open)
  const loaded = shallowRef(items)
  const list = ref({
    changeDone: async (thread) => {
      finished.push(thread.map((entry) => entry.id))
      loaded.value = loaded.value.filter((entry) => !thread.includes(entry))
      return true
    },
  })
  const selected = computed(() => loaded.value.find((entry) => entry.id === itemId.value))
  const visit = (id) => {
    visits.push(id)
    itemId.value = id
  }
  const bindings = {
    computed,
    shallowRef,
    watch,
    inboxGroups,
    inboxTrail,
    inboxRowUpdates,
    inboxThread,
    inboxDropTarget,
    items: loaded,
    itemId,
    detail: computed(() => Boolean(itemId.value)),
    showList: ref(wide),
    selected,
    list,
    done: ref(false),
    wide: ref(wide),
    saving: shallowRef(),
    recent: shallowRef(),
    later: { forget() {} },
    undoTimer: { start() {} },
    dropId: computed(() => items.find((entry) => entry.id === itemId.value)?.drop.id),
    version: ref(undefined),
    open: async (entry) => visit(entry.id),
    close: async () => visit(undefined),
  }
  const page = new Function(...Object.keys(bindings), doneSetup + "\nreturn { inboxAction, recent, rows }")(
    ...Object.values(bindings),
  )
  const read = (...ids) => (loaded.value = loaded.value.filter((entry) => !ids.includes(entry.id)))
  return { ...page, finished, visits, read, itemId }
}
const update = (id, drop, threadId) => ({ id, read: true, kind: "comment", drop: { id: drop }, threadId })

test("an open comment can be marked Done with its thread closed, and Done covers only that thread", async () => {
  const items = [update("a1", "a", "t1"), update("b1", "b", "t2"), update("a2", "a", "t3"), update("a3", "a", "t1")]
  const { inboxAction, finished } = openPage({ items, open: "a1" })
  for (const thread of [undefined, "t1", "not-in-the-inbox"])
    assert.equal(inboxAction("a", undefined, thread)?.item.id, "a1")
  const action = inboxAction("a", undefined)
  await action.finish(action.item)
  assert.deepEqual(finished, [["a1", "a3"]])
})

test("Done on another thread opened from the comments finishes that one and stays on the open item", async () => {
  const items = [update("a1", "a", "t1"), update("a2", "a", "t3"), update("b1", "b", "t2")]
  const { inboxAction, finished, visits, read, rows } = openPage({ items, open: "a1" })
  read("a1")
  const action = inboxAction("a", undefined, "t3")
  assert.equal(action.item.id, "a2")
  await action.finish(action.item)
  assert.deepEqual(finished, [["a2"]])
  assert.deepEqual(visits, [])
  assert.deepEqual(
    rows.value.map(({ id }) => id),
    ["a1", "b1"],
  )
})

test("Done on an open item goes to the next one, then the previous, and to the list when none are left", async () => {
  for (const wide of [false, true]) {
    const items = [update("a1", "a"), update("b1", "b"), update("c1", "c")]
    const { inboxAction, visits } = openPage({ items, open: "b1", wide })
    for (const drop of ["b", "c", "a"]) {
      const action = inboxAction(drop, undefined)
      await action.finish(action.item)
    }
    assert.deepEqual(visits, ["c1", "a1", undefined], wide ? "desktop" : "phone")
  }
})

test("a comment that reading filed under Done keeps its dot, and Done still covers it and moves on", async () => {
  const items = [update("a1", "a"), update("b1", "b"), update("b2", "b"), update("c1", "c")]
  const { inboxAction, finished, visits, read, itemId, rows } = openPage({ items, open: "a1" })
  const dots = () => rows.value.map(({ id }) => id)
  read("a1")
  itemId.value = "b1"
  read("b1", "b2")
  assert.deepEqual(dots(), ["a1", "b1", "c1"], "the way back stays")
  const action = inboxAction("b", undefined)
  assert.equal(action.item.id, "b1")
  await action.finish(action.item)
  assert.deepEqual(finished, [["b1", "b2"]])
  assert.deepEqual(visits, ["c1"])
  assert.deepEqual(dots(), ["a1", "c1"], "a finished item takes its dot with it")
})
