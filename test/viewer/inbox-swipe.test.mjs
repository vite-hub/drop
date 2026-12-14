import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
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
      const useTemplateRef = () => ref(null)
      const useCardSwipe = (options) => options
      ${setup}
      return { swipeable, inboxSwipe, options: cardSwipe }
    `,
    )(inbox, ref(folder), stepped),
  }
  function ref(value) {
    return { value }
  }
}

const rows = ["a", "b", "c"].map((id) => ({ id, title: id.toUpperCase(), to: `/inbox?item=${id}` }))

test("a sideways swipe on a drop opened from the Inbox steps through the Inbox's rows", async () => {
  const { swipe, stepped } = viewer({ inbox: { at: 1, items: rows } })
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
  const { swipe } = viewer({ inbox: { at: 0, items: rows.slice(0, 1), hasMore: true } })
  assert.equal(swipe.options.enabled(), true)
  assert.equal(swipe.options.can(1), true)
  assert.equal(swipe.options.can(-1), false)
})

test("the Inbox's first and last rows hold against a swipe past them", () => {
  assert.equal(viewer({ inbox: { at: 0, items: rows } }).swipe.options.can(-1), false)
  assert.equal(viewer({ inbox: { at: 0, items: rows } }).swipe.options.can(1), true)
  assert.equal(viewer({ inbox: { at: 2, items: rows } }).swipe.options.can(1), false)
})

test("a lone Inbox row, or a row the list no longer has, leaves the swipe to the page", () => {
  assert.equal(viewer({ inbox: { at: 0, items: rows.slice(0, 1) } }).swipe.swipeable.value, false)
  assert.equal(viewer({ inbox: { at: -1, items: rows } }).swipe.swipeable.value, false)
})

test("outside the Inbox a swipe still steps through the folder", () => {
  const { swipe, stepped } = viewer({ folder: [{ id: "a" }, { id: "b" }] })
  assert.equal(swipe.inboxSwipe.value, undefined)
  assert.equal(swipe.swipeable.value, true)
  swipe.options.step(1)
  assert.deepEqual(stepped, [["folder", 1]])
})

test("the Inbox shows its place under the pill with the folder's dots", () => {
  assert.match(source, /<template v-else-if="inboxSwipe" #below>\s*<LazyViewerFolderNav/)
})
