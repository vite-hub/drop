import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../../app/components/viewer/ViewerLightbox.vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "lightbox", inlineTemplate: true }).content
const component = transpileModule(script, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText

test(
  "drawing a photo region skips unchanged pins and keeps them interactive after updates",
  { timeout: 30_000 },
  async ({ onTestFinished }) => {
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await browser.newPage()
    await page.setContent(`<style>
    .relative { position: relative }
    .absolute { position: absolute }
    .inset-0 { inset: 0 }
    .contain-layout.contain-size { contain: layout size }
    .pointer-events-none { pointer-events: none }
    .pointer-events-auto { pointer-events: auto }
    .size-full { width: 100%; height: 100% }
  </style><div id="app"></div>`)
    await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
    const core = require.resolve("@vueuse/core")
    for (const path of [createRequire(core).resolve("@vueuse/shared"), core])
      await page.addScriptTag({ path: path.replace("index.js", "index.iife.js") })
    await page.addScriptTag({
      content: `
    Object.assign(window, Vue)
    const { usePreferredReducedMotion, onKeyStroke, useEventListener } = VueUse
    const exports = {}, require = () => Vue
    ${component}
    window.reads = 0
    window.comments = shallowRef([{ id: 'a', n: 1, get ox() { window.reads++; return 100 }, oy: 100, ow: 50, oh: 50 }])
    createApp(() => h(exports.default, {
      comments: comments.value, canComment: true, alt: 'Photo',
      src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"/>',
      onPick: area => window.area = area, onThread: id => window.thread = id,
    })).component('UiButton', { template: '<button/>' }).mount('#app')
  `,
    })
    const photo = await page.locator("img").boundingBox()
    const pin = page.getByRole("button", { name: "Comment 1" })
    await pin.waitFor()
    const reads = await page.evaluate(() => window.reads)
    assert.ok(reads > 0)
    await page.mouse.move(photo.x + photo.width * 0.25, photo.y + photo.height * 0.25)
    await page.mouse.down()
    await page.mouse.move(photo.x + photo.width * 0.75, photo.y + photo.height * 0.75, { steps: 6 })
    await page.mouse.up()
    assert.deepEqual(await page.evaluate(() => window.area), { ox: 250, oy: 250, ow: 500, oh: 500 })
    assert.equal(await page.evaluate(() => window.reads), reads)
    await pin.focus()
    await page.evaluate(() => {
      window.comments.value = [{ id: "a", n: 1, ox: 500, oy: 100, ow: 0, oh: 0, resolved: true }]
    })
    assert.ok(await pin.evaluate((el) => el === document.activeElement && el.style.left === "50%"))
    await page.keyboard.press("Enter")
    assert.equal(await page.evaluate(() => window.thread), "a")
  },
)
