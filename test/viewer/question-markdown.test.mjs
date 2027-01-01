import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { h } from "vue"
import { renderToString } from "vue/server-renderer"
import { QuestionMarkdown } from "../../app/components/viewer/question-markdown.ts"

const renderQuestionMarkdown = (body, names) => renderToString(h(QuestionMarkdown, { body, names }))

test("question replies render Markdown and keep authored line breaks", async () => {
  const html = await renderQuestionMarkdown(
    "**ETA:** Friday\nOwner: `Sam`\n\n[Issue](https://example.com/issue) or [the options](#options).",
  )
  assert.equal(
    html,
    '<div class="reply-markdown"><p><strong>ETA:</strong> Friday<br>Owner: <code>Sam</code></p>' +
      '<p><a href="https://example.com/issue" target="_blank" rel="noopener noreferrer">Issue</a> or <a href="#options">the options</a>.</p></div>',
  )
})

test("question replies do not render HTML, custom components, or remote images", async () => {
  const html = await renderQuestionMarkdown(
    '<iframe src="https://example.com/"></iframe>\n\n::custom-component\nHello\n::\n\n![Photo](https://example.com/photo.png)',
  )
  assert.match(html, /&lt;iframe/)
  assert.match(html, /::custom-component/)
  assert.doesNotMatch(html, /<(iframe|custom-component|img)\b/)
})

test("question replies link only to web destinations and email addresses", async () => {
  assert.doesNotMatch(await renderQuestionMarkdown("[download](data:text/plain,hello)"), /<a\b/)
  assert.doesNotMatch(await renderQuestionMarkdown("ftp://example.com/file"), /<a\b/)
  assert.match(await renderQuestionMarkdown("<sam@example.com>"), /href="mailto:sam@example\.com"/)
})

test("a mentioned name is marked in the text and left alone in code", async () => {
  const html = await renderQuestionMarkdown("Ask @Marta Ruiz, not `@Marta Ruiz`", [{ id: "marta", name: "Marta Ruiz" }])
  assert.match(html, /Ask <span data-slot="comment-mention">@Marta Ruiz<\/span>, not <code>@Marta Ruiz<\/code>/)
})

test("scheme-relative web links open in a new tab", async () => {
  const html = await renderQuestionMarkdown("[Docs](//example.com/docs)")
  assert.ok(html.includes('href="//example.com/docs" target="_blank" rel="noopener noreferrer"'))
})
