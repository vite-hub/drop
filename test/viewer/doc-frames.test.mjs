import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { arrangeDocFrames } from "../../app/composables/useDocFrames.ts"

const doc = (id) => ({ id, srcdoc: `<h1>${id}</h1>` })
function pool() {
  let keys = 0
  const loaded = new Set()
  let state = { list: [] }
  return {
    show(current, spares = []) {
      state = arrangeDocFrames(
        state,
        current,
        spares,
        (key) => loaded.has(key),
        () => ++keys,
      )
      return state
    },
    load(key) {
      loaded.add(key)
    },
    get state() {
      return state
    },
    frame: (key) => state.list.find((frame) => frame.key === key),
  }
}

test("J shows the neighbour's frame built ahead, and the frame it leaves is released", () => {
  const frames = pool()
  frames.show(doc("a"), [doc("b")])
  const [a, b] = frames.state.list
  frames.load(a.key)
  frames.load(b.key)
  const after = frames.show(doc("b"), [doc("a"), doc("c")])
  assert.equal(after.shown, b.key, "B's spare is the frame shown")
  assert.equal(after.leaving, undefined, "nothing stays on top of a spare that has loaded")
  assert.ok(!after.list.some((frame) => frame.key === a.key), "A's used frame is gone")
  assert.deepEqual(
    after.list.map(({ id }) => id),
    ["b", "a", "c"],
    "fresh frames for A and C are appended after B, so B never moves in the DOM",
  )
})

test("a move to an item with no frame ready keeps the page it leaves on top until the new one loads", () => {
  const frames = pool()
  frames.show(doc("a"))
  const a = frames.state.shown
  frames.load(a)
  const moving = frames.show(doc("b"))
  assert.equal(moving.leaving, a, "A stays on top")
  assert.notEqual(moving.shown, a, "B gets its own frame")
  const c = frames.show(doc("c"))
  assert.equal(c.leaving, a, "a second move before B loads still shows A, not B's blank frame")
  assert.ok(!c.list.some(({ id }) => id === "b"), "B's frame that never loaded is released")
  frames.load(c.shown)
  const settled = frames.show(doc("c"))
  assert.equal(settled.leaving, undefined)
  assert.deepEqual(
    settled.list.map(({ id }) => id),
    ["c"],
  )
})

test("a spare whose document no longer matches is not shown", () => {
  const frames = pool()
  frames.show(doc("a"), [doc("b")])
  const spare = frames.state.list[1].key
  const newer = { id: "b", srcdoc: "<h1>b, version 2</h1>" }
  const after = frames.show(newer, [doc("a")])
  assert.notEqual(after.shown, spare)
  assert.equal(frames.frame(after.shown).srcdoc, newer.srcdoc)
  assert.ok(!frames.frame(spare), "the stale spare is released")
})

test("the same item with a new document reloads its frame in place", () => {
  const frames = pool()
  frames.show(doc("a"))
  const key = frames.state.shown
  frames.load(key)
  const dark = { id: "a", srcdoc: "<h1 class=dark>a</h1>" }
  const after = frames.show(dark)
  assert.equal(after.shown, key)
  assert.equal(after.leaving, undefined)
  assert.equal(frames.frame(key).srcdoc, dark.srcdoc)
})

test("at most the two neighbours are kept ready", () => {
  const frames = pool()
  frames.show(doc("b"), [doc("a"), doc("c")])
  const after = frames.show(doc("b"), [doc("c"), doc("d")])
  assert.deepEqual(after.list.map(({ id }) => id).sort(), ["b", "c", "d"])
  assert.equal(frames.show(null).list.length, 0, "no document, no frames")
})
