import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { imageSource, planDocument } from "../../shared/documents.ts"

const swatch = (color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="${color}"/></svg>`

test("an SVG source becomes a data URL and a data URL stays as it is", () => {
  assert.equal(imageSource(swatch("red")), `data:image/svg+xml;charset=utf-8,${encodeURIComponent(swatch("red"))}`)
  assert.equal(imageSource("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA")
})

test("the image page swaps its picture in place when the viewer sends swap-image", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent("<!doctype html><iframe></iframe>")
    await page.evaluate(
      (srcdoc) => (document.querySelector("iframe").srcdoc = srcdoc),
      planDocument("image", swatch("red")),
    )
    const frame = await (await page.waitForSelector("iframe")).contentFrame()
    await frame.waitForSelector("img[data-drop-page-image]")
    await frame.evaluate(() => {
      const img = document.querySelector("img[data-drop-page-image]")
      img.__mark = 1
      img.style.scale = "1.5"
      scrollTo(0, 7)
    })
    const next = imageSource(swatch("green"))
    await page.evaluate(
      (src) =>
        document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "swap-image", src }, "*"),
      next,
    )
    await frame.waitForFunction((src) => document.querySelector("img[data-drop-page-image]")?.src === src, next)
    const state = await frame.evaluate(() => {
      const img = document.querySelector("img[data-drop-page-image]")
      return { same: img.__mark === 1, scale: img.style.scale }
    })
    assert.equal(state.same, true)
    assert.equal(state.scale, "1.5")
    await page.evaluate(() =>
      document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "swap-image", src: 5 }, "*"),
    )
    assert.equal(await frame.evaluate(() => document.querySelector("img[data-drop-page-image]").src), next)
  } finally {
    await browser.close()
  }
}, 30_000)
