import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { test } from "vite-plus/test"

const require = createRequire(import.meta.url)
const viewer = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const markup = viewer.match(/<iframe\s+v-for="doc in docFrames\.frames\.value"[\s\S]*?\/>/)?.[0]
assert.ok(markup, "found the viewer's Markdown iframe template")

test("clicks reach the incoming document only after a cold handoff", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`
      <style>
        #app, #app > div { position: relative; width: 320px; height: 240px; }
        iframe { display: block; width: 100%; height: 100%; border: 0; }
        .relative { position: relative; }
        .absolute { position: absolute; inset: 0; }
      </style>
      <div id="app"></div>
    `)
    await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
    await page.evaluate((markup) => {
      const { createApp, ref } = window.Vue
      const doc = (key, title) => ({
        key,
        srcdoc: `<button onclick="parent.postMessage('${title}', '*')">${title}</button>`,
      })
      const outgoing = doc(1, "Outgoing")
      const incoming = doc(2, "Incoming")
      const docFrames = { frames: ref([outgoing]), shown: ref(1), top: ref(1), fading: ref(), bind() {}, load() {} }
      window.beginHandoff = () => {
        docFrames.frames.value = [outgoing, incoming]
        docFrames.shown.value = 2
      }
      window.finishHandoff = () => {
        docFrames.frames.value = [incoming]
        docFrames.top.value = 2
      }
      window.clicks = []
      document.querySelector("#app").addEventListener("click", () => window.clicks.push("Viewer"))
      addEventListener("message", (event) => window.clicks.push(event.data))
      createApp({
        template: `<div>${markup}</div>`,
        setup: () => ({
          docFrames,
          drop: { title: "Document" },
          frameScheme: undefined,
          frameAllow: () => undefined,
          previewSandbox: () => "allow-scripts",
        }),
      }).mount("#app")
    }, markup)

    const outgoing = page.frameLocator("iframe").first().locator("button")
    const box = await outgoing.boundingBox()
    assert.ok(box)
    const click = () => page.mouse.click(box.x + 5, box.y + 5)
    await click()
    await page.waitForFunction(() => window.clicks.includes("Outgoing"))

    await page.evaluate(() => window.beginHandoff())
    await page.frameLocator("iframe").nth(1).locator("button").waitFor()
    await click()
    assert.deepEqual(await page.evaluate(() => window.clicks), ["Outgoing", "Viewer"])

    await page.evaluate(() => window.finishHandoff())
    await click()
    await page.waitForFunction(() => window.clicks.includes("Incoming"))
    assert.deepEqual(await page.evaluate(() => window.clicks), ["Outgoing", "Viewer", "Incoming"])
  } finally {
    await browser.close()
  }
}, 30_000)
