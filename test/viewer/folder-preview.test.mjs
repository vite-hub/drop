import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"
import { nextTick, shallowRef } from "vue"

const source = readFileSync(new URL("../../app/components/viewer/ViewerFolderPreview.vue", import.meta.url), "utf8")
const handlers = source.slice(source.indexOf("const next ="), source.indexOf("const about ="))
const setup = new Function(
  "context",
  transpileModule(
    `
    const { HTMLAnchorElement, items, origin, props, useTemplateRef, shallowRef, nextTick, navigateTo } = context
    const useWarmRows = () => ({})
    ${handlers}
    return { next, pinned, pickItem, walk, releasePointer }
  `,
    { compilerOptions: { module: ModuleKind.ESNext } },
  ).outputText,
)

function viewer() {
  const items = ["first", "second", "third", "fourth"].map((id) => ({ id, kind: "folder" }))
  const viewport = { getBoundingClientRect: () => ({ left: 496, right: 1024, top: 0, bottom: 600 }) }
  class Anchor {
    focus = vi.fn()
    closest = () => viewport
    matches = () => true
    getBoundingClientRect = () => ({ left: 678, right: 1018, top: 100, bottom: 132, width: 340, height: 32 })
  }
  const rows = items.map(() => new Anchor())
  const navigateTo = vi.fn()
  const scrollIntoView = vi.fn()
  const preview = setup({
    HTMLAnchorElement: Anchor,
    items: shallowRef(items),
    origin: "https://drop.example",
    props: { publicView: false },
    useTemplateRef: (name) => ({
      value: name === "rows" ? { querySelectorAll: () => rows, parentElement: viewport } : { scrollIntoView },
    }),
    shallowRef,
    nextTick,
    navigateTo,
  })
  const click = (detail, index, input = {}) =>
    preview.pickItem({ detail, button: 0, currentTarget: rows[index], preventDefault() {}, ...input }, items[index])
  const doc = (index) => (items[index].kind = "markdown")
  const press = (key, index) => preview.walk({ key, target: rows[index], preventDefault() {} })
  const leave = (index) => preview.releasePointer({ currentTarget: rows[index] })
  return { ...preview, click, doc, press, leave, navigateTo, rows, scrollIntoView }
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

test("a click on a drop that isn't a folder is left to its link, which opens it", () => {
  const { next, click, doc, navigateTo } = viewer()
  doc(2)
  const preventDefault = vi.fn()
  click(1, 2, { preventDefault })
  assert.equal(next.value, null)
  assert.equal(preventDefault.mock.calls.length, 0)
  assert.equal(navigateTo.mock.calls.length, 0)
})

test("arrows close the next column on a drop that isn't a folder", () => {
  const { next, press, doc } = viewer()
  press("ArrowDown", 0)
  assert.equal(next.value.id, "second")
  doc(2)
  press("ArrowDown", 1)
  assert.equal(next.value, null)
})

test("the first click reveals the next column while the clicked row stays in place", async () => {
  const { next, pinned, click, navigateTo, scrollIntoView, leave } = viewer()
  click(1, 2)
  assert.equal(next.value.id, "third")
  await nextTick()
  assert.equal(pinned.value.style.position, "fixed")
  assert.equal(pinned.value.style.left, "678px")
  assert.equal(pinned.value.style.top, "100px")
  assert.deepEqual(scrollIntoView.mock.calls, [[{ block: "nearest", inline: "nearest", behavior: "instant" }]])
  click(2, 2)
  assert.deepEqual(navigateTo.mock.calls, [["/drops/third"]])
  leave(2)
  await nextTick()
  assert.equal(pinned.value, undefined)
  assert.equal(scrollIntoView.mock.calls.length, 1)
})

test("Escape and arrows unpin the clicked row", () => {
  const { next, pinned, click, press } = viewer()
  click(1, 2)
  press("Escape", 2)
  assert.equal(next.value, null)
  assert.equal(pinned.value, undefined)
  click(1, 2)
  press("ArrowDown", 2)
  assert.equal(next.value.id, "fourth")
  assert.equal(pinned.value, undefined)
})

test("a touch click reveals the next column without waiting for pointer exit", async () => {
  const { next, pinned, click, scrollIntoView } = viewer()
  click(1, 2, { pointerType: "touch" })
  await nextTick()
  assert.equal(next.value.id, "third")
  assert.equal(pinned.value, undefined)
  assert.equal(scrollIntoView.mock.calls.length, 1)
})

test("a clipped preview becomes visible without moving the double-click hit target", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
    await page.setContent(`
      <style>
        body { margin: 0; display: flex; height: 100vh }
        nav { width: 240px; flex: none }
        main, aside, section { display: flex }
        main { flex: 1; min-width: 0 }
        header { flex: 1; min-width: 256px }
        aside { max-width: calc(100% - 256px); flex: none; overflow-x: auto }
        article { width: 352px; flex: none }
        ul { margin: 0; padding: 0; list-style: none }
        a { display: block; height: 32px; z-index: 20; background: lightblue }
      </style>
      <nav></nav><main><header></header><aside><section>
        <article><div><ul><li><a href="/drops/doc">Doc</a></li></ul></div></article>
      </section></aside></main>
    `)
    await page.addScriptTag({ content: `window.setupPreview = ${setup.toString()}` })
    await page.evaluate(() => {
      const item = { id: "doc", kind: "folder" }
      const row = document.querySelector("a")
      const stack = document.querySelector("section")
      const child = document.createElement("article")
      child.textContent = "Selected preview"
      const preview = window.setupPreview({
        HTMLAnchorElement,
        items: { value: [item] },
        origin: location.origin,
        props: {},
        useTemplateRef: (name) => ({ value: name === "rows" ? document.querySelector("ul") : child }),
        shallowRef: (value) => ({ value }),
        nextTick: () => Promise.resolve(),
        navigateTo: (href) => (document.body.dataset.opened = href),
      })
      const update = () => {
        row.removeAttribute("style")
        row.parentElement.style.minHeight = preview.pinned.value?.height ?? ""
        Object.assign(row.style, preview.pinned.value?.style)
      }
      row.addEventListener("click", (event) => {
        preview.pickItem(event, item)
        update()
        if (preview.next.value && !child.isConnected) stack.append(child)
      })
      row.addEventListener("pointerleave", (event) => {
        preview.releasePointer(event)
        update()
      })
    })

    await page.mouse.click(994, 16)
    const child = page.getByText("Selected preview")
    const { x, width } = await child.boundingBox()
    assert.ok(x >= 496 && x + width <= 1024, "the next column fits within the preview viewport")
    assert.equal(await page.evaluate(() => document.elementFromPoint(994, 16)?.closest("a")?.textContent), "Doc")
    await page.mouse.click(994, 16, { clickCount: 2 })
    assert.equal(await page.locator("body").getAttribute("data-opened"), "/drops/doc")
  } finally {
    await browser.close()
  }
})
