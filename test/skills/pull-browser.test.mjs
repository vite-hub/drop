import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { renderMarkdownCached } from "../../server/utils/markdown-document.ts"
import { migrate, reset } from "../cost/harness.mjs"

migrate()
reset()

const pull = (path, line) => `::pull
\`\`\`\`diff
diff --git a/${path} b/${path}
--- a/${path}
+++ b/${path}
@@ -1 +1 @@
-before
+${line}
\`\`\`\`
::`

test("focusing a saved comment reveals its line in a folded pull file", async () => {
  const quote = "the saved comment target"
  const source = `${pull("first.txt", quote)}\n\n${pull("second.txt", "another change")}`
  const { html } = await renderMarkdownCached("pull-comment.md", async () => source)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 900 } })
    const document = planDocument("markdown", source, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(
      `<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}" style="width:100%;height:800px"></iframe>`,
    )
    const frame = page.frameLocator("iframe")
    const target = 'details.cd-pull-file[data-path="first.txt"] tr.cd-add'
    const line = frame.locator(target)
    await line.waitFor({ state: "attached" })
    const pulls = frame.locator("details.cd-pull")
    const file = line.locator("xpath=ancestor::details[contains(@class, 'cd-pull-file')]")
    assert.equal(await pulls.count(), 2)
    assert.equal(await pulls.first().getAttribute("open"), null)
    await file.evaluate((details) => {
      details.open = false
    })
    await page.evaluate(
      ({ selector, quote }) => {
        const send = (message) => frames[0].postMessage({ __drop: true, ...message }, "*")
        send({
          type: "markers",
          markers: [{ id: "c1", n: 1, kind: "text", selector, quote, author: "Reader", body: "Comment", replies: 0 }],
        })
        send({ type: "focus", id: "c1" })
      },
      { selector: target, quote },
    )
    await line.waitFor({ state: "visible", timeout: 5000 })
    assert.equal(await pulls.last().getAttribute("open"), null)
  } finally {
    await browser.close()
  }
})

// A comment on a diff line is saved as a selector that ends at its file's id. `pull-0.14.6.html` is the same pull as
// Drop rendered it with comark-ui 0.14.6, before the file browser, so each line's selector must find the same line now.
test("pins saved on a pull's lines before the comark-ui upgrade find the same lines", async () => {
  const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8")
  const { html } = await renderMarkdownCached("pull-old-pins.md", async () => fixture("pull-0.14.6.md"))
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const rowsOf = (markup) =>
      page.evaluate((markup) => {
        document.body.innerHTML = markup
        const rows = {}
        for (const file of document.querySelectorAll('details[id^="cd-"][id*="xfile"]')) {
          file.querySelectorAll(":scope > div > table > tbody > tr").forEach((row, at) => {
            const selector = `#${file.id} > div > table > tbody > tr:nth-of-type(${at + 1})`
            const line = document.querySelector(selector)
            rows[selector] = [line?.dataset.old, line?.dataset.new, line?.textContent]
          })
        }
        return rows
      }, markup)
    const before = await rowsOf(fixture("pull-0.14.6.html"))
    const after = await rowsOf(html)
    assert.equal(Object.keys(before).length, 27)
    assert.deepEqual(after, before)
    assert.deepEqual(before["#cd-1xfile3 > div > table > tbody > tr:nth-of-type(12)"], [
      undefined,
      "10",
      "+export const limit10 = 100",
    ])
  } finally {
    await browser.close()
  }
})

test("Export as PDF shows folded pull lines and preserves disclosure state", async () => {
  const quote = "the change to print"
  const source = `${pull("first.txt", quote)}\n\n${pull("second.txt", "another change")}`
  const { html } = await renderMarkdownCached("pull-print.md", async () => source)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const document = planDocument("markdown", source, false, html).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    await page.route("**/*", (route) => route.abort())
    await page.setContent(`<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}"></iframe>`)
    const frame = page.frameLocator("iframe")
    const line = frame.locator('details.cd-pull-file[data-path="first.txt"] tr.cd-add')
    const pulls = frame.locator("details.cd-pull")
    const file = line.locator("xpath=ancestor::details[contains(@class, 'cd-pull-file')]")
    await file.evaluate((details) => {
      details.open = false
    })
    await pulls.last().evaluate((details) => {
      details.open = true
    })
    assert.equal(await pulls.first().getAttribute("open"), null)
    assert.equal(await line.evaluate((row) => row.checkVisibility()), false)
    await line.evaluate((row) => {
      addEventListener("beforeprint", () => {
        row.dataset.printed = row.checkVisibility() ? row.textContent : "hidden"
      })
      addEventListener("afterprint", () => {
        row.dataset.printDone = ""
      })
    })
    await page.evaluate(() => frames[0].postMessage({ __drop: true, type: "print", title: "Pull" }, "*"))
    await frame.locator("[data-print-done]").waitFor({ state: "attached" })
    assert.ok((await line.getAttribute("data-printed")).includes(quote), "the diff line should be visible in print")
    assert.equal(await pulls.first().getAttribute("open"), null)
    assert.equal(await file.getAttribute("open"), null)
    assert.equal(await pulls.last().getAttribute("open"), "")
  } finally {
    await browser.close()
  }
})
