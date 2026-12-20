import assert from "node:assert/strict"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite-plus"
import { expect, test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
import { transpileModule, ModuleKind } from "typescript"

const root = fileURLToPath(new URL("../../node_modules/.cache/pdf-browser/", import.meta.url))
const pdfPages = fileURLToPath(new URL("../../app/utils/pdf-pages.ts", import.meta.url))
const source = readFileSync(new URL("../../app/components/viewer/ViewerPdf.client.vue", import.meta.url), "utf8")
const { descriptor } = parse(source)
rmSync(root, { force: true, recursive: true })
mkdirSync(root, { recursive: true })
writeFileSync(
  `${root}viewer.js`,
  transpileModule(compileScript(descriptor, { id: "pdf", inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText,
)
writeFileSync(
  `${root}index.html`,
  '<style>.pdf-pane { position: absolute; inset: 0; overflow: auto }</style><div id="app"></div><script type="module" src="/main.js"></script>',
)
writeFileSync(
  `${root}main.js`,
  `
import * as Vue from "vue"
import * as VueUse from "@vueuse/core"
import * as pdfPages from "/@fs${pdfPages}"
import Viewer from "./viewer.js"
Object.assign(window, Vue, VueUse, pdfPages)
window.useNotify = () => ({ alert: console.error })
window.reportClientError = console.error
const add = document.addEventListener.bind(document)
window.copySignals = []
document.addEventListener = (type, fn, options) => {
  if (type === "copy") copySignals.push(options?.signal)
  return add(type, fn, options)
}
window.openObjectUrls = new Set()
const createObjectURL = URL.createObjectURL.bind(URL)
const revokeObjectURL = URL.revokeObjectURL.bind(URL)
URL.createObjectURL = (blob) => {
  const url = createObjectURL(blob)
  window.openObjectUrls.add(url)
  return url
}
URL.revokeObjectURL = (url) => {
  window.openObjectUrls.delete(url)
  revokeObjectURL(url)
}
const component = Vue.ref()
const visible = Vue.ref(true)
window.pdfComments = Vue.shallowRef([])
window.pdfSource = Vue.ref("/fixture.pdf")
window.unmount = async () => { visible.value = false; await Vue.nextTick() }
window.snapshot = () => component.value.pageAt()
window.holdSnapshot = async () => {
  const pending = Promise.withResolvers()
  const draw = window.drawPage
  window.drawPage = async (...args) => {
    window.drawPage = draw
    const canvas = await draw(...args)
    return new Promise((resolve) => pending.resolve(() => resolve(canvas)))
  }
  const first = snapshot()
  const finish = await pending.promise
  return () => {
    finish()
    return first
  }
}
const app = Vue.createApp({ render: () => visible.value ? Vue.h(Viewer, {
  comments: window.pdfComments.value, ref: component, src: window.pdfSource.value, title: "JPEG2000", canComment: true,
}) : null })
for (const name of ["UiTooltip", "UiButton", "UiSeparator", "Icon"]) {
  app.component(name, { setup: (_, { slots }) => () => Vue.h("span", slots.default?.()) })
}
app.mount("#app")
`,
)

// Generated locally with ffmpeg's JPEG2000 encoder: a solid red image, embedded with /JPXDecode.
const fixture = readFileSync(new URL("./fixtures/jpx.pdf", import.meta.url))

test("ViewerPdf defers pdf_viewer.css to dynamic import", () => {
  assert.doesNotMatch(source, /^import\s+["']pdfjs-dist\/web\/pdf_viewer\.css["']/m)
  assert.match(source, /import\(["']pdfjs-dist\/web\/pdf_viewer\.css["']\)/)
})

test(
  "PDF image decoders render pages and comment snapshots, and unmount releases listeners and canvases",
  { timeout: 60_000 },
  async () => {
    const server = await createServer({
      configFile: false,
      root,
      logLevel: "warn",
      optimizeDeps: { noDiscovery: true },
      resolve: { dedupe: ["vue"] },
      server: { host: "127.0.0.1", port: 0 },
    })
    const browser = await chromium.launch()
    try {
      await server.listen()
      const page = await browser.newPage()
      await page.route("**/{fixture,updated}.pdf", (route) =>
        route.fulfill({ contentType: "application/pdf", body: fixture }),
      )
      // Serve the same directory registered as a Nitro public asset in nuxt.config.ts.
      await page.route("**/vendor/pdfjs/wasm/*", (route) =>
        route.fulfill({
          path: fileURLToPath(
            new URL(
              `../../node_modules/pdfjs-dist/wasm/${new URL(route.request().url()).pathname.split("/").at(-1)}`,
              import.meta.url,
            ),
          ),
          contentType: route.request().url().endsWith(".wasm") ? "application/wasm" : "text/javascript",
        }),
      )
      await page.route("**/broken.pdf", (route) => route.fulfill({ contentType: "application/pdf", body: "invalid" }))
      await page.goto(server.resolvedUrls.local[0])
      await page.waitForFunction(() => {
        const canvas = document.querySelector(".page canvas")
        if (!canvas) return false
        const pixel = canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
        return pixel[0] > 180 && pixel[1] < 100 && pixel[2] < 100
      })
      assert.deepEqual(
        await page.evaluate(async () => {
          const sheet = document.querySelector(".page")
          const style = window.getComputedStyle
          let reads = 0
          window.getComputedStyle = (element, ...args) => {
            if (element === sheet) reads++
            return style(element, ...args)
          }
          try {
            window.pdfComments.value = [250, 750].map((x, i) => ({
              id: String(i),
              n: i + 1,
              pdfPage: 1,
              ox: x,
              oy: 500,
              ow: 100,
              oh: 200,
            }))
            await window.nextTick()
            const pins = [...document.querySelectorAll(".pdf-pin")]
            const areas = [...document.querySelectorAll(".pdf-area")]
            return {
              reads,
              pins: pins.length,
              areas: areas.length,
              aligned: pins.every(
                (pin, i) => pin.style.left === areas[i].style.left && pin.style.top === areas[i].style.top,
              ),
              spaced:
                Math.abs(parseFloat(pins[1].style.left) - parseFloat(pins[0].style.left) - sheet.clientWidth / 2) <
                0.01,
            }
          } finally {
            window.getComputedStyle = style
            window.pdfComments.value = []
          }
        }),
        { reads: 1, pins: 2, areas: 2, aligned: true, spaced: true },
      )
      assert.equal(
        await page.evaluate(async () => {
          const still = await snapshot()
          const img = new Image()
          img.src = still.src
          await img.decode()
          const canvas = document.createElement("canvas")
          canvas.width = img.width
          canvas.height = img.height
          const ctx = canvas.getContext("2d")
          ctx.drawImage(img, 0, 0)
          const pixel = ctx.getImageData(img.width / 2, img.height / 2, 1, 1).data
          return (
            still.src.startsWith("blob:") &&
            window.openObjectUrls.has(still.src) &&
            pixel[0] > 180 &&
            pixel[1] < 100 &&
            pixel[2] < 100 &&
            still.file.size > 0
          )
        }),
        true,
      )
      assert.deepEqual(
        await page.evaluate(async () => {
          const finish = await holdSnapshot()
          const latest = await snapshot()
          return [(await finish()) === null, window.openObjectUrls.has(latest.src)]
        }),
        [true, true],
      )
      const workers = page.workers().length
      const pending = Promise.withResolvers()
      await page.route("**/pending.pdf", (route) => pending.resolve(route))
      assert.equal(
        await page.evaluate(async () => {
          const finish = await holdSnapshot()
          window.pdfSource.value = "/pending.pdf"
          window.pdfComments.value = [{ id: "new", n: 1, pdfPage: 1, ox: 500, oy: 500 }]
          await window.nextTick()
          return (await finish()) === null
        }),
        true,
      )
      const stalled = await pending.promise
      assert.equal(page.workers().length, workers + 1)
      assert.equal(await page.evaluate(() => snapshot()), null)
      await page.evaluate(() => {
        window.reportClientError = (_, error) => {
          window.loadError = error.name
        }
        window.pdfSource.value = "/broken.pdf"
      })
      await page.waitForFunction(() => window.loadError === "InvalidPDFException")
      await expect.poll(() => page.workers().length).toBe(workers)
      await stalled.abort()
      assert.equal(await page.evaluate(() => snapshot()), null)
      assert.equal(await page.locator(".pdf-pin").count(), 0)
      await page.evaluate(() => {
        window.pdfSource.value = "/updated.pdf"
      })
      await page.locator(".pdf-pin").waitFor()
      assert.equal(await page.evaluate(async () => (await snapshot()).file.size > 0), true)
      assert.equal(
        await page.evaluate(async () => {
          const pane = document.querySelector(".pdf-pane")
          const canvases = [...pane.querySelectorAll("canvas")]
          const signals = [...copySignals]
          await unmount()
          return (
            window.openObjectUrls.size === 0 &&
            signals.length > 0 &&
            signals.every((signal) => signal.aborted) &&
            pane.querySelectorAll("canvas").length === 0 &&
            canvases.length > 0 &&
            canvases.every((canvas) => !canvas.isConnected && !pane.contains(canvas))
          )
        }),
        true,
      )
    } finally {
      await browser.close()
      await server.close()
    }
  },
)
