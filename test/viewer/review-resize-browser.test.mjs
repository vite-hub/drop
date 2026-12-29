import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { dockStyles } from "./dock-styles.mjs"

test("the document gets its final width immediately when the review panel opens and closes", async ({
  onTestFinished,
}) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ reducedMotion: "no-preference" })
  const main = readFileSync(new URL("../../app/assets/css/main.css", import.meta.url), "utf8")
  await page.setContent(`
    <style>${dockStyles}${main}</style>
    <div id="drop-review" data-slot="workbench" style="--vh-workbench-panel-width:384px">
      <main data-slot="workbench-main"><iframe style="width:100%" srcdoc="<p>Document</p>"></iframe></main>
      <aside data-slot="workbench-panel" inert></aside>
    </div>
  `)
  const widths = await page.evaluate(() => {
    const frame = document.querySelector("iframe")
    const panel = document.querySelector("aside")
    const start = frame.offsetWidth
    panel.inert = false
    const open = frame.offsetWidth
    panel.inert = true
    return [start - open, frame.offsetWidth - open]
  })
  assert.deepEqual(widths, [384, 384])
})

test("dragging the phone sheet moves the panel without passing each frame to chat messages", async ({
  onTestFinished,
}) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const main = readFileSync(new URL("../../app/assets/css/main.css", import.meta.url), "utf8")
  await page.setContent(`
    <style>${main}</style>
    <div id="drop-review" data-phone-sheet data-sheet-held>
      <aside data-slot="workbench-panel" style="--sheet-y: 120px; --sheet-shade: 0.8"><p>Message</p></aside>
    </div>
  `)
  const result = await page.evaluate(() => {
    const panel = getComputedStyle(document.querySelector("aside"))
    const message = getComputedStyle(document.querySelector("p"))
    return {
      offset: new DOMMatrix(panel.transform).m42,
      shade: panel.getPropertyValue("--sheet-shade").trim(),
      inherited: ["--sheet-y", "--sheet-shade"].map((name) => message.getPropertyValue(name)),
    }
  })
  assert.deepEqual(result, { offset: 120, shade: "0.8", inherited: ["", ""] })
})
