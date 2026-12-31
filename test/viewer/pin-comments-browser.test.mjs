import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium, webkit } from "playwright"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { computed, shallowRef } from "vue"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { documentFontFaces } from "../../shared/document-fonts.ts"
import { planDocument } from "../../shared/documents.ts"
import { answeredBy, frameAvatar } from "../../app/utils/frame-faces.ts"

beforeEach(() => vi.stubGlobal("shallowRef", shallowRef))
afterEach(() => vi.unstubAllGlobals())

// The Pin comment style (view.style "pin"): text comments on a Markdown doc get an avatar pin in the gutter right of the
// column, level with the quote's last line, instead of the margin's cards.
const css = (name) => readFile(new URL(`../../shared/${name}`, import.meta.url), "utf8")
const [typeset, shell, theme] = await Promise.all(["typeset.css", "document-shell.css", "theme.css"].map(css))
const FONTS = documentFontFaces()

const html = `<h1>Plan</h1>
<p>Drop keeps every comment in its own tables, so both products share one store and one set of numbers.</p>
<h2>What changes</h2>
<p>The comments move behind the new API. Drop keeps the numbering, so comment #12 stays #12, and the endpoint returns the same shape.</p>
<h2>Rollout</h2>
<p>We copy every comment behind a flag, then compare both stores for a week.</p>`
const photo =
  "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
const text = (id, quote, extra = {}) => ({
  id,
  n: Number(id.slice(1)),
  kind: "text",
  selector: "body",
  ox: 0,
  oy: 0,
  ow: 0,
  oh: 0,
  quote,
  label: "p",
  resolved: false,
  earlier: false,
  author: "Sara Lindqvist",
  image: null,
  body: `About ${quote}.`,
  replies: 0,
  ...extra,
})
const markers = [text("c1", "one set of numbers"), text("c2", "behind the new API", { replies: 2 })]
const view = { type: "view", pins: true, style: "pin", me: { name: "Maxi Garcia", image: null } }

async function open(browser, width, list = markers, shown = view, content = html, contextOptions = {}) {
  const document = planDocument("markdown", "", false, content).replace(
    FONTS,
    `${typeset}${shell}</style><style>${theme}`,
  )
  const escaped = document.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const context = await browser.newContext({ viewport: { width, height: 900 }, ...contextOptions })
  await context.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "drop.test"
      ? route.fulfill({
          headers: { "Content-Security-Policy": "img-src data:" },
          contentType: "text/html; charset=utf-8",
          body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
            <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
            <script>window.posts = []; addEventListener("message", (e) => {
              if (!e.data?.__drop) return;
              window.posts.push(e.data);
              if (e.data.type !== "ready") return;
              e.source.postMessage({ __drop: true, ...${JSON.stringify(shown)} }, "*");
              e.source.postMessage({ __drop: true, type: "markers", markers: ${JSON.stringify(list)} }, "*");
            });
            window.toFrame = (message) => {
              const frame = document.querySelector("iframe").contentWindow;
              frame.postMessage({ __drop: true, ...message }, "*");
              if (message.type !== "markers" || !message.markers.some((marker) => marker.kind === "area")) return;
              return new Promise((resolve) => {
                function settled(event) {
                  if (event.source !== frame || !event.data?.__drop || event.data.type !== "settled") return;
                  removeEventListener("message", settled);
                  resolve();
                }
                addEventListener("message", settled);
                frame.postMessage({ __drop: true, type: "settle" }, "*");
              });
            };</script>`,
        })
      : route.abort(),
  )
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  const frame = page.frames()[1]
  await frame.waitForFunction(
    (n) =>
      document.querySelector("drop-comments")?.shadowRoot.querySelectorAll('[data-slot="comment-mark-pin"]').length ===
        n || document.querySelectorAll("drop-bubble").length === n,
    list.length,
  )
  await frame.evaluate(() => document.fonts.ready)
  return { context, page, frame }
}

const shapeEligibleProse = `<p>The deploy finished at 14:02, but the worker didn't start, because its binding was missing from the new config; however, nobody noticed until 3.5% of requests failed (most of them from the EU region, which still runs the old build).</p><p>We will fix it.</p>`

test("legacy areas still cover text that Shape prose could not change", async () => {
  await using browser = await chromium.launch()
  const paragraph = '<p id="prose">Hello <span id="word">world.</span></p>'
  for (const content of [paragraph, `<figure>${paragraph}</figure>${shapeEligibleProse}`]) {
    const { context, page, frame } = await open(browser, 900, [], view, content)
    const word = await frame.locator("#word").boundingBox()
    const block = await frame.locator("#prose").boundingBox()
    const area = text("c1", null, {
      kind: "area",
      selector: "#prose",
      ox: Math.round(((word.x - block.x) / block.width) * 1000),
      oy: Math.round(((word.y - block.y) / block.height) * 1000),
      ow: Math.round((word.width / block.width) * 1000),
      oh: Math.round((word.height / block.height) * 1000),
    })
    await page.evaluate((marker) => toFrame({ type: "markers", markers: [marker] }), area)
    await frame.waitForFunction(
      () => {
        const root = document.querySelector("drop-comments")?.shadowRoot
        const box = root?.querySelector('[data-slot="comment-mark-area"][data-for="c1"]')?.getBoundingClientRect()
        if (!box?.width || !box.height) return false
        const target = document.querySelector("#word").getBoundingClientRect()
        const x = target.x + target.width / 2
        const y = target.y + target.height / 2
        return box.left <= x && box.right >= x && box.top <= y && box.bottom >= y
      },
      undefined,
      { timeout: 2000 },
    )
    await context.close()
  }
})

test("areas saved in shaped prose are unplaced instead of drawn over other words", async () => {
  await using browser = await chromium.launch()
  const prose = `<p id="prose">Ship it (after the final check) <span id="word">today.</span></p>${shapeEligibleProse}`
  const shaped = prose.replace("(after", "<br> (after").replace("<span", "<br><span")
  const legacy = await open(browser, 900, [], view, shaped)
  const plain = await open(browser, 900, [], view, prose)
  async function draw({ frame, page }) {
    await page.evaluate(() => toFrame({ type: "tool", tool: "comment" }))
    await frame.waitForFunction(() => document.querySelector("drop-comments")?.shadowRoot.querySelector(".draw"))
    const { x, y, width, height } = await frame.locator("#word").boundingBox()
    await page.mouse.move(x + 1, y + 1)
    await page.mouse.down()
    await page.mouse.move(x + width + 2, y + height - 1, { steps: 4 })
    await page.mouse.up()
    return (await page.waitForFunction(() => posts.find((message) => message.type === "area"))).jsonValue()
  }
  const oldArea = await draw(legacy)
  const newArea = await draw(plain)
  assert.equal(oldArea.selector, "#prose")
  assert.equal(newArea.selector, "#prose")
  assert.equal(newArea.areaLayout, "plain")
  const word = await plain.frame.locator("#word").boundingBox()
  const block = await plain.frame.locator("#prose").boundingBox()
  assert.ok(block.x + (block.width * (oldArea.ox + oldArea.ow)) / 1000 < word.x)
  const list = [
    text("c1", null, { ...oldArea, kind: "area", areaLayout: undefined }),
    text("c2", null, { ...oldArea, kind: "area", areaLayout: undefined, earlier: true }),
    text("c3", null, { ...newArea, kind: "area" }),
  ]
  await plain.page.evaluate((markers) => toFrame({ type: "markers", markers }), list)
  await plain.page.waitForFunction(() =>
    posts.some((message) => message.type === "unplaced" && message.ids.join() === "c1,c2"),
  )
  const areas = await plain.frame.evaluate(() => {
    const root = document.querySelector("drop-comments").shadowRoot
    return Array.from(root.querySelectorAll('[data-slot="comment-mark-area"][data-for]'), (area) => ({
      id: area.dataset.for,
      box: area.getBoundingClientRect().toJSON(),
    }))
  })
  assert.equal(areas.length, 1)
  assert.equal(areas[0].id, "c3")
  const [{ box }] = areas
  assert.ok(box.x <= word.x + word.width / 2 && box.x + box.width >= word.x + word.width / 2)
  assert.ok(box.y <= word.y + word.height / 2 && box.y + box.height >= word.y + word.height / 2)
})

test("an earlier area follows a moved paragraph while its label is unique", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const content = "<p>A replacement at the old position.</p><p>Mark this paragraph.</p>"
  const { page, frame } = await open(browser, 900, [], view, content)
  const marker = text("c1", null, {
    kind: "area",
    earlier: true,
    areaLayout: "plain",
    selector: "body > main > article > p:nth-of-type(1)",
    label: 'p "Mark this paragraph."',
    ox: 50,
    oy: 100,
    ow: 200,
    oh: 200,
  })
  const repeated = [marker, { ...marker, id: "c2", n: 2, ox: 500 }]
  const post = () => page.evaluate((markers) => toFrame({ type: "markers", markers }), repeated)
  await frame.evaluate(() => {
    const get = document.getElementsByTagName.bind(document)
    window.scans = 0
    document.getElementsByTagName = (tag) => {
      if (tag === "p") window.scans++
      return get(tag)
    }
    window.addEventListener("message", (event) => {
      if (event.data?.type === "markers") window.markerScans = window.scans
    })
  })
  await post()
  assert.equal(await frame.evaluate(() => window.markerScans), 1)
  const target = await frame.locator("article > p").last().boundingBox()
  const area = frame.locator('[data-slot="comment-mark-area"][data-for="c1"]')
  assert.equal(await area.count(), 1)
  const second = frame.locator('[data-slot="comment-mark-area"][data-for="c2"]')
  const bounds = await area.boundingBox()
  assert.ok((await second.boundingBox()).x > bounds.x)
  assert.ok(bounds.y >= target.y && bounds.y + bounds.height <= target.y + target.height)

  await frame
    .locator("article > p")
    .last()
    .evaluate((paragraph) => paragraph.after(paragraph.cloneNode(true)))
  await post()
  assert.equal(await area.count(), 0)
  assert.equal(await second.count(), 0)
  assert.deepEqual(await page.evaluate(() => posts.findLast((message) => message.type === "unplaced").ids), [
    "c1",
    "c2",
  ])
})

test("an edited list item cannot restore an earlier area with an unknown layout", async () => {
  await using browser = await chromium.launch()
  const prose = "Ship it (after the final check) today, then monitor the rollout."
  const content = `<ul><li id="item">${prose}<pre><code>status</code></pre></li></ul>${shapeEligibleProse}`
  const { page, frame } = await open(browser, 900, [], view, content)
  const area = {
    kind: "area",
    selector: "#item",
    label: `li "${prose.slice(0, 40)}…"`,
    ox: 50,
    oy: 100,
    ow: 200,
    oh: 200,
  }
  const list = [
    text("c1", null, { ...area, earlier: true }),
    text("c2", null, { ...area, earlier: true, areaLayout: "plain" }),
    text("c3", null, area),
  ]
  await page.evaluate((markers) => toFrame({ type: "markers", markers }), list)
  await page.waitForFunction(() => posts.some((message) => message.type === "unplaced" && message.ids.join() === "c1"))
  const boxFor = (id) => frame.locator(`[data-slot="comment-mark-area"][data-for="${id}"]`)
  assert.equal(await boxFor("c1").count(), 0)
  assert.equal(await boxFor("c2").count(), 1)
  assert.equal(await boxFor("c3").count(), 1)
})

const drawn = (frame) =>
  frame.evaluate(() => {
    const root = document.querySelector("drop-comments").shadowRoot
    const lastLine = (quote) => {
      const walker = document.createTreeWalker(document.querySelector("article"), NodeFilter.SHOW_TEXT)
      for (let node; (node = walker.nextNode());) {
        const at = node.data.indexOf(quote)
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + quote.length)
        const rects = range.getClientRects()
        return rects[rects.length - 1].toJSON()
      }
    }
    const article = document.querySelector("main > article")
    const pad = parseFloat(getComputedStyle(article).paddingRight)
    return {
      rail: document.documentElement.getAttribute("data-drop-rail"),
      tight: document.documentElement.getAttribute("data-drop-pins"),
      scroll: document.documentElement.scrollWidth - innerWidth,
      width: innerWidth,
      textRight: article.getBoundingClientRect().right - pad,
      cards: root.querySelectorAll(".rail .g").length,
      pins: [...root.querySelectorAll(".gp")].map((pin) => ({
        id: pin.dataset.id ?? "draft",
        label: pin.getAttribute("aria-label"),
        count: pin.querySelector("b")?.textContent ?? null,
        ...pin.getBoundingClientRect().toJSON(),
      })),
      lines: { c1: lastLine("one set of numbers"), c2: lastLine("behind the new API") },
      open: CSS.highlights.get("vh-comment")?.size ?? 0,
    }
  })

test("pins sit in the gutter level with their quote's last line, and the eye hides them", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const wide = await drawn(frame)
  assert.equal(wide.rail, null, "no margin of cards")
  assert.equal(wide.cards, 0)
  assert.equal(wide.scroll, 0)
  assert.equal(wide.open, 2, "both quotes stay marked")
  for (const pin of wide.pins) {
    const line = wide.lines[pin.id]
    assert.equal(pin.width, 28)
    assert.ok(pin.left >= wide.textRight + 8, `${pin.id} sits right of the text, not over it`)
    assert.ok(
      Math.abs(pin.top + pin.height / 2 - (line.top + line.height / 2)) <= 1,
      `${pin.id} is level with its line`,
    )
  }
  assert.deepEqual(
    wide.pins.map((pin) => [pin.id, pin.count]),
    [
      ["c1", null],
      ["c2", "3"],
    ],
  )
  assert.match(wide.pins[1].label, /3 comments/)

  // A pin opens its thread, as the old pins did.
  await frame.locator('drop-comments .gp[data-id="c2"]').click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "marker" && m.id === "c2"))
  // The thread Drop shows: its pin says so and reports where it is, so its bubble follows the page.
  await page.evaluate(() => window.toFrame({ type: "active", id: "c2" }))
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-place" && m.id === "c2" && m.pin))
  assert.equal(
    await frame.evaluate(() =>
      document
        .querySelector("drop-comments")
        .shadowRoot.querySelector('.gp[data-id="c2"]')
        .getAttribute("aria-expanded"),
    ),
    "true",
  )
  // A click on the page away from the pins puts the open thread away.
  await frame.locator("h1").click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "page-click"))
  await page.evaluate(() => window.toFrame({ type: "active", id: null }))

  // The eye takes the pins and the quotes' marks away, and brings them back.
  await page.evaluate((view) => window.toFrame({ ...view, pins: false }), view)
  await frame.waitForFunction(() =>
    [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".gp")].every(
      (pin) => !pin.checkVisibility(),
    ),
  )
  assert.equal(await frame.evaluate(() => CSS.highlights.get("vh-comment")?.size ?? 0), 0)
  await page.evaluate((view) => window.toFrame(view), view)
  await frame.waitForFunction(() => CSS.highlights.get("vh-comment")?.size === 2)
}, 30_000)

test("a mouse selection is reported, and the held draft gets the reader's pin where Drop floats the composer", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const p = frame.locator("article p").last()
  const box = await p.boundingBox()
  await page.mouse.move(box.x + 4, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 10, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote))
  await page.evaluate(() => window.toFrame({ type: "hold-selection" }))
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-place" && m.pin && !m.id))
  // Measured once its pop-in is over: the place Drop hears is where it's laid out, unscaled.
  await frame.waitForTimeout(300)
  const held = await drawn(frame)
  const draft = held.pins.find((pin) => pin.id === "draft")
  assert.ok(draft, "the draft has a pin")
  assert.ok(draft.left >= held.textRight + 8)
  const place = await page.evaluate(() => window.posts.findLast((m) => m.type === "draft-place").rect)
  assert.equal(Math.round(place.left), Math.round(draft.left))

  // Sent: the draft's pin goes, and the comment's pin takes its place without popping in.
  await page.evaluate(() => window.toFrame({ type: "clear-selection" }))
  await page.evaluate(
    (markers) => window.toFrame({ type: "markers", markers }),
    [...markers, text("c3", "We copy every comment", { author: "Maxi Garcia" })],
  )
  await frame.waitForFunction(() =>
    document.querySelector("drop-comments").shadowRoot.querySelector('.gp[data-id="c3"]'),
  )
  const sent = await frame.evaluate(() => {
    const root = document.querySelector("drop-comments").shadowRoot
    return {
      draft: Boolean(root.querySelector(".gp[data-draft]")),
      popped: root.querySelector('.gp[data-id="c3"]').classList.contains("in"),
    }
  })
  assert.deepEqual(sent, { draft: false, popped: false })
}, 30_000)

test("with comments hidden, the draft's pin and the comments Drop names in only show, and one that goes pops out", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const pins = () =>
    frame.evaluate(() => {
      const root = document.querySelector("drop-comments").shadowRoot
      return {
        shown: [...root.querySelectorAll(".marks .gp")]
          .filter((pin) => pin.checkVisibility())
          .map((pin) => pin.dataset.id ?? "draft"),
        leaving: root.querySelectorAll(".leave > *").length,
        open: CSS.highlights.get("vh-comment")?.size ?? 0,
      }
    })
  await page.evaluate((view) => window.toFrame({ ...view, pins: false }), view)
  await frame.waitForFunction(() => !document.querySelector("drop-comments").shadowRoot.querySelector(".marks .gp"))
  assert.deepEqual(await pins(), { shown: [], leaving: 0, open: 0 })

  // Writing a comment: its draft pin shows, and nothing else does.
  const p = frame.locator("article p").last()
  const box = await p.boundingBox()
  await page.mouse.move(box.x + 4, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 10, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote))
  await page.evaluate(() => window.toFrame({ type: "hold-selection" }))
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-place" && m.pin && !m.id))
  assert.deepEqual((await pins()).shown, ["draft"])

  // Sent: Drop names it in only, so its pin shows alone; the others stay hidden.
  await page.evaluate(() => window.toFrame({ type: "clear-selection" }))
  await page.evaluate(
    (markers) => window.toFrame({ type: "markers", markers }),
    [...markers, text("c3", "We copy every comment", { author: "Maxi Garcia" })],
  )
  await page.evaluate((view) => window.toFrame({ ...view, pins: false, only: ["c3"] }), view)
  await frame.waitForFunction(() =>
    document.querySelector("drop-comments").shadowRoot.querySelector('.gp[data-id="c3"]'),
  )
  assert.deepEqual(await pins(), { shown: ["c3"], leaving: 0, open: 1 })

  // Then Drop lets it go: it leaves with a pop-out, and comments are hidden again.
  await page.evaluate((view) => window.toFrame({ ...view, pins: false, only: [] }), view)
  const leaving = await pins()
  assert.deepEqual(leaving, { shown: [], leaving: 1, open: 0 })
  await frame.waitForFunction(() => !document.querySelector("drop-comments").shadowRoot.querySelector(".leave > *"))

  // The eye still shows every comment.
  await page.evaluate((view) => window.toFrame(view), view)
  await frame.waitForFunction(
    () => document.querySelector("drop-comments").shadowRoot.querySelectorAll(".marks .gp").length === 3,
  )
}, 30_000)

test("on a phone the column makes room, so a pin never covers the text", async () => {
  await using browser = await chromium.launch()
  const { frame } = await open(browser, 390)
  const narrow = await drawn(frame)
  assert.equal(narrow.tight, "tight")
  assert.equal(narrow.scroll, 0)
  for (const pin of narrow.pins) {
    assert.ok(pin.left >= narrow.textRight + 4, `${pin.id} clears the text`)
    assert.ok(pin.right <= narrow.width, `${pin.id} stays on screen`)
  }
}, 30_000)

// Who answered takes the count's place: three faces, or two and the rest's count, and nothing for a thread nobody but
// its author has answered. The frame gets the ones to draw (repliers) and how many there are (answered).
const person = (name) => ({ name, image: null })
const answered = [
  text("c1", "one set of numbers"),
  text("c2", "behind the new API", { replies: 2, repliers: [person("Ben Ortiz")], answered: 1 }),
  text("c3", "We copy every comment", {
    replies: 3,
    repliers: [person("Ben Ortiz"), person("Cleo Park"), person("Dan Wu")],
    answered: 3,
  }),
  text("c4", "Drop keeps the numbering", {
    replies: 5,
    repliers: [person("Ben Ortiz"), person("Cleo Park")],
    answered: 4,
  }),
]
const faces = (frame, selector) =>
  frame.evaluate((selector) => {
    const roots = [document, document.querySelector("drop-comments").shadowRoot]
    return roots
      .flatMap((root) => [...root.querySelectorAll(selector)])
      .map((mark) => ({
        label: mark.getAttribute("aria-label"),
        chips: mark.querySelectorAll(".chip").length,
        more: mark.querySelector(".more")?.dataset.count ?? null,
        count: mark.querySelector("b:not(.rf)")?.textContent ?? mark.querySelector("b")?.dataset.n ?? null,
        width: mark.getBoundingClientRect().width,
      }))
  }, selector)

for (const [name, selector, shown] of [
  ["a pin", ".gp", view],
  ["a margin comment's bubble", "drop-bubble", { ...view, style: "card" }],
]) {
  test(`${name} shows who replied, as a stack of faces`, async () => {
    await using browser = await chromium.launch()
    const { frame } = await open(browser, 1440, answered, shown)
    const marks = (await faces(frame, selector)).sort(
      (a, b) => a.chips + (a.more ? 0.5 : 0) - (b.chips + (b.more ? 0.5 : 0)),
    )
    assert.deepEqual(
      marks.map((mark) => [mark.chips, mark.more]),
      [
        [0, null],
        [1, null],
        [2, "+2"],
        [3, null],
      ],
    )
    assert.equal(marks[0].count, null, "an unanswered comment shows no count")
    assert.match(marks[1].label, /answered by Ben Ortiz$/)
    assert.match(marks[2].label, /answered by Ben Ortiz, Cleo Park and 2 more$/)
    for (const mark of marks) assert.ok(mark.width < 80, "the faces stay pin-sized")
  }, 30_000)
}

// An agent answering through the thread author's account counts once, as itself; the author's own reply does not.
test("a pin shows an agent that replied through the author's account, once, and not the author's own reply", async () => {
  const claude = { name: "Claude", image: "/agents/claude.svg" }
  const thread = (id, quote, agents) => {
    const replies = agents.map((agent) => ({
      authorId: "sara",
      authorName: "Sara Lindqvist",
      authorImage: null,
      agent,
    }))
    return text(id, quote, {
      replies: replies.length,
      ...answeredBy({ authorId: "sara", agent: null, replies }),
    })
  }
  await expect.poll(() => frameAvatar(claude.image)).toMatch(/^data:image\/svg\+xml,/)
  const list = [
    thread("c1", "one set of numbers", [claude]),
    thread("c2", "behind the new API", [claude, claude]),
    thread("c3", "We copy every comment", [null]),
  ]
  await using browser = await chromium.launch()
  const { frame } = await open(browser, 1440, list)
  await frame.locator(".gp .chip img").nth(1).waitFor()
  const marks = await frame.evaluate(() =>
    [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".gp")].map((pin) => [
      pin.getAttribute("aria-label"),
      [...pin.querySelectorAll(".chip")].map((chip) => chip.dataset.initials ?? "img"),
    ]),
  )
  assert.deepEqual(marks.sort(), [
    ["Comment by Sara Lindqvist, 2 comments", []],
    ["Comment by Sara Lindqvist, 2 comments, answered by Claude", ["img"]],
    ["Comment by Sara Lindqvist, 3 comments, answered by Claude", ["img"]],
  ])
}, 30_000)

test("a working agent keeps its logo on the area pin when the frame only allows inline images", async () => {
  const activity = computed(() => ({ name: "Codex", image: frameAvatar("/agents/codex.svg"), label: "Working" }))
  await expect.poll(() => activity.value.image).toMatch(/^data:image\/svg\+xml,/)
  const area = { ...text("c1", ""), kind: "area", selector: "article > h1", ow: 400, oh: 600, activity: activity.value }
  await using browser = await chromium.launch()
  const { frame } = await open(browser, 1240, [area])
  const chip = frame.locator('[data-slot="comment-mark-pin"] [data-busy]')
  await expect.poll(() => chip.locator("img").count()).toBe(1)
  const logo = await chip.locator("img").boundingBox()
  const dots = await chip.locator(".drop-dots").boundingBox()
  assert.equal(dots.x + dots.width / 2, logo.x + logo.width / 2)
  assert.ok(dots.y < logo.y + logo.height)
})

// A comment that doesn't get the margin's bubble keeps ViteHub's plain pin: from an earlier version, resolved, on an
// area, or on a page too narrow for the margin. Its pin shows who answered all the same.
test("a plain pin shows who answered, from an earlier version, resolved, on an area, and without a margin", async () => {
  const claude = { name: "Claude", image: "/agents/claude.svg" }
  await expect.poll(() => frameAvatar(claude.image)).toBeTruthy()
  const agentAnswered = answeredBy({
    authorId: "sara",
    agent: null,
    replies: [{ authorId: "sara", authorName: "Sara Lindqvist", authorImage: null, agent: claude }],
  })
  const four = { repliers: [person("Ben Ortiz"), person("Cleo Park")], answered: 4 }
  const list = [
    text("c1", "one set of numbers", { earlier: true, replies: 1, ...agentAnswered }),
    text("c2", "behind the new API", {
      resolved: true,
      image: "https://logo.test/missing.svg",
      replies: 1,
      repliers: [person("Ben Ortiz")],
      answered: 1,
    }),
    {
      ...text("c3", ""),
      kind: "area",
      selector: "article > h1",
      ox: 100,
      oy: 100,
      ow: 400,
      oh: 600,
      replies: 5,
      ...four,
    },
    text("c4", "We copy every comment", { earlier: true }),
    text("c5", "Drop keeps the numbering", { replies: 1, repliers: [person("Ben Ortiz")], answered: 1 }),
  ]
  await using browser = await chromium.launch()
  const { frame } = await open(browser, 700, list, { ...view, style: "card" })
  await frame.waitForFunction(() => {
    const pin = document.querySelector("drop-comments").shadowRoot.querySelector('[data-id="c1"]')
    return pin && (!pin.querySelector(".chip") || pin.querySelector(".chip img"))
  })
  await frame.waitForFunction(() => {
    const pin = document.querySelector("drop-comments").shadowRoot.querySelector('[data-id="c2"]')
    return pin?.firstChild?.nodeValue === "SL"
  })
  const pins = await frame.evaluate(() =>
    Object.fromEntries(
      [...document.querySelector("drop-comments").shadowRoot.querySelectorAll('[data-slot="comment-mark-pin"]')].map(
        (pin) => {
          const stack = pin.querySelector(".rf")?.getBoundingClientRect()
          const box = pin.getBoundingClientRect()
          return [
            pin.dataset.id,
            {
              plain: !pin.classList.contains("gp"),
              title: pin.title,
              chips: [...pin.querySelectorAll(".chip")].map((chip) =>
                chip.querySelector("img") ? "img" : chip.dataset.initials,
              ),
              more: pin.querySelector(".more")?.dataset.count ?? null,
              beside: stack ? stack.right > box.right && stack.top < box.top : null,
            },
          ]
        },
      ),
    ),
  )
  assert.equal(await frame.evaluate(() => document.querySelectorAll("drop-bubble").length), 0)
  for (const pin of Object.values(pins)) assert.ok(pin.plain)
  assert.deepEqual(pins.c1.chips, ["img"], "the agent's logo")
  assert.match(pins.c1.title, /answered by Claude$/)
  assert.deepEqual(pins.c2.chips, ["BO"])
  assert.match(pins.c2.title, /answered by Ben Ortiz$/)
  assert.deepEqual([pins.c3.chips, pins.c3.more], [["BO", "CP"], "+2"])
  assert.match(pins.c3.title, /answered by Ben Ortiz, Cleo Park and 2 more$/)
  assert.deepEqual([pins.c4.chips, pins.c4.beside], [[], null], "no answer, no stack")
  assert.doesNotMatch(pins.c4.title, /answered/)
  assert.deepEqual(pins.c5.chips, ["BO"], "a page too narrow for the margin")
  for (const id of ["c1", "c2", "c3", "c5"]) assert.ok(pins[id].beside, "the stack sits on the pin's top right")
}, 30_000)

test("a malformed profile image does not interrupt document reply faces", () => {
  const replies = [
    { authorId: "ben", authorName: "Ben Ortiz", authorImage: "https://", agent: null },
    { authorId: "sara", agent: { name: "Claude", image: "/agents/claude.svg" } },
  ]
  assert.deepEqual(answeredBy({ authorId: "sara", agent: null, replies }), {
    answered: 2,
    repliers: [
      { name: "Ben Ortiz", image: null },
      { name: "Claude", image: frameAvatar("/agents/claude.svg") },
    ],
  })
})

test("margin reply faces open the thread without entering document quotes", async () => {
  await using browser = await chromium.launch()
  const markers = [
    text("c2", "behind the new API", {
      replies: 4,
      repliers: [{ name: "Ben Ortiz", image: photo }, person("Cleo Park")],
      answered: 4,
    }),
  ]
  const { frame, page } = await open(
    browser,
    1440,
    markers,
    { ...view, style: "card" },
    `${html}<img id="document-photo" src='${photo}' alt="Document photo">`,
  )
  const avatar = frame.locator("drop-bubble img")
  await avatar.waitFor()
  const box = await avatar.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForFunction(() =>
    window.posts.some((message) => message.type === "marker" || message.type === "image"),
  )
  const click = await page.evaluate(() =>
    window.posts.find((message) => message.type === "marker" || message.type === "image"),
  )
  assert.equal(click.type, "marker")
  assert.equal(click.id, "c2")

  await frame.locator("#document-photo").click()
  await page.waitForFunction(() =>
    window.posts.some((message) => message.type === "image" && message.alt === "Document photo"),
  )

  await frame
    .locator("article p")
    .nth(1)
    .evaluate((paragraph) => {
      const range = document.createRange()
      range.selectNodeContents(paragraph)
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
    })
  const selection = await page.waitForFunction(() =>
    window.posts.find((message) => message.type === "selection" && message.quote),
  )
  const quote = (await selection.jsonValue()).quote
  assert.equal(
    quote,
    "The comments move behind the new API. Drop keeps the numbering, so comment #12 stays #12, and the endpoint returns the same shape.",
  )
  await page.evaluate((markers) => window.toFrame({ type: "markers", markers }), [...markers, text("c5", quote)])
  await frame.locator('drop-bubble[data-id="c5"]').waitFor()
}, 30_000)

test("WebKit quotes stop at either selection boundary inside a loaded reply bubble", async () => {
  await using browser = await webkit.launch()
  const markers = [
    text("c1", "abc", {
      replies: 2,
      repliers: ["Ben Ortiz", "Cleo Park"].map((name) => ({ name, image: photo })),
      answered: 2,
    }),
  ]
  const { frame, page } = await open(browser, 1440, markers, { ...view, style: "card" }, "<p>abc DEF GHI</p>")
  const bubble = frame.locator("drop-bubble")
  await bubble.locator("img").nth(1).waitFor()

  for (const [backward, expected] of [
    [false, "bc"],
    [true, "DEF"],
  ]) {
    await page.evaluate(() => {
      window.posts.length = 0
    })
    await bubble.evaluate((element, backward) => {
      const chip = element.querySelectorAll(".chip")[Number(backward)]
      const outside = backward ? element.nextSibling : element.previousSibling
      getSelection().setBaseAndExtent(outside, backward ? 4 : 1, chip, 0)
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift" }))
    }, backward)
    const result = await page.waitForFunction(() => window.posts.find((message) => message.type === "selection"))
    assert.equal((await result.jsonValue()).quote, expected)
    assert.equal(
      await bubble.evaluate((element, backward) => {
        const selection = getSelection()
        return (
          selection.anchorNode === (backward ? element.nextSibling : element.previousSibling) &&
          selection.anchorOffset === (backward ? 4 : 1) &&
          selection.focusNode === element.querySelectorAll(".chip")[Number(backward)] &&
          selection.focusOffset === 0
        )
      }, backward),
      true,
    )
  }
}, 30_000)

test("on touch, holding a selection keeps the draft highlight and drops the native selection so the OS menu closes", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 390, markers, view, html, { hasTouch: true })
  await frame.evaluate(() => {
    const p = document.querySelector("article p")
    const node = p.firstChild
    const at = node.data.indexOf("every comment")
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + "every comment".length)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  })
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote === "every comment"))
  await page.evaluate(() => {
    window.posts.length = 0
    window.toFrame({ type: "hold-selection" })
  })
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.clear))
  const state = await frame.evaluate(() => ({
    ranges: getSelection().rangeCount,
    draftHighlight: CSS.highlights.get("vh-comment-draft")?.size ?? 0,
  }))
  assert.deepEqual(state, { ranges: 0, draftHighlight: 1 })
}, 30_000)

test("scrolling a selection moves its toolbar without reading the whole article again", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const { page, frame } = await open(browser, 900, [], view, "<p>before</p><p>one</p><p>two</p>".repeat(40))
  await frame.evaluate(() => {
    const article = document.querySelector("article")
    const paragraphs = article.querySelectorAll("p")
    getSelection().setBaseAndExtent(paragraphs[1].firstChild, 0, paragraphs[2].firstChild, 3)
  })
  const latest = async () => {
    const result = await page.waitForFunction(() => window.posts.find((m) => m.type === "selection"))
    await page.evaluate(() => {
      window.posts = []
    })
    return result.jsonValue()
  }
  const first = await latest()
  assert.equal(first.quote, "one two")
  await frame.evaluate(() => {
    const article = document.querySelector("article")
    window.reads = 0
    Object.defineProperty(article, "innerText", {
      get() {
        window.reads++
        return Reflect.get(HTMLElement.prototype, "innerText", article)
      },
    })
    scrollBy(0, 50)
  })
  const moved = await latest()
  assert.deepEqual(moved, {
    ...first,
    rect: { ...first.rect, top: first.rect.top - 50, bottom: first.rect.bottom - 50 },
  })
  assert.equal(await frame.evaluate(() => window.reads), 0)
  await frame.evaluate(() => {
    document.querySelector("article p").firstChild.data = "updated"
    scrollBy(0, 50)
  })
  assert.equal((await latest()).quoteContext.prefix, "updated")
  await frame.evaluate(() => {
    const p = document.querySelectorAll("article p")
    getSelection().setBaseAndExtent(p[4].firstChild, 0, p[5].firstChild, 3)
    scrollBy(0, 50)
  })
  assert.match((await latest()).quoteContext.prefix, /onetwobefore$/)
  await frame.evaluate(() => getSelection().removeAllRanges())
  assert.equal((await latest()).clear, true)
}, 30_000)
