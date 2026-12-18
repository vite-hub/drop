import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { CAPTURE } from "../../shared/viewport-capture.ts"

const moduleText = readFileSync(new URL(import.meta.resolve("modern-screenshot")), "utf8")

test("the capture embeds one photo and keeps visible content from outside the viewport", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } })
    const rows = Array.from({ length: 60 }, (_, i) => `<div style="width:${i}px"></div>`).join("")
    const html = `<!doctype html><style>
      body { margin: 0 }
      section, main { height: 600px }
      aside { position: fixed; top: 0; left: 100px; width: 80px; height: 80px; background: blue }
      section span { display: block; position: relative; height: 80px }
      section span::before { content: ""; position: absolute; top: 600px; left: 200px; width: 80px; height: 80px; background: lime }
      main::before { content: ""; display: block; width: 80px; height: 80px; background: var(--photo) }
      main div { height: 2px }
    </style>
    <section style="position: relative; overflow: hidden"><img></section>
    <section><aside></aside><div><span></span></div>
      <div style="position: relative; overflow: hidden; height: 80px">
        <svg><defs><linearGradient id="gold"><stop stop-color="yellow"/></linearGradient></defs></svg>
      </div>
    </section>
    <svg style="position: absolute; top: 1200px; left: 300px" width="80" height="80">
      <rect width="80" height="80" fill="url(#gold)"/>
    </svg>
    <main>${rows}</main>`
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === "/vendor/modern-screenshot/index.mjs")
        return route.fulfill({
          contentType: "text/javascript",
          headers: { "access-control-allow-origin": "*" },
          body: moduleText,
        })
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: html })
    })
    await page.goto("https://drop.test/")
    await page.addScriptTag({ content: CAPTURE + "\nwindow.capture = captureViewport;" })
    const { pixel, overlay, overflow, gradient, copies } = await page.evaluate(async () => {
      const tile = document.createElement("canvas")
      tile.width = 400
      const paint = tile.getContext("2d")
      paint.fillStyle = "red"
      paint.fillRect(0, 0, tile.width, tile.height)
      const photo = tile.toDataURL()
      document.querySelector("img").src = photo
      scrollTo(0, 1200)
      document.querySelector("main").style.setProperty("--photo", 'url("' + photo + '")')
      const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")
      let copies = 0
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        ...src,
        set(value) {
          if (value.startsWith("data:image/svg")) copies = decodeURIComponent(value).split(photo).length - 1
          src.set.call(this, value)
        },
      })
      const shot = await createImageBitmap(await window.capture(null))
      paint.clearRect(0, 0, tile.width, tile.height)
      paint.drawImage(shot, 0, 0)
      const sample = (x) => Array.from(paint.getImageData(x, 40, 1, 1).data)
      return { pixel: sample(40), overlay: sample(140), overflow: sample(240), gradient: sample(340), copies }
    })
    assert.ok(pixel[0] > 240 && pixel[1] < 10 && pixel[2] < 10, `the photo paints red, got ${pixel}`)
    assert.ok(overlay[2] > 240 && overlay[0] < 10, `the overlay paints blue, got ${overlay}`)
    assert.ok(overflow[1] > 240 && overflow[0] < 10, `the overflowing pseudo-element paints green, got ${overflow}`)
    assert.ok(gradient[0] > 240 && gradient[1] > 240 && gradient[2] < 10, `the gradient paints yellow, got ${gradient}`)
    assert.equal(copies, 1)
  } finally {
    await browser.close()
  }
}, 30_000)
