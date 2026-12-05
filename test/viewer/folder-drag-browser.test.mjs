import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"

const source = readFileSync(new URL("../../app/components/viewer/ViewerFolder.vue", import.meta.url), "utf8")
const handlers = source.slice(source.indexOf("const rowIn ="), source.indexOf('usePaletteOffer("folder"'))
const script = transpileModule(
  `
  const rows = document.querySelectorAll('[data-row]')
  const children = { value: [...rows].map(row => ({ id: row.dataset.row })) }
  const dragging = { value: null }, over = { value: null }, reorders = { value: false }
  window.moves = []
  const move = (child, position) => window.moves.push([child.id, position])
  ${handlers}
  for (const [type, handle] of Object.entries({ dragstart: dragStart, dragover: dragOver, drop: dragDrop, dragend: dragEnd }))
    document.querySelector('ul').addEventListener(type, handle)
  window.setFilter = active => {
    reorders.value = !active
    rows.forEach(row => row.draggable = !active)
  }
`,
  { compilerOptions: { module: ModuleKind.ESNext } },
).outputText

test("dragging a thumbnail only reorders when its folder view is unfiltered", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`
      <ul>
        <li data-row="first" draggable="false" style="height:50px">
          <img width="32" height="32" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'%3E%3Crect width='32' height='32'/%3E%3C/svg%3E">
        </li>
        <li data-row="second" draggable="false" style="height:50px">Second</li>
      </ul>
    `)
    await page.addScriptTag({ content: script })
    const drag = () =>
      page.locator("img").dragTo(page.locator('[data-row="second"]'), {
        targetPosition: { x: 10, y: 40 },
      })
    await drag()
    assert.deepEqual(await page.evaluate(() => window.moves), [])
    await page.evaluate(() => window.setFilter(false))
    await drag()
    assert.deepEqual(await page.evaluate(() => window.moves), [["first", { after: "second" }]])
  } finally {
    await browser.close()
  }
})
