import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { MAX_APP_FILES } from "../../shared/quotas.ts"

test("the native page picker follows navigation and selects the last page of a full app", async ({
  onTestFinished,
}) => {
  const viewer = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
  const markup = viewer.match(/<select\s+v-if="pages.length > 1"[\s\S]*?<\/select>/)?.[0]
  assert.ok(markup)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div id="app"></div>')
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve("vue/dist/vue.global.prod.js") })
  const paths = Array.from({ length: MAX_APP_FILES }, (_, i) => (i ? `docs/page ${i}.html` : "index.html"))
  await page.evaluate(
    ({ markup, paths }) => {
      window.viewer = window.Vue.createApp({
        template: markup,
        data: () => ({ page: paths[0], pages: paths }),
      }).mount("#app")
    },
    { markup, paths },
  )
  const picker = page.getByRole("combobox", { name: "App page" })
  assert.deepEqual(await picker.locator("option").allTextContents(), paths)
  await picker.selectOption(paths.at(-1))
  assert.equal(await page.evaluate(() => window.viewer.page), paths.at(-1))
  await page.evaluate(() => {
    window.viewer.page = window.viewer.pages[1]
  })
  assert.equal(await picker.inputValue(), paths[1])
  await page.evaluate(() => {
    window.viewer.pages = ["index.html"]
  })
  assert.equal(await picker.count(), 0)
})
