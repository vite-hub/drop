import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { test, vi } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { renderMarkdownCached } from "../../server/utils/markdown-document.ts"
import { migrate, reset } from "../cost/harness.mjs"

migrate()

test("following a comment switches weeks without losing the inline vote", async () => {
  reset()
  const source = `::calendar
:::event{#prints at="2026-12-17" title="Prints"}
First proof.

#footer
::::poll{#print-choice}
Ready to print?

- [ ] Yes
- [ ] Revise
::::
:::
:::event{#covers at="2027-01-01" title="Covers"}
Choose the paper.
:::
::`
  const { html } = await renderMarkdownCached("calendar-anchor.md", async () => source)
  const shell = readFileSync(new URL("../../shared/document-shell.css", import.meta.url), "utf8")
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
    await page.clock.setFixedTime(new Date("2026-12-17T12:00:00Z"))
    vi.stubGlobal("location", { origin: "https://drop.test" })
    const document = planDocument("markdown", source, false, html)
      .replace("</head>", `<style>${shell}</style></head>`)
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
    await page.route("https://drop.test/", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${document}" style="width:100%;height:800px"></iframe>
        <script>window.votes = []; addEventListener("message", e => { if (e.data?.type === "comark-quiz:answer") window.votes.push(e.data.detail.id) })</script>`,
      }),
    )
    await page.goto("https://drop.test/")
    page.setDefaultTimeout(5000)
    const frame = page.frameLocator("iframe")
    await frame.locator(".ccal-card").first().waitFor({ timeout: 4000 })
    assert.ok((await frame.locator(".ccal").boundingBox()).width > 1200)
    await page.evaluate(() =>
      frames[0].postMessage(
        {
          type: "comark-quiz:state",
          detail: { answers: {}, results: {}, voting: { open: true } },
        },
        "*",
      ),
    )
    await frame.locator(".cqz-option", { hasText: "Yes" }).click()
    await page.waitForFunction(() => window.votes.length === 1)
    const target = frame.locator("#covers")
    assert.equal(await target.isVisible(), false)
    await page.evaluate(() => {
      frames[0].postMessage(
        {
          __drop: true,
          type: "markers",
          markers: [
            {
              id: "c1",
              n: 1,
              kind: "text",
              selector: "#covers",
              quote: "Choose the paper.",
              author: "Reader",
              body: "Comment",
              replies: 0,
            },
          ],
        },
        "*",
      )
      frames[0].postMessage({ __drop: true, type: "focus", id: "c1" }, "*")
    })
    await target.waitFor({ state: "visible", timeout: 4000 })
    assert.equal(await frame.locator(".ccal-card[aria-pressed=true] .ccal-title").textContent(), "Covers")
    await frame.getByRole("button", { name: "Previous event" }).click()
    assert.equal(await frame.locator('[data-quiz-id="print-choice"]').getAttribute("data-state"), "voted")
    assert.deepEqual(await page.evaluate(() => window.votes), ["print-choice"])
  } finally {
    vi.unstubAllGlobals()
    await browser.close()
  }
}, 30_000)
