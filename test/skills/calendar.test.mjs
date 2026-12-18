import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { migrate, reset } from "../cost/harness.mjs"

const { docQuestionIds, lintMarkdown, renderMarkdownCached, rendererScripts } =
  await import("../../server/utils/markdown-document.ts")
const { quizBlocks } = await import("../../server/utils/answers.ts")

migrate()
beforeEach(reset)

const markdown = `::calendar{tz="Europe/Madrid" lang="es"}
:::event{#proof at="2026-12-17T17:23" title="Prints" status="Por aprobar"}
#summary
**Proofs**

#default
::::post{author="North Studio" platform="x"}
[First proof](https://example.com/print)

![Winter](/f/winter.png)
::::

#footer
::::poll{#approve}
Print?

- [ ] Yes
- [ ] Revise
::::
:::
:::event{at="2026-12-17" title="Notes"}
Pick a time.
:::
::`

test("a calendar keeps its poll inline and only uses scripts allowed by the viewer", async () => {
  assert.deepEqual(await lintMarkdown(markdown), [])
  const { html } = await renderMarkdownCached("calendar.md", async () => markdown)
  assert.match(html, /class="ccal" data-comark-frame data-wide/)
  assert.match(html, /id="proof" data-at="2026-12-17T17:23" data-summary="Proofs"/)
  assert.match(html, /class="csl" data-platform="x"/)
  assert.match(html, /href="https:\/\/example.com\/print"/)
  assert.match(html, /src="\/f\/winter.png"/)
  assert.equal(html.match(/data-quiz-id="approve"/g)?.length, 1)
  assert.equal(quizBlocks(html).get("approve")?.keys.size, 2)
  assert.deepEqual(await docQuestionIds(markdown + "\n\n::poll{#review}\nReview?\n\n- [ ] Now\n- [ ] Later\n::"), [
    "review",
  ])
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.ok(scripts.length >= 2)
  const allowed = await rendererScripts()
  for (const [, script] of scripts) assert.ok(allowed.includes(script))
})

test("reports invalid local dates before publication", async () => {
  const issues = await lintMarkdown(markdown.replace("2026-12-17T17:23", "2026-02-30"))
  assert.ok(issues.some(({ rule, severity }) => rule === "comark/calendar/invalid-event" && severity === "error"))
})
