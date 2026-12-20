import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { afterAll, beforeAll, beforeEach, test } from "vite-plus/test"
import { deferPdfs, embeddedPdfPaths } from "../../shared/embedded-images.ts"
import { migrate, reset } from "../cost/harness.mjs"
const { COMPONENT_TAGS, lintMarkdown, parseMarkdown, renderMarkdownCached } =
  await import("../../server/utils/markdown-document.ts")

migrate()
beforeEach(reset)

test("wide tables of IDs scroll on phones, but tables with prose can still become cards", async () => {
  const markdown = `| Task ID | Trace ID | Started | Finished | Status |
| --- | --- | --- | --- | --- |
| 01ARBZ3NDEKTSV4RRFFQ69G5F1 | 01ARBZ3NDEKTSV4RRFFQ69G5F2 | 2026-11-18T19:00:00Z | 2026-11-18T19:01:00Z | Done |
`
  const dense = await renderMarkdownCached("dense-table.md", async () => markdown)
  assert.match(dense.html, /<table role="table" data-drop-scroll-table="">/)

  const prose = await renderMarkdownCached("prose-table.md", async () =>
    markdown.replace("Done", "The deployment has finished and the metrics are ready to review."),
  )
  assert.match(prose.html, /<table role="table">/)
  assert.doesNotMatch(prose.html, /<table[^>]*data-drop-scroll-table/)
})

test("a post's pictures zoom as one gallery, and its avatar can name an account", async () => {
  const markdown = `::post{platform="x" author="Maxi" handle="_onmax" avatar="x:_onmax"}
Three pictures.

![One](https://example.com/1.png)
![Two](https://example.com/2.png)
![Three](https://example.com/3.png)
::
`
  assert.deepEqual(await lintMarkdown(markdown), [])
  const { html } = await renderMarkdownCached("post-gallery.md", async () => markdown)
  assert.match(
    html,
    /<div class="csl-media" data-count="3" data-zoom-gallery(?:="")?>\s*<img src="https:\/\/example\.com\/1\.png" alt="One" data-zoom(?:="")? tabindex="0"/,
  )
  assert.match(html, /<img class="csl-avatar" src="https:\/\/unavatar\.io\/x\/_onmax"/)
})

test.each([
  '::post{author="Kevin" avatar="mastodon:kpwags@hachyderm.io"}\nHello.\n::',
  ':::conversation\n::message{from="Kevin" avatar="mastodon:kpwags@hachyderm.io"}\nHello.\n::\n:::',
])("a Mastodon account supplies an avatar: %s", async (markdown) => {
  assert.deepEqual(await lintMarkdown(markdown), [])
  const { html } = await renderMarkdownCached("mastodon-avatar.md", async () => markdown)
  assert.match(html, /<img class="csl-avatar" src="https:\/\/unavatar\.io\/mastodon\/kpwags%40hachyderm\.io"/)
})

// The examples draw icons from the Iconify API and a diagram on Kroki; answer both here, so the test needs no network.
const network = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    const icons = url.match(/^https:\/\/api\.iconify\.design\/([\w-]+)\.json\?icons=([^&]+)/)
    if (icons) {
      const body = '<path d="M4 4h16v16H4z"/>'
      const names = Object.fromEntries(icons[2].split(",").map((name) => [name, { body }]))
      return Response.json({ prefix: icons[1], icons: names, width: 24, height: 24 })
    }
    if (url.startsWith("https://kroki.io/"))
      return new Response('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
    return network(input, init)
  }
})
afterAll(() => {
  globalThis.fetch = network
})

const read = (name) => readFile(new URL(`../../server/guide/${name}`, import.meta.url), "utf8")
const reference = await read("markdown.md")
const blocks = await read("blocks.md")
// Fenced `md` examples, including ````md fences that wrap a ``` block.
const examples = [reference, blocks].flatMap((text) =>
  [...text.matchAll(/^(`{3,})md\n([\s\S]*?)\n\1$/gm)].map((match) => match[2]),
)

test("every component Drop renders is in the Markdown reference agents read", () => {
  const missing = COMPONENT_TAGS.filter((tag) => !reference.includes(`::${tag}`))
  assert.deepEqual(missing, [])
})

const DOC_LINKS = {
  "comark-files": "https://github.com/onmax/comark-ui/tree/main/packages/files",
  "comark-mathml": "https://comark-ui.onmax.me/math/",
}

test("every comark-ui package Drop renders has a section in the Markdown references", () => {
  const preset = createRequire(import.meta.url)("comark-ui/package.json")
  // include reads files, which Drop turns off, reading-time only measures, and pele draws the ```mermaid fences markdown.md
  // documents. magic-move's animation needs its script, which /f/ pages block, so blocks.md (a stopgap that doesn't grow)
  // leaves it out. Drop turns time off, since a cached render would keep "2 days ago" for weeks, so markdown.md lists it under what Drop doesn't render.
  // motion has no syntax to write, and Drop turns it off. Chat renders AI SDK messages in apps and has no Markdown block.
  // comark-blocks defines components for editors and agents. It has no block of its own.
  const packages = Object.keys(preset.dependencies).filter(
    (name) =>
      ![
        "comark-blocks",
        "comark-chat",
        "comark-include",
        "comark-magic-move",
        "comark-motion",
        "comark-pele",
        "comark-reading-time",
        "comark-time",
      ].includes(name),
  )
  const missing = packages.filter(
    // comark-mathml is published under that name, since npm refused comark-math, and documented at /math/.
    (name) =>
      !(reference + blocks).includes(DOC_LINKS[name] ?? `https://comark-ui.onmax.me/${name.replace(/^comark-/, "")}/`),
  )
  assert.deepEqual(missing, [])
})

test("every example in the Markdown references renders without an unsupported component or a problem", async () => {
  assert.ok(examples.length >= 30)
  for (const [index, example] of examples.entries()) {
    const { html } = await renderMarkdownCached(`example-${index}.md`, async () => example)
    assert.doesNotMatch(html, /unsupported-component|render-error|pele-diagram" data-error/, example)
    // A block draws its own parts, so one the allowlist took out can vanish from the HTML without a trace.
    assert.doesNotMatch(JSON.stringify((await parseMarkdown(example)).nodes), /unsupported-component/, example)
  }
})

test("every example in the Markdown references publishes without a lint problem", async () => {
  for (const example of examples) assert.deepEqual(await lintMarkdown(example), [], example)
})

test("comark-linter comes from the same comark-ui release as the renderer", async () => {
  // A linter from another release checks a different plugin set, so it passes or refuses what Drop doesn't render.
  const { dependencies } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"))
  // An exact npm version, or a pkg.pr.new preview commit.
  const release = (name) =>
    dependencies[name].match(/^(\d+\.\d+\.\d+)$/)?.[1] ??
    dependencies[name].match(/^https:\/\/pkg\.pr\.new\/onmax\/comark-ui\/[\w-]+@([0-9a-f]{7,40})$/)?.[1]
  assert.ok(release("comark-ui"), dependencies["comark-ui"])
  assert.equal(release("comark-linter"), release("comark-ui"))
})

test("all five GitHub alert kinds keep their label", async () => {
  const kinds = ["note", "tip", "important", "warning", "caution"]
  const markdown = kinds.map((kind) => `> [!${kind.toUpperCase()}]\n> Text.`).join("\n\n")
  const { html } = await renderMarkdownCached("alerts.md", async () => markdown)
  for (const kind of kinds) {
    const label = kind[0].toUpperCase() + kind.slice(1)
    assert.match(html, new RegExp(`<div class="cgc"[^>]* data-type="${kind}">.*?<p class="cgc-title">${label}</p>`))
  }
})

// markdown.md promises it, and comark 0.9 stopped doing it for a parser without its defaults.
test("a bare URL renders as a link", async () => {
  const { html } = await renderMarkdownCached("bare-url.md", async () => "See https://example.com/ledger today.\n")
  assert.match(html, /<a [^>]*href="https:\/\/example\.com\/ledger"/)
})

test("footnotes link to their definition and back", async () => {
  const { html } = await renderMarkdownCached("footnotes.md", async () => "A claim.[^src]\n\n[^src]: The source.\n")
  assert.match(
    html,
    /<sup class="(?:[^" ]+ )*footnote-ref(?: [^" ]+)*"><a href="#fn-src" id="fnref-src">\[1\]<\/a><\/sup>/,
  )
  assert.match(html, /<li id="fn-src">The source\. <a href="#fnref-src" class="footnote-backref">/)
})

test("an inline icon keeps its image and label in the rendered document", async () => {
  const { html } = await renderMarkdownCached("icon.md", async () => ':icon{name="lucide:circle-check" label="Passed"}')
  assert.match(html, /<span [^>]*aria-label="Passed"[^>]*data:image\/svg\+xml/)
})

test("a link chip with code in its label adds no space after the code", async () => {
  const { html } = await renderMarkdownCached(
    "chip-code.md",
    async () => "Tested on [commit `5b5bd21`](https://github.com/nitrojs/nitro/tree/5b5bd21), built from source.\n",
  )
  assert.match(html, /<a class="cp" [^>]*><img class="cp-img" [^>]*>commit <code>5b5bd21<\/code><\/a>, built/)
})

test("a doc written before comark-annotate 0.2 keeps its screenshot's url and label, without a problem", async () => {
  const markdown = [
    '::compare{label="Toolbar"}',
    ':::screenshot{src="/before.png" alt="Before" label="Wrapped" url="https://pr12.example.com/plan"}',
    ":::",
    ':::screenshot{src="/after.png" alt="After"}',
    ":::",
    "::",
  ].join("\n")
  const { html } = await renderMarkdownCached("legacy-props.md", async () => markdown)
  assert.doesNotMatch(html, /render-error/)
  assert.match(html, /href="https:\/\/pr12\.example\.com\/plan"/)
  assert.match(html, /Wrapped/)
})

test("plain Markdown keeps Drop's typography without the preset's typeset stylesheet", async () => {
  const markdown = "# Existing document\n\nA paragraph.\n\n| Name | Value |\n| --- | --- |\n| One | Two |"
  const { title, html } = await renderMarkdownCached("plain.md", async () => markdown)
  assert.equal(title, "Existing document")
  assert.match(html, /<table>/)
  assert.equal(html.includes("data-comark-typeset"), false, "Drop already supplies its own typography CSS")
})

test("a suggestion, a comment, and its reply render their marks, bubbles, and card through the allowlist", async () => {
  const markdown = [
    "# Review **copy**",
    "",
    'To :suggestion[sign in]{from="log in" by="Claude" note="The button says Sign in."}, enter your email.',
    "",
    'The link expires after :comment[15 minutes]{#ttl by="@onmax" note="Is 15 minutes enough when email is slow?"}.',
    "",
    ':comment{reply="ttl" by="Claude" note="Keeping 15. The email has a resend button."}',
  ].join("\n")
  const document = await parseMarkdown(markdown)
  assert.deepEqual(document.meta.issues ?? [], [])
  const { title, html } = await renderMarkdownCached("comments.md", async () => markdown)
  assert.equal(title, "Review copy")
  assert.doesNotMatch(html, /unsupported-component|render-error/)
  assert.match(html, /<style data-comark-comments>/)
  assert.match(html, /<div class="cr">/)
  assert.match(
    html,
    /<span class="cr-sg" data-mark="track" data-kind="replace"><del>log in<\/del><ins>sign in<\/ins><\/span>/,
  )
  assert.match(html, /<mark class="cr-cm" id="ttl">15 minutes<\/mark>/)
  // Each thread is a hidden checkbox and the bubble that labels it, so a click opens the card without a script.
  const toggles = [
    ...html.matchAll(
      /<input class="cr-tg" type="checkbox" id="([^"]+)" aria-label="[^"]+"><label class="cr-bub" for="\1">(\d*)<\/label><span class="cr-card" role="note">(.*?)<\/span><\/span>/g,
    ),
  ]
  assert.equal(toggles.length, 2)
  // The reply joins the comment's card, so the bubble counts two and the paragraph it sat in is gone.
  assert.equal(toggles[1][2], "2")
  assert.match(toggles[1][3], /onmax<\/b>Is 15 minutes enough.*Claude<\/b>Keeping 15/)
  assert.doesNotMatch(html, /reply=/)
})

test("a doc's problems open in a foldable box that counts them and shows the Markdown they quote as code", async () => {
  const { html } = await renderMarkdownCached("problems.md", async () => "# Quiz\n\n::question\nWhy?\n::\n")
  assert.match(html, /<details class="render-error" open><summary>.*<span>This doc has 2 problems<\/span>/)
  assert.match(html, /<li><code>::question<\/code> #1 has no options\./)
  assert.doesNotMatch(html, /<li>[^<]*`/)
})

test("a doc's own poll takes decide without a problems box; a nested poll still gets one", async () => {
  const poll = (id) => `::poll{#${id} decide}\nShip it?\n\n- [ ] Yes\n- [ ] No\n::`
  const own = await renderMarkdownCached("decide-own.md", async () => `# Plan\n\n${poll("ship")}\n`)
  assert.doesNotMatch(own.html, /render-error/)
  const nested = await renderMarkdownCached(
    "decide-nested.md",
    async () => `# Plan\n\n${poll("ship")}\n\n:::tip\n::${poll("tip")}::\n:::\n`,
  )
  assert.match(nested.html, /<span>This doc has a problem<\/span>/)
  assert.match(nested.html, /#1 \(<code>#tip<\/code>\)|#2 \(<code>#tip<\/code>\)/)
})

test("::embed of a drop's page leaves a box with only the link, which the viewer fills for readers who may open it", async () => {
  const markdown =
    '::embed{url="https://drop.vitehub.dev/d/k7f2q9m4x8wd/steps" height=9999 title="Steps <b>"}\n::\n\n' +
    '::embed{url="https://drop.example.com/d/a1b2c3d4e5f6"}\n::\n\n::embed{url="https://example.com/docs" title="Docs"}\n::'
  const { html } = await renderMarkdownCached("embed-drop.md", async () => markdown)
  assert.match(
    html,
    /<figure class="drop-embed" data-drop-embed="k7f2q9m4x8wd" data-title="Steps &lt;b&gt;" style="--drop-embed-height: 1600px"><a class="drop-embed-link" href="\/d\/k7f2q9m4x8wd">Steps &lt;b&gt;<\/a><\/figure>/,
  )
  // A self-hosted Drop's address works too, and a drop needs no title, unlike a link card.
  assert.match(html, /data-drop-embed="a1b2c3d4e5f6" data-title="Embedded drop" style="--drop-embed-height: 480px"/)
  assert.match(html, /<a class="ce-card"[^>]* href="https:\/\/example.com\/docs">/)
  assert.doesNotMatch(html, /<iframe|unsupported-component|render-error/)
  assert.deepEqual(await lintMarkdown(markdown), [])
})

test("::drop, from docs published before ::embed showed drops, still leaves the same box", async () => {
  const { html } = await renderMarkdownCached(
    "embed.md",
    async () =>
      '::drop{link=https://drop.vitehub.dev/d/k7f2q9m4x8wd/steps height=9999 title="Steps <b>"}\n::\n\n::drop{link=nope}\n::',
  )
  assert.match(
    html,
    /<figure class="drop-embed" data-drop-embed="k7f2q9m4x8wd" data-title="Steps &lt;b&gt;" style="--drop-embed-height: 1600px"><a class="drop-embed-link" href="\/d\/k7f2q9m4x8wd">Steps &lt;b&gt;<\/a><\/figure>/,
  )
  assert.match(html, /<code>::drop<\/code> needs the link/)
  assert.doesNotMatch(html, /<iframe|unsupported-component/)
})

test("local HTTP Drop addresses use ::drop as the documented fallback for HTTPS-only ::embed", async () => {
  const url = "http://localhost:3000/d/k7f2q9m4x8wd"
  const embed = `::embed{url="${url}" height=420 title="Demo"}\n::`
  assert.ok((await lintMarkdown(embed)).some(({ rule }) => rule === "comark/embed/insecure-url"))
  const rejected = await renderMarkdownCached("local-embed.md", async () => embed)
  assert.doesNotMatch(rejected.html, /data-drop-embed|<iframe/)

  const fallback = `::drop{link="${url}" height=420 title="Demo"}\n::`
  assert.deepEqual(await lintMarkdown(fallback), [])
  const { html } = await renderMarkdownCached("local-drop.md", async () => fallback)
  assert.match(html, /data-drop-embed="k7f2q9m4x8wd" data-title="Demo" style="--drop-embed-height: 420px"/)
  assert.match(html, /<a class="drop-embed-link" href="\/d\/k7f2q9m4x8wd">Demo<\/a>/)
  assert.doesNotMatch(html, /<iframe|unsupported-component|render-error/)
})

test("an attached PDF written as an image becomes the PDF's box in the doc, or a link inside a line of text", async () => {
  const pdf = "/f/11111111-1111-4111-8111-111111111111.pdf"
  const markdown = `# CV\n\n![Curriculum &lt;b&gt; & portfolio](${pdf})\n\n![Deck](https://other.example.com${pdf})\n\nRead ![the CV](https://drop.example.com${pdf}) first.\n\n- ![Old CV](${pdf}?raw)\n`
  const { html } = await renderMarkdownCached("attached-pdf.md", async () => markdown)
  assert.match(
    html,
    new RegExp(
      `<figure class="drop-embed" data-drop-src="${pdf}" data-kind="pdf" data-title="Curriculum &lt;b&gt; &amp; portfolio"><a class="drop-embed-link" href="${pdf}">Curriculum &lt;b&gt; &amp; portfolio</a></figure>`,
    ),
  )
  // The box keeps the URL as written: the viewer decides whether the PDF is on its Drop (test/links/embedded-images).
  assert.match(
    html,
    new RegExp(`<figure class="drop-embed" data-drop-src="https://other.example.com${pdf}" data-kind="pdf"`),
  )
  assert.doesNotMatch(html, /data-drop-file/)
  assert.match(
    html,
    new RegExp(`<p>\\s*Read <a class="cm-pdf" href="https://drop.example.com${pdf}">the CV</a> first.\\s*</p>`),
  )
  // Alone in a list item it isn't a paragraph of its own, so it stays a link too.
  assert.match(html, new RegExp(`<li>\\s*<a class="cm-pdf" href="${pdf}\\?raw">Old CV</a>\\s*</li>`))
  assert.doesNotMatch(html, /<img|<p><figure|render-error/)
  assert.deepEqual(await lintMarkdown(markdown), [])
})

test("a PDF image used as a link label preserves its outer destination", async () => {
  const pdf = "/f/11111111-1111-4111-8111-111111111111.pdf"
  const target = "https://example.com/profile"
  const { html } = await renderMarkdownCached(
    "linked-pdf.md",
    async () =>
      `[![CV](https://example.com/cv.pdf)](${target})\n\n<p><a href="${target}"><img src="${pdf}" alt="HTML CV"></a></p>`,
  )
  assert.equal((html.match(/<a\b/g) ?? []).length, 2)
  const links = html.replace(/<img class="cp-img"[^>]* alt="">/g, "")
  assert.match(links, /<a\b[^>]* href="https:\/\/example\.com\/profile"[^>]*>\s*CV\s*<\/a>/)
  assert.match(links, /<a\b[^>]* href="https:\/\/example\.com\/profile"[^>]*>\s*HTML CV\s*<\/a>/)
  assert.doesNotMatch(links, /cv\.pdf|<img|<figure|render-error/)
})

test("raw HTML PDF images still become attachment boxes or inline links", async () => {
  const pdf = "/f/11111111-1111-4111-8111-111111111111.pdf"
  const { html } = await renderMarkdownCached(
    "html-pdf.md",
    async () =>
      `<p><img src="${pdf}" alt="CV"></p>\n\n<p>Read <img src="${pdf}" alt="CV"> first.</p>\n\n<p><img src="/portrait.png" alt="Portrait"></p>`,
  )
  assert.match(html, new RegExp(`<figure class="drop-embed" data-drop-src="${pdf}" data-kind="pdf" data-title="CV"`))
  assert.match(html, new RegExp(`Read <a class="cm-pdf" href="${pdf}">CV</a> first.`))
  assert.match(html, /<img\b[^>]* src="\/portrait\.png"/)
  assert.doesNotMatch(html, /<p>\s*<figure|render-error/)
  assert.deepEqual(embeddedPdfPaths(html, "https://drop.example.com"), [pdf])
})

test("a PDF URL outside the root attachment route stays a link", async () => {
  const src = "https://drop.example.com/preview/f/11111111-1111-4111-8111-111111111111.pdf"
  const { html } = await renderMarkdownCached("nested-pdf.md", async () => `![CV](${src})`)
  assert.ok(html.includes(`<a class="cm-pdf" href="${src}">CV</a>`))
  assert.doesNotMatch(html, /drop-embed|render-error/)
})

test("an invalid PDF URL leaves the doc and other PDF boxes renderable", async () => {
  const pdf = "/f/11111111-1111-4111-8111-111111111111.pdf"
  const malformed = `https://drop.example.com:65536${pdf}`
  const valid = `HTTPS://drop.example.com${pdf}`
  const external = `HTTPS://other.example.com${pdf}`
  const { html } = await renderMarkdownCached(
    "malformed-pdf.md",
    async () => `![Broken](${malformed})\n\nThe rest of the doc.\n\n![CV](${valid})\n\n![External](${external})`,
  )

  const deferred = deferPdfs(html, "https://drop.example.com")
  assert.equal((deferred.match(/data-drop-file=/g) ?? []).length, 1)
  assert.ok(deferred.includes(`<p>The rest of the doc.</p>`))
  assert.ok(deferred.includes(`data-drop-src="${valid}" data-kind="pdf" data-drop-file="${pdf}"`))
  assert.ok(deferred.includes(`data-drop-src="${external}" data-kind="pdf"`))
  assert.deepEqual(embeddedPdfPaths(html, "https://drop.example.com"), [pdf])
})

test("documented Graphviz fences render a diagram rather than falling back to source", async () => {
  const { html } = await renderMarkdownCached(
    "diagram-upgrade.md",
    async () => "```dot\ndigraph { agent -> drop }\n```",
  )
  assert.match(html, /class="cdg/)
  assert.match(html, /<svg/)
  assert.doesNotMatch(html, /render-error|data-error/)
})

test("a pull request renders as one closed block whose file tree jumps to each file", async () => {
  const example = examples.find((text) => text.startsWith("::pull"))
  const { html } = await renderMarkdownCached("pull.md", async () => example)
  assert.match(html, /<style data-comark-diff>/)
  assert.match(html, /<details class="cd-pull" data-wide>/)
  const file = html.match(/<details class="cd-pull-file"[^>]* id="([^"]+)" data-path="server\/api\/drops\.get\.ts"/)
  assert.ok(file, "the file keeps its id and path")
  assert.match(html, new RegExp(`<a class="cd-tree-row" href="#${file[1]}" data-file="server/api/drops\\.get\\.ts">`))
  assert.match(html, /<tr class="cd-add" data-new="13">/)
})

test("a pull keeps code past the highlighting limit without reporting a Markdown problem", async () => {
  const line = "const value = 2 // " + "x".repeat(200_000)
  const markdown = [
    "::pull",
    "```diff",
    "diff --git a/data.ts b/data.ts",
    "--- a/data.ts",
    "+++ b/data.ts",
    "@@ -1 +1 @@",
    "-const before = 1",
    "+" + line,
    "```",
    "::",
  ].join("\n")
  const { html } = await renderMarkdownCached("large-pull.md", async () => markdown)
  assert.ok(html.includes('data-path="data.ts"'))
  assert.ok(html.includes(line))
  assert.ok(!html.includes("render-error"))
  assert.deepEqual(await lintMarkdown(markdown), [])
})

test("a file browser stays wide when its Markdown mentions data-wide", async () => {
  const { html } = await renderMarkdownCached(
    "files-wide-marker.md",
    async () => "::files\n```md [layout.md]\nA data-wide attribute marks a wide block.\n```\n::",
  )
  assert.match(html, /<div class="cfs"[^>]* data-wide/)
  assert.match(html, /<p>A data-wide attribute marks a wide block\.<\/p>/)
})

const DRAFT = `Intro.

::draft{#d1 author="Fran"}
Something small near the beach. Needs parking.

#reply
A guesthouse in a village, with parking.
::

::draft{#d2 author="Fran"}
Budget for food?
::
`

test("a draft keeps its notes apart from the agent's reply", async () => {
  assert.deepEqual(await lintMarkdown(DRAFT), [])
  const { html } = await renderMarkdownCached("draft.md", async () => DRAFT)
  const [first, second] = html.split('<section class="drop-draft"').slice(1)
  assert.match(
    first,
    /^ id="draft-d1" data-draft="d1"><span class="drop-draft-lead"><button type="button" class="drop-draft-delete" data-draft-act="delete" aria-label="Delete draft #d1"[^>]*>.*?<\/button><span class="drop-draft-tag" title="Notes by Fran">Draft<\/span><\/span>/,
  )
  assert.match(first, /<div class="drop-draft-notes">Something small near the beach\. Needs parking\.<\/div>/)
  assert.match(
    first,
    /<div class="drop-draft-reply" data-draft-reply-source="A guesthouse in a village, with parking\."><p class="drop-draft-reply-head">.*Written from the draft<\/p><div class="drop-draft-reply-text">A guesthouse in a village, with parking\.<\/div><\/div><div class="drop-draft-reply-actions"><button[^>]*data-draft-act="use-reply"[^>]*><svg[^]*?<\/svg><span>Use<\/span><\/button><button[^>]*data-draft-act="edit-reply"[^>]*><svg[^]*?<\/svg><span>Edit<\/span><\/button><button[^>]*data-draft-act="use-notes"[^>]*><svg[^]*?<\/svg><span>Use notes<\/span><\/button><\/div>/,
  )
  assert.match(first, /<button type="button" class="drop-draft-copy" data-draft-prompt="d1">/)
  assert.doesNotMatch(first, /drop-draft-actions">[^]*?use-notes[^]*?<\/div><div class="drop-draft-reply"/)
  assert.doesNotMatch(second, /drop-draft-reply/)
  assert.match(
    second,
    /<div class="drop-draft-actions"><button[^>]*data-draft-prompt="d2">[^]*?<\/button><button[^>]*data-draft-act="use-notes"/,
  )

  const changed = await renderMarkdownCached("draft-stale.md", async () =>
    DRAFT.replace('author="Fran"}', 'author="Fran" agent="Claude" stale edited="Ana"}'),
  )
  assert.match(
    changed.html,
    /<div class="drop-draft-reply"[^>]* data-draft-stale><p class="drop-draft-reply-head">.*Written from earlier notes<span>· Claude<\/span><span>· edited by Ana<\/span><\/p>/,
  )
  assert.deepEqual(await lintMarkdown(DRAFT.replace('author="Fran"}', 'author="Fran" stale edited="Ana"}')), [])

  const agent = await renderMarkdownCached("draft-agent.md", async () =>
    DRAFT.replace('author="Fran"}', 'author="Fran" agent="<b>Claude</b>"}'),
  )
  assert.match(agent.html, /Written from the draft<span>· &lt;b&gt;Claude&lt;\/b&gt;<\/span>/)
})

test.each(["", `{#${"a".repeat(41)}}`])(
  "a draft with unusable ID attributes %j still shows its notes and reply",
  async (attrs) => {
    const markdown = `::draft${attrs}\nNeed parking.\n\n#reply\nParking is available.\n::\n`
    if (!attrs) assert.deepEqual(await lintMarkdown(markdown), [])
    const { html } = await renderMarkdownCached(`draft-unusable-${attrs}.md`, async () => markdown)
    assert.match(html, /class="drop-draft-notes">Need parking\.<\/div>/)
    assert.match(html, /class="drop-draft-reply">.*Parking is available\.<\/div>/)
    assert.doesNotMatch(html, /data-draft-prompt|id="draft-/)
    assert.match(html, /<code>::draft<\/code> needs an id/)
  },
)

test("repeated draft IDs show their content but only a unique draft ID gets a Copy prompt", async () => {
  const markdown = `::draft{#d1}\nOther notes.\n::\n\n${DRAFT}`
  const { html } = await renderMarkdownCached("draft-repeated.md", async () => markdown)
  assert.match(html, /class="drop-draft-notes">Other notes\.<\/div>/)
  assert.match(html, /class="drop-draft-notes">Something small near the beach\. Needs parking\.<\/div>/)
  assert.doesNotMatch(html, /data-draft-prompt="d1"|id="draft-d1"/)
  assert.equal((html.match(/needs a unique id/g) ?? []).length, 2)
  assert.match(html, /data-draft-prompt="d2"/)
})

test("the live editor saves a draft and its reply without changing the Markdown", async () => {
  const { liveEditor } = await import("../../server/utils/live-editor.ts")
  assert.deepEqual(await liveEditor.verify(DRAFT), { writable: true, canonical: DRAFT })
})

test("a draft whose notes hold a code block can still be edited in place", async () => {
  const markdown = "::draft{#d1}\nTry:\n\n```md\n#reply\n::\n```\n::\n"
  const { html } = await renderMarkdownCached("draft-fence.md", async () => markdown)
  assert.match(html, /data-draft-source="Try:\n\n```md\n#reply\n::\n```"/)
  assert.doesNotMatch(html, /drop-draft-reply/)
})

test("before-after keeps the comparison and links a versioned preview tour in priority order", async () => {
  const change = (target, priority) => `::before-after{target="${target}" priority=${priority}}
:::screenshot{src="https://drop.example/f/before.png" alt="Old" href="https://main.example/orders"}
:::
:::screenshot{src="https://drop.example/f/after.png" alt="New" href="https://pr.example/orders?q=a&x=b"}
:::
::`
  const source = [change("#save", 2), change("#search", 5)].join("\n\n")
  assert.deepEqual(await lintMarkdown(source), [])
  const key = crypto.randomUUID() + ".md"
  const { html, tour } = await renderMarkdownCached(
    key,
    async () => ':comment[Check]{#c1 by="Ada" note="Check"}\n\n' + source,
  )
  assert.deepEqual(
    tour.map((step) => step.target),
    ["#search", "#save"],
  )
  assert.match(html, /href="https:\/\/pr.example\/orders\?q=a&amp;x=b#drop-tour=[\w-]+&amp;step=0"/)
  assert.ok(!html.includes(key))
  const draft = await renderMarkdownCached("previews/draft.json", async () => source)
  assert.match(draft.html, /before\.png/)
  assert.doesNotMatch(draft.html, /#drop-tour=/)
  assert.match(html, /before\.png/)
  assert.match(html, /after\.png/)
  const invalid = await lintMarkdown(
    ':comment[Check]{#c1 by="Ada" note="Check"}\n\n' + change("", 1) + "\n\n::unknown-block\n::",
  )
  assert.ok(
    invalid.some((issue) => issue.rule === "drop/before-after" && issue.line === 3 && issue.severity === "error"),
  )
  assert.ok(invalid.some((issue) => issue.rule === "comark/unknown-component"))
  const tours = (source) =>
    lintMarkdown(source).then((issues) =>
      issues
        .filter((issue) => issue.rule === "drop/before-after")
        .map((issue) => `${issue.line} ${issue.message} ${issue.fix}`),
    )
  assert.deepEqual(await tours(change("#save", 2).replace("https://pr.example/orders?q=a&x=b", "/orders#list")), [
    "1 `::before-after` 1, screenshot 2, href: This is not the full address of a page. Write it as in https://example.com/settings.",
  ])
  assert.deepEqual(await tours(change("#save", 2).replace("https://drop.example/f/before.png", "")), [
    "1 `::before-after` 1, screenshot 1, src: it has 0 characters and needs at least 1. Add 1 more.",
  ])
  assert.deepEqual(await tours(change("#save", 2).replace('{target="#save"', '{foo="x" target="#save"')), [])
  assert.deepEqual(
    await tours(change("#save", "high").replace("orders?q=a&x=b", "orders#list") + "\n\n" + change(" ", 1)),
    [
      '1 `::before-after` 1, priority: "high" is not a number. Write a number such as 8.',
      "1 `::before-after` 1, screenshot 2, href: The second href has a fragment, which the tour uses. Remove it.",
      "8 `::before-after` 2, target: The target is empty. Write the CSS selector of what changed, as in #save.",
    ],
  )
  const nested = "::tip\n" + change("#save", 2).replaceAll("::", ":::") + "\n::"
  assert.ok((await lintMarkdown(nested)).some((issue) => issue.rule === "drop/before-after"))
  assert.ok(
    (await lintMarkdown(change("#save", 2).replace("after.png", "before.png"))).some(
      (issue) => issue.rule === "comark/annotate/compare-same-image",
    ),
  )
})
