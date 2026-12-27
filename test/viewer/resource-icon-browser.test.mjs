import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
import { faviconUrl } from "../../shared/resources.ts"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../../app/components/viewer/ViewerResourceIcon.vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "resource-icon", inlineTemplate: true }).content
const component = transpileModule(script, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText

test("related links load icons as they scroll into view", { timeout: 120_000 }, async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  const requested = new Set()
  await page.route("https://drop.test/**", (route) => {
    requested.add(new URL(route.request().url()).pathname)
    return route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>',
    })
  })
  await page.setContent(`<base href="https://drop.test/"><style>
    #app { height: 128px; overflow: auto }
    .size-4 { display: block; width: 16px; height: 16px; margin-bottom: 16px }
  </style><div id="app"></div>`)
  await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
  const core = require.resolve("@vueuse/core")
  for (const path of [createRequire(core).resolve("@vueuse/shared"), core])
    await page.addScriptTag({ path: path.replace("index.js", "index.iife.js") })
  const links = Array.from({ length: 40 }, (_, i) => `https://site${i}.com/path`)
  await page.addScriptTag({
    content: `
    Object.assign(window, Vue, VueUse)
    const paths = ${JSON.stringify(Object.fromEntries(links.map((url) => [url, faviconUrl(url)])))}
    const exports = {}, require = id => id === "vue" ? Vue : { faviconUrl: url => paths[url] }
    ${component}
    createApp(() => Object.keys(paths).map(url => h(exports.default, { url }))).mount("#app")
  `,
  })
  const loaded = (index) => page.waitForFunction((i) => document.querySelector("#app").children[i].naturalWidth, index)
  await loaded(3)
  assert.ok(requested.size <= 5, `requested ${requested.size} icons for four visible links`)
  await page.locator("#app > :last-child").scrollIntoViewIfNeeded()
  await loaded(39)
  assert.ok(!requested.has(faviconUrl(links[20])))
})
