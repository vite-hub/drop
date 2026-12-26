import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../../app/components/viewer/ViewerGallery.vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "gallery", inlineTemplate: true }).content
const component = transpileModule(script, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText

test(
  "the photo strip loads nearby originals and follows scrolling and keyboard navigation",
  { timeout: 120_000 },
  async ({ onTestFinished }) => {
    const browser = await chromium.launch()
    onTestFinished(() => browser.close())
    const page = await browser.newPage()
    const requested = new Set()
    await page.route("https://gallery.test/**", (route) => {
      requested.add(Number(new URL(route.request().url()).pathname.slice(1)))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      })
    })
    await page.setContent(`<style>
    .overflow-x-auto { display: flex; gap: 4px; width: 220px; overflow-x: auto }
    a { flex: none; width: 40px; height: 28px }
    img { width: 100%; height: 100% }
  </style><div id="app"></div>`)
    await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
    const core = require.resolve("@vueuse/core")
    for (const path of [createRequire(core).resolve("@vueuse/shared"), core])
      await page.addScriptTag({ path: path.replace("index.js", "index.iife.js") })
    await page.addScriptTag({
      content: `
    Object.assign(window, Vue)
    const { useEventListener, useIntersectionObserver, useTemplateRefsList } = VueUse
    const exports = {}, require = () => Vue
    ${component}
    window.items = reactive(Array.from({ length: 100 }, (_, id) => ({ id: String(id), title: String(id), thumbnail: 'https://gallery.test/' + id })))
    const at = ref(50)
    createApp(() => h(exports.default, { items, at: at.value, to: item => '/' + item.id, onStep: by => at.value += by }))
      .component('NuxtLink', { template: '<a><slot/></a>' })
      .component('UiTooltip', { template: '<slot/>' })
      .component('Icon', { template: '<i/>' })
      .mount('#app')
  `,
    })
    const loaded = (id) =>
      page.waitForFunction((id) => document.querySelector(`a[aria-label="${id}"] img`)?.naturalWidth, id)
    await Promise.all([48, 50, 52].map(loaded))
    assert.ok(requested.size <= 9, `downloaded ${requested.size} originals for five visible photos`)
    await page.evaluate(() => {
      window.items[50].thumbnail = "https://gallery.test/101"
    })
    await page.waitForFunction(() => document.querySelector("a[aria-current] img")?.currentSrc.endsWith("/101"))
    await page.locator("a").last().scrollIntoViewIfNeeded()
    await loaded(99)
    await page.keyboard.press("ArrowRight")
    await page.locator('a[aria-current="page"][aria-label="51"]').waitFor()
    await loaded(51)
    assert.ok(!requested.has(0))
  },
)
