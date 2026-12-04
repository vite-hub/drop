import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { useTimeoutFn } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, shallowRef } from "vue"

const source = readFileSync(new URL("../../app/components/viewer/ViewerFolderPreview.vue", import.meta.url), "utf8")
const handlers = source.slice(source.indexOf("const next ="), source.indexOf("const about ="))
const setup = new Function(
  "context",
  transpileModule(
    `
    const { computed, items, origin, props, useTemplateRef, shallowRef, useTimeoutFn, watch, navigateTo } = context
    ${handlers}
    return { next, pickItem, walk }
  `,
    { compilerOptions: { module: ModuleKind.ESNext } },
  ).outputText,
)

const scopes = []
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  vi.useRealTimers()
})

function viewer() {
  vi.useFakeTimers()
  const items = ["first", "second", "third", "fourth"].map((id) => ({ id }))
  const rows = items.map(() => ({ focus: vi.fn() }))
  const navigateTo = vi.fn()
  const scope = effectScope()
  scopes.push(scope)
  const preview = scope.run(() =>
    setup({
      computed,
      items: shallowRef(items),
      origin: "https://drop.example",
      props: { publicView: false },
      useTemplateRef: () => ({
        value: {
          querySelector: (selector) => rows[items.findIndex(({ id }) => selector.includes(id))],
          querySelectorAll: () => rows,
        },
      }),
      shallowRef,
      useTimeoutFn,
      watch: () => {},
      navigateTo,
    }),
  )
  const click = (detail, index) => preview.pickItem({ detail, button: 0, preventDefault() {} }, items[index])
  const press = (key, index) => preview.walk({ key, target: rows[index], preventDefault() {} })
  return { ...preview, click, press, navigateTo, rows }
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

test("the first click leaves the column layout intact for a double-click", () => {
  const { next, click, navigateTo } = viewer()
  click(1, 2)
  assert.equal(next.value, null)
  click(2, 2)
  assert.deepEqual(navigateTo.mock.calls, [["/drops/third"]])
  vi.runAllTimers()
  assert.equal(next.value, null)
})

test("a single click reveals a column unless Escape or an arrow supersedes it", () => {
  const { next, click, press } = viewer()
  click(1, 2)
  vi.runAllTimers()
  assert.equal(next.value.id, "third")
  click(1, 1)
  press("Escape", 1)
  vi.runAllTimers()
  assert.equal(next.value, null)
  click(1, 2)
  press("ArrowDown", 2)
  vi.runAllTimers()
  assert.equal(next.value.id, "fourth")
})
