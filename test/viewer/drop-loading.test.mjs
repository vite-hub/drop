import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { parse } from "vue/compiler-sfc"
import { test } from "vite-plus/test"

const require = createRequire(import.meta.url)

test("switching Drops shows loading until the new detail or a real error arrives", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div id="app"></div>')
  await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
  for (const [path, me] of [
    ["d/[id]/[[slug]]", null],
    ["d/[id]/[[slug]]", {}],
    ["drops/[id]", {}],
  ]) {
    const source = readFileSync(new URL(`../../app/pages/${path}.vue`, import.meta.url), "utf8")
    const template = parse(source).descriptor.template.content
    await page.evaluate(
      ({ template, me }) => {
        const { createApp, reactive, defineAsyncComponent } = window.Vue
        const drop = reactive({ data: {}, error: {}, status: { value: "pending" } })
        window.drop = drop
        window.app = createApp({
          template,
          components: {
            Workspace: { template: "<slot />" },
            WorkspacePanel: { template: '<slot name="body" />' },
            ContentUnavailable: { props: ["status"], template: "<p>Unavailable {{ status }}</p>" },
            LazyDropViewer: defineAsyncComponent(
              () =>
                new Promise((resolve) => {
                  window.loadViewer = () => resolve({ props: ["drop"], template: "<p>{{ drop.title }}</p>" })
                }),
            ),
          },
          setup: () => ({
            me,
            presenting: false,
            drop,
            viewerKey: 1,
            shortcutsLoaded: false,
            waiting: false,
            here: "/",
          }),
        })
        window.app.mount("#app")
      },
      { template, me },
    )
    assert.equal(await page.locator("#app").innerText(), "Loading Drop…")
    await page.evaluate(() => {
      window.drop.error.value = { status: 404 }
    })
    assert.equal(await page.locator("#app").innerText(), "Unavailable 404")
    await page.evaluate(() => {
      window.drop.error.value = undefined
      window.drop.data.value = { title: "Next document" }
    })
    assert.equal(await page.locator("#app").innerText(), "Loading Drop…")
    await page.evaluate(() => window.loadViewer())
    await page.getByText("Next document").waitFor()
    await page.evaluate(() => window.app.unmount())
  }
})

test("authored pages become visible even when the annotation script cannot run", async ({ onTestFinished }) => {
  const { FRAME_HOST_HTML } = await import("../../server/utils/content-origin.ts")
  const { injectRuntime } = await import("../../shared/plan-runtime.ts")
  const { parseFrameMessage } = await import("../../shared/frame-messages.ts")
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  for (const blocked of [false, true]) {
    const page = await browser.newPage()
    const csp = blocked ? `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">` : ""
    const script = blocked ? "" : '<script src="https://slow.example/chart.js"></script>'
    const html = injectRuntime(`<html><head>${csp}</head><body><p>Readable</p>${script}</body></html>`, false, 0, true)
    await page.route("https://slow.example/chart.js", () => {})
    await page.route("https://content.example/", (route) =>
      route.fulfill({ contentType: "text/html", body: FRAME_HOST_HTML }),
    )
    await page.evaluate((html) => {
      window.events = []
      const frame = document.createElement("iframe")
      addEventListener("message", ({ source, data }) => {
        if (source !== frame.contentWindow || !data?.__drop) return
        window.events.push(data)
        if (data.type === "host") source.postMessage({ __drop: true, type: "document", html }, "*")
      })
      frame.src = "https://content.example/"
      document.body.append(frame)
    }, html)
    await page.frameLocator("iframe").getByText("Readable").waitFor({ timeout: 3000 })
    await page.waitForFunction(() => window.events.some((event) => event.type === "document-visible"), null, {
      timeout: 3000,
    })
    const events = (await page.evaluate(() => window.events)).map(parseFrameMessage)
    assert.ok(events.some((event) => event?.type === "document-visible"))
    assert.ok(!events.some((event) => event?.type === "ready"))
    await page.close()
  }
}, 30_000)
