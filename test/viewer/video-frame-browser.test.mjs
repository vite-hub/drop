import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"

const require = createRequire(import.meta.url)
const viewer = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const start = viewer.indexOf("watchSyncEffect(", viewer.indexOf("const frameComments ="))
const preview = transpileModule(viewer.slice(start, viewer.indexOf("const pdfRef =")), {
  compilerOptions: { module: ModuleKind.ESNext },
})
const source = readFileSync(new URL("../../app/components/viewer/ViewerVideo.vue", import.meta.url), "utf8")
const handlers =
  source.slice(source.indexOf("let capture:"), source.indexOf("let savedAt")) +
  source.slice(source.indexOf("async function seek("), source.indexOf("const markers ="))
const { outputText } = transpileModule(handlers, { compilerOptions: { module: ModuleKind.ESNext } })
const clip = readFileSync(new URL("./fixtures/clip.webm", import.meta.url)).toString("base64")

test("a failed video releases the comment button without capturing its replacement", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent('<video><source type="video/webm"></video>')
    await page.evaluate(async () => {
      const source = document.querySelector("source")
      const failed = new Promise((resolve) => source.addEventListener("error", resolve, { once: true }))
      source.src = "data:video/webm;base64,AAAA"
      document.querySelector("video").load()
      await failed
    })
    await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
    await page.addScriptTag({
      content: `
        const video = { value: document.querySelector("video") }
        const ref = (value) => ({ value })
        const useTimeoutFn = () => ({})
        const useEventListener = (el, event, fn, options) => el.value.addEventListener(event, fn, options)
        const watch = (_, fn) => { window.onSourceChange = fn }
        const onBeforeUnmount = (fn) => { window.unmount = fn }
        const reportClientError = () => {}
        const clock = String
        const captured = [], alerts = []
        const emit = (_, frame) => captured.push(frame)
        const notify = { alert: (message) => alerts.push(message) }
        ${outputText}
        const scope = Vue.effectScope()
        const lightbox = Vue.ref(null)
        const openStill = scope.run(() => {
          const { watchSyncEffect } = Vue
          ${preview.outputText}
          return showFrame
        })
      `,
    })
    await page.evaluate(() => commentOnFrame())
    assert.deepEqual(await page.evaluate(() => [commenting.value, alerts.length]), [false, 1])

    await page.evaluate(() => commentOnFrame())
    assert.deepEqual(await page.evaluate(() => [commenting.value, alerts.length]), [false, 2])

    await page.evaluate(() => {
      document.querySelector("source").src += "#broken"
      onSourceChange()
      return commentOnFrame()
    })
    assert.deepEqual(await page.evaluate(() => [commenting.value, alerts.length]), [false, 3])

    await page.evaluate(async (clip) => {
      document.querySelector("source").src = "data:video/webm;base64," + clip
      onSourceChange()
      const pending = commentOnFrame()
      document.querySelector("source").src += "#replacement"
      onSourceChange()
      await pending
      await commentOnFrame()
    }, clip)
    assert.deepEqual(await page.evaluate(() => [captured.length, alerts.length]), [1, 3])
    assert.deepEqual(await page.evaluate(() => captured.map((frame) => frame.file.type)), ["image/png"])
    const previews = await page.evaluate(async () => {
      const frame = captured[0]
      const show = () => {
        openStill(frame)
        return lightbox.value.src
      }
      const readable = (src) =>
        fetch(src).then(
          () => true,
          () => false,
        )
      const first = show()
      const image = new Image()
      image.src = first
      await image.decode()
      const second = show()
      const replaced = await readable(first)
      const current = await readable(second)
      lightbox.value = null
      const closed = await readable(second)
      const last = show()
      scope.stop()
      return { replaced, current, closed, unmounted: await readable(last) }
    })
    assert.deepEqual(previews, { replaced: false, current: true, closed: false, unmounted: false })
    const cancelled = await page.evaluate(() => {
      const pending = frameAt(0.1)
      unmount()
      return pending
    })
    assert.equal(cancelled, null)
  } finally {
    await browser.close()
  }
}, 60_000)
