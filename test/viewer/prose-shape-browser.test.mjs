import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"

const command = "pnpm run build && pnpm run lint && pnpm run typecheck && pnpm run doctor"
const english =
  "The deploy finished at 14:02, but the worker didn't start, because its binding was missing from the new config; however, nobody noticed until 3.5% of requests failed (most of them from the EU region, which still runs the old build)."
const body = `<p id="command" style="width:490px;font-size:16px">Run <code>${command.replaceAll("&", "&amp;")}</code> before shipping the release.</p>
<p id="prose">Ship it (after the final check) today.</p>
<p>${english}</p>`

async function preview(browser, content, shape = false) {
  const html = planDocument("markdown", "", false, content, 0, "readable", false, undefined, shape)
  const escaped = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } })
  await page.route("**/*", (route) =>
    route.request().isNavigationRequest() && route.request().url() === "https://drop.test/"
      ? route.fulfill({
          contentType: "text/html",
          body: `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
              <iframe sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}"></iframe>
              <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) posts.push(e.data); });
              window.tell = (message) => frames[0].postMessage({ __drop: true, ...message }, "*");</script>`,
        })
      : route.abort(),
  )
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => posts.some((message) => message.type === "ready"))
  await page.waitForFunction(() => posts.some((message) => message.type === "shape-fits"))
  const fits = await page.evaluate(() => posts.find((message) => message.type === "shape-fits").fits)
  return { page, frame: page.frames()[1], fits }
}

test("shape prose leaves inline code intact and points and areas on permanent content", async () => {
  const browser = await chromium.launch()
  try {
    const { page, frame, fits } = await preview(browser, body, true)
    assert.equal(fits, true)
    assert.equal(await frame.locator("#command code").innerHTML(), command.replaceAll("&", "&amp;"))
    assert.equal(await frame.locator("#command > drop-break").count(), 1)

    const indent = await frame
      .locator("#prose drop-break")
      .first()
      .evaluate((marker) => {
        const range = new Range()
        range.setStart(marker.nextSibling, 0)
        range.setEnd(marker.nextSibling, 1)
        const text = range.getBoundingClientRect()
        return { x: marker.parentElement.getBoundingClientRect().left + 3, y: (text.top + text.bottom) / 2 - 4 }
      })
    await page.evaluate(() => tell({ type: "tool", tool: "comment", pointComments: true }))
    await frame.locator("drop-comments .draw").waitFor()
    await page.mouse.click(indent.x, indent.y)
    await page.mouse.move(indent.x, indent.y)
    await page.mouse.down()
    await page.mouse.move(indent.x + 8, indent.y + 8, { steps: 3 })
    await page.mouse.up()
    await page.waitForFunction(() => posts.filter((message) => message.type === "area").length === 2)
    const [point, area] = await page.evaluate(() => posts.filter((message) => message.type === "area"))
    assert.equal(point.selector, "#prose")
    assert.equal(point.ow, 0)
    assert.equal(area.selector, "#prose")
    assert.ok(area.ow > 0 && area.oh > 0)

    await page.evaluate(
      (markers) => {
        tell({ type: "tool", tool: "browse" })
        tell({ type: "shape", on: false })
        tell({ type: "markers", markers })
      },
      [point, area].map(({ selector, ox, oy, ow, oh }, index) => ({
        id: `comment-${index}`,
        n: index + 1,
        kind: "area",
        selector,
        ox,
        oy,
        ow,
        oh,
      })),
    )
    await frame.locator("#prose drop-break").first().waitFor({ state: "detached" })
    await frame.locator('[data-slot="comment-mark-pin"][data-id="comment-0"]').waitFor()
    await frame.locator('[data-slot="comment-mark-area"][data-for="comment-1"]').waitFor()
  } finally {
    await browser.close()
  }
}, 30_000)

test("inline code alone does not make the document eligible", async () => {
  const browser = await chromium.launch()
  try {
    const sql =
      "SELECT customer_id AS id FROM customer AS c WHERE c.active IS true AND c.id IS NOT NULL OR c.name IS NULL; ".repeat(
        4,
      )
    const { fits } = await preview(browser, `<p><code>${sql}</code></p>`)
    assert.equal(fits, false)
  } finally {
    await browser.close()
  }
}, 30_000)
