import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { placeQuestions } from "../../server/utils/doc-questions.ts"
import { migrate, reset } from "../cost/harness.mjs"
const { lintMarkdown, renderMarkdownCached, rendererScripts } = await import("../../server/utils/markdown-document.ts")

migrate()
beforeEach(reset)

const render = async (name, source) => (await renderMarkdownCached(name, async () => source)).html
const scripts = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, script]) => script)

const PHOTOS = `# A trip in photos

![A lake at dawn](https://example.com/lake.jpg)
**Day 1.** The lake by the cabin.

::gallery{columns=3}
![A street market](https://example.com/market.jpg)
**Day 2.** The market.

![A temple roof](https://example.com/roof.jpg "Day 3. The temple.")

![A boat on a river](https://example.com/boat.jpg)
::
`

test("a line under an image is its caption: one figure, with the line in its figcaption", async () => {
  const html = await render("line-caption.md", PHOTOS)
  assert.match(
    html,
    /<figure[^>]*>\s*<img[^>]*src="https:\/\/example\.com\/lake\.jpg"[^>]*>\s*<figcaption[^>]*>\s*<strong>Day 1\.<\/strong> The lake by the cabin\.\s*<\/figcaption>\s*<\/figure>/,
  )
  assert.doesNotMatch(html, /unsupported-component/)
})

test("a doc with ::gallery and a poll of picture cards publishes: the lint knows both", async () => {
  const poll =
    "::poll{#album multiple columns}\nWhich?\n\n- [ ] ![A lake](https://example.com/lake.jpg) The lake\n- [ ] ![A boat](https://example.com/boat.jpg) The boat\n::\n"
  assert.deepEqual(await lintMarkdown(`${PHOTOS}\n${poll}`), [])
})

test("::gallery renders its photos as captioned cells that open in the zoom, from scripts the CSP allows", async () => {
  const html = await render("gallery.md", PHOTOS)
  assert.doesNotMatch(html, /unsupported-component|render-error/)
  const cells = [...html.matchAll(/<figure class="cc-cell"[^>]*>([\s\S]*?)<\/figure>/g)].map(([, cell]) => cell)
  assert.equal(cells.length, 3)
  assert.match(cells[0], /<figcaption[^>]*>\s*<strong>Day 2\.<\/strong> The market\.\s*<\/figcaption>/)
  assert.match(cells[1], /<figcaption[^>]*>\s*Day 3\. The temple\.\s*<\/figcaption>/)
  assert.match(html, /data-zoom-gallery/)
  const inline = scripts(html)
  assert.ok(inline.length > 0, "the gallery's zoom needs its runtime")
  const allowed = await rendererScripts()
  for (const script of inline) assert.ok(allowed.includes(script), "every renderer script is allowed by the CSP")
})

test("a poll with columns renders picture cards inside Drop's question box", async () => {
  const html = await render(
    "cards.md",
    `Intro.

::poll{#album multiple columns=3}
Which photos go in the album?

- [ ] ![A lake at dawn](https://example.com/lake.jpg) The lake
- [ ] ![A street market](https://example.com/market.jpg) The market
- [ ] ![A temple roof](https://example.com/roof.jpg) The temple
::
`,
  )
  assert.doesNotMatch(html, /unsupported-component|render-error/)
  assert.match(html, /data-drop-poll="album"/)
  assert.equal([...html.matchAll(/<img[^>]*src="https:\/\/example\.com\/(lake|market|roof)\.jpg"/g)].length, 3)
  const allowed = await rendererScripts()
  for (const script of scripts(html)) assert.ok(allowed.includes(script), "every renderer script is allowed by the CSP")
})

test("inline questions stay on their own side of visible content", async () => {
  const poll = (id) => `::poll{#${id} columns}\nWhich?\n\n- [ ] One\n- [ ] Two\n::\n`
  const gallery = "::gallery\n![A lake](https://example.com/lake.jpg)\n\n![A boat](https://example.com/boat.jpg)\n::"
  const html = await render(
    "question-gaps.md",
    `Intro.\n\n${poll("first")}\nBetween questions.\n\n${gallery}\n\n${poll("second")}\nEnd.`,
  )
  const decisions = ["first", "second"].map((id) => ({ id, question: "Which?" }))
  assert.match(
    placeQuestions(html, decisions),
    /data-question="first"[\s\S]*Between questions\.[\s\S]*data-zoom-gallery[\s\S]*data-question="second"/,
  )
})

for (const tag of ["style", "script"]) {
  test(`question grouping skips ${tag} blocks without crossing visible content`, () => {
    const poll = (id) => `<div class="drop-doc-poll" data-drop-poll="${id}"></div><!--/drop-doc-poll-->`
    const block = `<${tag}>/* 1 < 2 */</${tag}>`
    const decisions = ["first", "second"].map((id) => ({ id, question: "Which?" }))
    const adjacent = placeQuestions(`${poll("first")}${block}${poll("second")}`, decisions)
    assert.match(adjacent, /data-question="first">(?:(?!<\/button>).)*<\/button><button[^>]*data-question="second"/)
    const separated = placeQuestions(`${poll("first")}${block}<p>Visible</p>${block}${poll("second")}`, decisions)
    assert.match(separated, /data-question="first"[\s\S]*<p>Visible<\/p>[\s\S]*data-question="second"/)
  })
}
