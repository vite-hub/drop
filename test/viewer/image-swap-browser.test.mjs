import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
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

test("image drops render via Blob and iframe-side ObjectURL in an opaque-origin sandbox, revoking on swap and pagehide", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const srcdoc = planDocument("image", "")
    assert.ok(!srcdoc.includes("<img data-drop-page-image src="), "initial image frame carries no inline image src")
    assert.ok(!srcdoc.includes(";base64,"), "initial image frame carries no base64 payload")
    await page.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "drop.test"
        ? route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><iframe sandbox="${PREVIEW_SANDBOX}"></iframe><script>window.ready = new Promise((r) => addEventListener("message", (e) => e.data?.__drop && e.data.type === "ready" && r()));</script>`,
          })
        : route.abort(),
    )
    await page.goto("https://drop.test/")
    await page.evaluate((html) => (document.querySelector("iframe").srcdoc = html), srcdoc)
    await page.evaluate(() => window.ready)
    const frame = page.frames()[1]
    await frame.waitForSelector("img[data-drop-page-image]", { state: "attached", timeout: 5000 })
    assert.equal(await frame.evaluate(() => self.origin), "null")

    const sendSvgBlob = (width, fill) =>
      page.evaluate(
        ({ w, color }) => {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="30"><rect width="${w}" height="30" fill="${color}"/></svg>`
          const data = new Blob([svg], { type: "image/svg+xml" })
          document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "swap-image", data }, "*")
        },
        { w: width, color: fill },
      )

    await sendSvgBlob(40, "red")
    await frame.waitForFunction(() => document.querySelector("img[data-drop-page-image]")?.naturalWidth === 40, {
      timeout: 5000,
    })
    const firstUrl = await frame.evaluate(() => {
      const img = document.querySelector("img[data-drop-page-image]")
      img.__mark = 1
      return img.src
    })
    assert.match(firstUrl, /^blob:null\//)

    await sendSvgBlob(80, "green")
    await frame.waitForFunction(() => document.querySelector("img[data-drop-page-image]")?.naturalWidth === 80, {
      timeout: 5000,
    })
    const second = await frame.evaluate(async (previous) => {
      const img = document.querySelector("img[data-drop-page-image]")
      const previousState = await fetch(previous).then(
        () => "read",
        () => "revoked",
      )
      return { same: img.__mark === 1, src: img.src, previousState }
    }, firstUrl)
    assert.equal(second.same, true)
    assert.match(second.src, /^blob:null\//)
    assert.notEqual(second.src, firstUrl)
    assert.equal(second.previousState, "revoked", "previous ObjectURL is revoked on swap")

    const revokedOnPagehide = await frame.evaluate((currentUrl) => {
      const revoked = []
      const original = URL.revokeObjectURL.bind(URL)
      URL.revokeObjectURL = (url) => {
        revoked.push(url)
        original(url)
      }
      dispatchEvent(new Event("pagehide"))
      return revoked.includes(currentUrl)
    }, second.src)
    assert.equal(revokedOnPagehide, true, "active ObjectURL is revoked on pagehide")
  } finally {
    await browser.close()
  }
}, 30_000)
