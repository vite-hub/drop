import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { dropGridStep } from "../../app/utils/drop-grid.ts"

test("only vertical arrows measure the first row of the first group", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`
    <style>ul { display: grid; grid-template-columns: repeat(auto-fill, 100px); width: 400px } li { height: 40px }</style>
    <ul data-grid>${"<li></li>".repeat(100)}</ul>
    <ul data-grid><li></li></ul>
  `)
  await page.addScriptTag({ content: `window.step = ${dropGridStep.toString()}` })
  const results = await page.evaluate(() => {
    const grid = document.querySelector("ul")
    let reads = 0
    for (const card of document.querySelectorAll("li")) {
      Object.defineProperty(card, "offsetTop", {
        get() {
          reads++
          return Reflect.get(HTMLElement.prototype, "offsetTop", this)
        },
      })
    }
    function press(key) {
      reads = 0
      return [window.step(key, document.body), reads]
    }
    const moves = ["ArrowDown", "ArrowRight", "ArrowLeft", "Tab"].map(press)
    grid.style.width = "200px"
    moves.push(press("ArrowUp"))
    grid.replaceChildren(grid.firstElementChild)
    moves.push(press("ArrowDown"))
    document.body.replaceChildren()
    moves.push(press("ArrowUp"))
    return moves
  })
  assert.deepEqual(results, [
    [4, 5],
    [1, 0],
    [-1, 0],
    [0, 0],
    [-2, 3],
    [1, 1],
    [-1, 0],
  ])
})
