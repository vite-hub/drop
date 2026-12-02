import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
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
      `<iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${document}" style="width:100%;height:800px"></iframe>`,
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
