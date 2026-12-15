import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ScriptTarget, transpileModule } from "typescript"
import { test } from "vite-plus/test"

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

test("an older page folded into existing groups doesn't hide the next row", async () => {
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

test("older messages in an earlier expanded group keep forward navigation anchored to the current row", async () => {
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
