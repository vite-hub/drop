import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
const { awaitsPicker, injectRuntime, loadPicker } = await import("../../shared/plan-runtime.ts")
const { retryingLoad } = await import("../../app/lib/retry-load.ts")

const PROTOTYPE = `<!doctype html><html><head></head><body><section data-variant="One">one</section></body></html>`

test("a prototype frame waits for the picker until its chunk loads, then gets it", async () => {
  assert.equal(awaitsPicker(PROTOTYPE), true)
  assert.throws(() => injectRuntime(PROTOTYPE, false, 0, true), /await loadPicker\(\) first/)
  let loads = 0
  const start = retryingLoad(() => (loads++, loadPicker()), { ready: () => {}, failed: (error) => assert.fail(error) })
  const pending = start()
  assert.equal(start(), pending, "both callers wait on the same load")
  assert.equal(loads, 1, "a second start while loading doesn't load again")
  assert.equal(await pending, true)
  assert.equal(awaitsPicker(PROTOTYPE), false)
  assert.ok(injectRuntime(PROTOTYPE, false, 0, true).includes("<script data-drop-picker>"))
})

test("a failed picker chunk is reported and tried again, and a new start retries after the delays run out", async () => {
  const errors = []
  let ready = 0
  let fails = 2
  const flaky = retryingLoad(() => (fails-- > 0 ? Promise.reject(new Error("chunk")) : Promise.resolve()), {
    ready: () => ready++,
    failed: (error) => errors.push(error.message),
    delays: [0, 0],
  })
  assert.equal(await flaky(), true)
  assert.deepEqual(errors, ["chunk", "chunk"])
  assert.equal(ready, 1)

  let loads = 0
  const down = retryingLoad(() => (loads++, Promise.reject(new Error("offline"))), {
    ready: () => assert.fail("never loads"),
    failed: () => {},
    delays: [0],
  })
  assert.equal(await down(), false)
  assert.equal(loads, 2, "one try and one retry")
  assert.equal(await down(), false)
  assert.equal(loads, 4, "the next start tries again")
})

test("the first canvas frame fits all items while fonts are still pending", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const tab = await browser.newPage({ viewport: { width: 1000, height: 700 } })
  await loadPicker()
  const items = ["One", "Two", "Three"].map(
    (name) => `<section id="v-${name}" data-variant="${name}" data-width="800" data-height="500">${name}</section>`,
  )
  const html = `<!doctype html><html><head><script>
    Object.defineProperty(document.fonts, "ready", { value: new Promise(() => {}) })
  </script></head><body>${items.join("")}</body></html>`
  await tab.setContent(injectRuntime(html, false, 0, true))
  const visible = await tab.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    return [...document.querySelectorAll("[data-variant]")].filter((item) => {
      const box = item.getBoundingClientRect()
      return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
    }).length
  })
  assert.equal(visible, items.length)
})
