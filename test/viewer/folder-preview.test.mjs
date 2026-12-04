import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"
import { nextTick, shallowRef } from "vue"

const source = readFileSync(new URL("../../app/components/viewer/ViewerFolderPreview.vue", import.meta.url), "utf8")
const handlers = source.slice(source.indexOf("const next ="), source.indexOf("const about ="))
const setup = new Function(
  "context",
  transpileModule(
    `
    const { HTMLElement, items, origin, props, useTemplateRef, shallowRef, onBeforeUnmount, nextTick, navigateTo } = context
    ${handlers}
    return { next, pickItem, walk, releasePointer }
  `,
    { compilerOptions: { module: ModuleKind.ESNext } },
  ).outputText,
)

class Element {
  style = { removeProperty: (name) => delete this.style[name === "min-width" ? "minWidth" : name] }
}

function viewer() {
  const items = ["first", "second", "third", "fourth"].map((id) => ({ id }))
  const stack = new Element()
  const scroller = Object.assign(new Element(), {
    firstElementChild: stack,
    getBoundingClientRect: () => ({ width: 528 }),
    scrollWidth: 1056,
    scrollLeft: 128,
    scrollTo: vi.fn(),
  })
  const rows = items.map(() => ({ focus: vi.fn(), closest: () => scroller, matches: () => true }))
  const navigateTo = vi.fn()
  const scrollIntoView = vi.fn()
  const preview = setup({
    HTMLElement: Element,
    items: shallowRef(items),
    origin: "https://drop.example",
    props: { publicView: false },
    useTemplateRef: (name) => ({ value: name === "rows" ? { querySelectorAll: () => rows } : { scrollIntoView } }),
    shallowRef,
    onBeforeUnmount() {},
    nextTick,
    navigateTo,
  })
  const click = (detail, index, input = {}) =>
    preview.pickItem({ detail, button: 0, currentTarget: rows[index], preventDefault() {}, ...input }, items[index])
  const press = (key, index) => preview.walk({ key, target: rows[index], preventDefault() {} })
  const leave = (index) => preview.releasePointer({ currentTarget: rows[index] })
  return { ...preview, click, press, leave, navigateTo, rows, scroller, stack, scrollIntoView }
}

test("arrows move and preview from the focused row, not the selected row", () => {
  const { next, press, rows } = viewer()
  press("ArrowDown", 2)
  assert.equal(next.value.id, "fourth")
  assert.equal(rows[3].focus.mock.calls.length, 1)
  press("ArrowUp", 1)
  assert.equal(next.value.id, "first")
  assert.equal(rows[0].focus.mock.calls.length, 1)
})

test("the first click mounts the next column without changing the viewport or scroll range", async () => {
  const { next, click, navigateTo, scroller, stack, scrollIntoView, leave } = viewer()
  click(1, 2)
  assert.equal(next.value.id, "third")
  await nextTick()
  assert.equal(scroller.style.width, "528px")
  assert.equal(stack.style.minWidth, "1056px")
  assert.deepEqual(scroller.scrollTo.mock.calls, [[{ left: 128, behavior: "instant" }]])
  assert.equal(scrollIntoView.mock.calls.length, 0)
  click(2, 2)
  assert.deepEqual(navigateTo.mock.calls, [["/drops/third"]])
  leave(2)
  await nextTick()
  assert.equal(scroller.style.width, undefined)
  assert.equal(stack.style.minWidth, undefined)
  assert.equal(scrollIntoView.mock.calls.length, 1)
})

test("Escape and arrows release the pointer's layout lock", () => {
  const { next, click, press, scroller } = viewer()
  click(1, 2)
  press("Escape", 2)
  assert.equal(next.value, null)
  assert.equal(scroller.style.width, undefined)
  click(1, 2)
  press("ArrowDown", 2)
  assert.equal(next.value.id, "fourth")
  assert.equal(scroller.style.width, undefined)
})

test("a touch click reveals the next column without waiting for pointer exit", async () => {
  const { next, click, scroller, scrollIntoView } = viewer()
  click(1, 2, { pointerType: "touch" })
  await nextTick()
  assert.equal(next.value.id, "third")
  assert.equal(scroller.style.width, undefined)
  assert.equal(scrollIntoView.mock.calls.length, 1)
})
