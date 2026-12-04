import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { placeQuestions } from "../../server/utils/doc-questions.ts"
import { planDocument } from "../../shared/documents.ts"

test("long question text wraps without clipping the Answer cue on mobile", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 600 } })
    await page.route("**/*", (route) => route.abort())
    const question = `Should we rename https://drop.example/d/a1wb629mdm1c/q-535-landing-paso-7 to ${"longIdentifier".repeat(6)}?`
    const html = placeQuestions('<div class="drop-doc-poll" data-drop-poll="rename"></div><!--/drop-doc-poll-->', [
      { id: "rename", question },
    ])
    await page.setContent(planDocument("markdown", "", false, html))

    const row = page.getByRole("button", { name: `Question 1 ${question}`, exact: true })
    const { cueFits, textFits } = await row.evaluate((button) => {
      const cue = button.querySelector(".drop-question-go").getBoundingClientRect()
      const prompt = button.querySelector(".drop-question-text")
      return {
        cueFits: cue.right <= button.getBoundingClientRect().right,
        textFits: prompt.scrollWidth <= prompt.clientWidth,
      }
    })
    assert.ok(cueFits, "Answer stays inside the row")
    assert.ok(textFits, "the full prompt wraps inside its column")
  } finally {
    await browser.close()
  }
})
