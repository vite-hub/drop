import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { documentFontFaces } from "../../shared/document-fonts.ts"
import { planDocument } from "../../shared/documents.ts"

// Vitest reads CSS `?raw` imports as empty strings, so the frame gets the real stylesheets the way the app builds them.
const css = (name) => readFile(new URL(`../../shared/${name}`, import.meta.url), "utf8")
const [typeset, shell, theme] = await Promise.all(["typeset.css", "document-shell.css", "theme.css"].map(css))
const FONTS = documentFontFaces()

const html = `<h1>Plan</h1>
<p>Drop keeps every comment in its own tables, so both products share one store and one set of numbers.</p>
<h2>What changes</h2>
<p>The comments move behind the new API. Drop keeps the numbering, so comment #12 stays #12, and the endpoint returns the same shape. Resolved threads move too, but nothing shows them.</p>
<h2>Rollout</h2>
<p>We copy every comment behind a flag, then compare both stores for a week.</p>`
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
const markers = [
  text("c1", "one set of numbers", { replies: 1, repliers: [{ name: "Ben" }] }),
  // The dense paragraph: four comments whose cards stack down from their lines.
  text("c2", "behind the new API", { replies: 2 }),
  text("c3", "comment #12 stays #12"),
  text("c4", "the same shape"),
  text("c5", "nothing shows them"),
  text("c6", "behind a flag", { resolved: true }),
  text("c7", "compare both stores", { earlier: true }),
  { ...text("c8", ""), kind: "area", selector: "h1", quote: null, ow: 1000, oh: 1000 },
]

async function open(browser, width, dark = false) {
  const document = planDocument("markdown", "", dark, html).replace(FONTS, `${typeset}${shell}</style><style>${theme}`)
  const escaped = document.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  await context.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "drop.test"
      ? route.fulfill({
          contentType: "text/html",
          body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
            <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
            <script>window.posts = []; addEventListener("message", (e) => {
              if (!e.data?.__drop) return;
              window.posts.push(e.data);
              if (e.data.type === "ready") e.source.postMessage({ __drop: true, type: "markers", markers: ${JSON.stringify(markers)} }, "*");
            });</script>`,
        })
      : route.abort(),
  )
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  const frame = page.frames()[1]
  await frame.waitForFunction(() =>
    document.querySelector("drop-comments")?.shadowRoot.querySelector('[data-slot="comment-mark-pin"]'),
  )
  await frame.evaluate(() => document.fonts.ready)
  return { context, page, frame }
}

/** What the comment layer drew: the margin's cards and bubbles, the pins, and the text's place. */
const drawn = (frame) =>
  frame.evaluate(() => {
    const root = document.querySelector("drop-comments").shadowRoot
    const box = (el) => el.getBoundingClientRect()
    return {
      rail: document.documentElement.getAttribute("data-drop-rail"),
      scroll: document.documentElement.scrollWidth - innerWidth,
      width: innerWidth,
      text: box(document.querySelector("main > article > p")).right,
      cards: [...root.querySelectorAll(".rail .g")].map((group) => ({
        id: group.dataset.id,
        ...box(group.querySelector(".cr-card")).toJSON(),
        display: getComputedStyle(group.querySelector(".cr-card")).display,
      })),
      pins: [...root.querySelectorAll('[data-slot="comment-mark-pin"]')].map((pin) => pin.dataset.id),
      // Each bubble in the page's own text: its box, its count, and the box of the character after it.
      bubbles: Object.fromEntries(
        [...document.querySelectorAll("drop-bubble")].map((bubble) => {
          const next = bubble.nextSibling
          const after = document.createRange()
          if (next?.nodeType === 3 && next.data.length) {
            after.setStart(next, 0)
            after.setEnd(next, 1)
          }
          return [
            bubble.dataset.id,
            {
              ...box(bubble).toJSON(),
              count: getComputedStyle(bubble.querySelector("b") ?? bubble, "::before").content,
              after: next?.nodeType === 3 ? after.getBoundingClientRect().toJSON() : null,
            },
          ]
        }),
      ),
      outlines: root.querySelectorAll('.marks > [data-slot="comment-mark-area"].t').length,
      margin: CSS.highlights.get("drop-margin")?.size ?? 0,
    }
  })

test("open text comments on a wide doc sit beside their text as bubbles and margin cards", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const geometry = () =>
    frame.evaluate(() => {
      const boxes = []
      const walker = document.createTreeWalker(document.querySelector("article"), NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (walker.nextNode()) {
        range.selectNodeContents(walker.currentNode)
        for (const rect of range.getClientRects()) boxes.push([rect.x, rect.y, rect.width, rect.height])
      }
      return { boxes, scrollY }
    })
  const before = await geometry()
  const working = { name: "Claude Code", label: "Working" }
  const change = (activity) =>
    page.evaluate(
      (markers) =>
        document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "markers", markers }, "*"),
      markers.map((m) => (m.id === "c1" ? { ...m, activity } : m)),
    )
  await change(working)
  const dots = frame.locator('drop-bubble[data-id="c1"] .drop-dots')
  await dots.waitFor()
  assert.deepEqual(await geometry(), before)
  await change(null)
  await dots.waitFor({ state: "detached" })
  assert.deepEqual(await geometry(), before)
  const wide = await drawn(frame)
  assert.equal(wide.rail, "open")
  assert.equal(wide.scroll, 0)
  assert.deepEqual(
    wide.cards.map((card) => card.id),
    ["c1", "c2", "c3", "c4", "c5"],
  )
  // Resolved comments, comments from an earlier version, and areas keep their pins.
  assert.deepEqual(wide.pins.toSorted(), ["c6", "c7", "c8"])
  assert.match(wide.bubbles.c2.count, /3"$/)
  // Only the pinned comments keep their outlines.
  assert.equal(wide.margin, 5)
  assert.equal(wide.outlines, 2)
  for (const [index, card] of wide.cards.entries()) {
    const bubble = wide.bubbles[card.id]
    // The bubble takes its own room in the line: the text after it starts where it ends.
    if (bubble.after && bubble.after.top < bubble.bottom) assert.ok(bubble.after.left >= bubble.right - 0.5, card.id)
    assert.equal(card.display, "block")
    assert.ok(card.left > wide.text, "the card sits right of the text")
    assert.ok(card.right <= wide.width, "the card stays on screen")
    // Level with its line, or below the card before it.
    assert.ok(card.top >= bubble.top - 12)
    if (index) assert.ok(card.top >= wide.cards[index - 1].bottom + 7)
  }

  const view = (pins) =>
    page.evaluate(
      (pins) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "view", pins }, "*"),
      pins,
    )
  await view(false)
  await frame.locator("drop-bubble").first().waitFor({ state: "hidden" })
  assert.deepEqual(await geometry(), before)
  await view(true)
  await frame.locator("drop-bubble").first().waitFor()
  assert.deepEqual(await geometry(), before)
  assert.deepEqual(
    (await drawn(frame)).cards.map((card) => card.top),
    wide.cards.map((card) => card.top),
  )

  // Hovering a card marks its text and its bubble; clicking it opens its thread, as a pin does.
  const card = frame.locator("drop-comments .rail .cr-card").nth(2)
  await card.hover()
  const hovered = await frame.evaluate(() => ({
    checked: [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".cr-tg")].map((t) => t.checked),
    bubble: document.querySelector('drop-bubble[data-id="c3"]').hasAttribute("data-on"),
    active: CSS.highlights.get("drop-margin-active").size,
  }))
  assert.deepEqual(hovered, { checked: [false, false, true, false, false], bubble: true, active: 1 })
  assert.deepEqual(await geometry(), before)
  await card.click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "marker" && m.id === "c3"))

  // The thread Drop shows keeps its card raised once the pointer leaves.
  await page.mouse.move(5, 5)
  await page.evaluate(() =>
    document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "active", id: "c4" }, "*"),
  )
  await frame.waitForFunction(
    () => document.querySelector("drop-comments").shadowRoot.querySelectorAll(".cr-tg")[3].checked,
  )
}, 30_000)

test("on a narrow doc every comment keeps its pin, with no sideways scroll", async () => {
  await using browser = await chromium.launch()
  const { frame } = await open(browser, 390)
  const narrow = await drawn(frame)
  assert.equal(narrow.rail, "reserved")
  assert.equal(narrow.scroll, 0)
  assert.deepEqual(narrow.cards, [])
  assert.equal(narrow.pins.length, 8)
}, 30_000)

test("leaving the frame clears quote hover while keeping the open thread raised", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  // Leave room in the parent for the pointer to exit the iframe without crossing other text inside it.
  await page.locator("iframe").evaluate((el) => {
    el.style.height = "850px"
  })
  const quote = await frame.evaluate(() => {
    const node = document.querySelector("p").firstChild
    const range = document.createRange()
    const start = node.data.indexOf("one set of numbers")
    range.setStart(node, start)
    range.setEnd(node, start + "one set of numbers".length)
    const rect = range.getClientRects()[0]
    return { x: rect.left + 2, y: (rect.top + rect.bottom) / 2 }
  })
  const state = () =>
    frame.evaluate(() => ({
      checked: [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".cr-tg")].map((t) => t.checked),
      bubbles: [...document.querySelectorAll("drop-bubble[data-on]")].map((b) => b.dataset.id),
      active: CSS.highlights.get("drop-margin-active").size,
    }))
  const hover = async () => {
    await page.mouse.move(quote.x, quote.y)
    await frame.waitForFunction(() => document.querySelector('drop-bubble[data-id="c1"]').hasAttribute("data-on"))
  }
  await hover()
  await page.mouse.move(10, 880)
  await frame.evaluate(() => new Promise(requestAnimationFrame))
  assert.deepEqual(await state(), { checked: [false, false, false, false, false], bubbles: [], active: 0 })

  await page.evaluate(() =>
    document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "active", id: "c4" }, "*"),
  )
  await frame.waitForFunction(() => document.querySelector('drop-bubble[data-id="c4"]').hasAttribute("data-on"))
  await hover()
  await page.mouse.move(10, 880)
  await frame.evaluate(() => new Promise(requestAnimationFrame))
  assert.deepEqual(await state(), { checked: [false, false, false, true, false], bubbles: ["c4"], active: 1 })

  // A queued quote hit must not restore hover after the document loses the pointer or the window loses focus.
  for (const event of ["mouseleave", "blur"]) {
    await frame.evaluate(
      ({ quote, event }) => {
        document.dispatchEvent(new MouseEvent("mousemove", { clientX: quote.x, clientY: quote.y }))
        const target = event === "blur" ? window : document
        target.dispatchEvent(new Event(event))
        return new Promise(requestAnimationFrame)
      },
      { quote, event },
    )
    assert.deepEqual(await state(), { checked: [false, false, false, true, false], bubbles: ["c4"], active: 1 })
  }
}, 30_000)

test("a comment being written on a selection keeps its card's place in the margin, where the card lands once sent", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const toFrame = (message) =>
    page.evaluate(
      (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*"),
      message,
    )
  await frame.evaluate(() => {
    const p = document.querySelectorAll("main > article > p")[2]
    const node = p.firstChild
    const at = node.data.indexOf("for a week")
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + "for a week".length)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    document.dispatchEvent(new MouseEvent("mouseup"))
  })
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote === "for a week"))
  await toFrame({ type: "hold-selection" })
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-place"))
  const place = await page.evaluate(() => window.posts.findLast((m) => m.type === "draft-place"))
  const line = await frame.evaluate(() => {
    const r = CSS.highlights.get("vh-comment-draft").values().next().value.getClientRects()
    return r[r.length - 1].toJSON()
  })
  const cards = (await drawn(frame)).cards
  assert.equal(place.rail, true)
  // In the margin with the other cards, level with the quote's line.
  assert.equal(Math.round(place.rect.right), Math.round(cards[0].right))
  assert.ok(place.rect.top >= line.top - 1)

  // Sent: the comment's card takes the place the composer was over, and the place goes.
  await toFrame({ type: "markers", markers: [...markers, text("c9", "for a week")] })
  await toFrame({ type: "clear-selection" })
  await frame.waitForFunction(() =>
    document.querySelector("drop-comments").shadowRoot.querySelector('.rail .g[data-id="c9"]'),
  )
  const sent = (await drawn(frame)).cards.find((card) => card.id === "c9")
  assert.equal(Math.round(sent.left), Math.round(place.rect.left))
  assert.equal(Math.round(sent.top), Math.round(place.rect.top))
  assert.equal(
    await frame.evaluate(() => document.querySelector("drop-comments").shadowRoot.querySelector(".slot")),
    null,
  )
}, 30_000)

test("a margin card's avatar without a picture is tinted by its author's name", async () => {
  await using browser = await chromium.launch()
  const { frame } = await open(browser, 1440)
  const colors = await frame.evaluate(() =>
    [...document.querySelector("drop-comments").shadowRoot.querySelectorAll(".rail .g .cr-av")].map(
      (avatar) => getComputedStyle(avatar).backgroundColor,
    ),
  )
  assert.ok(colors.length > 0)
  for (const color of colors) assert.notEqual(color, "rgba(0, 0, 0, 0)")
}, 30_000)

test("an open thread is written in where it is: over its margin card, else beside its pin, and a page click puts it away", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const say = (message) =>
    page.evaluate(
      (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*"),
      message,
    )
  const placeOf = (id) =>
    page
      .waitForFunction((id) => window.posts.findLast((m) => m.type === "draft-place" && m.id === id), id)
      .then((handle) => handle.jsonValue())

  // A comment in the margin: Drop hears where its card is, so the thread covers the card.
  await say({ type: "active", id: "c2" })
  const card = await placeOf("c2")
  const cardBox = await frame.evaluate(() => {
    const r = document
      .querySelector("drop-comments")
      .shadowRoot.querySelector('.rail .g[data-id="c2"] > .cr-card')
      .getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  })
  assert.equal(card.rail, true)
  assert.deepEqual(card.rect, cardBox)

  // Once the thread floats over it, the card hides under it, so its ring and shadow don't peek out at the corners.
  const cardShows = () =>
    frame.evaluate(
      () =>
        getComputedStyle(
          document.querySelector("drop-comments").shadowRoot.querySelector('.rail .g[data-id="c2"] > .cr-card'),
        ).visibility,
    )
  assert.equal(await cardShows(), "visible")
  await say({ type: "active", id: "c2", covered: true })
  await frame.waitForFunction(
    () =>
      getComputedStyle(
        document.querySelector("drop-comments").shadowRoot.querySelector('.rail .g[data-id="c2"] > .cr-card'),
      ).visibility === "hidden",
  )

  // An area keeps its pin: Drop hears where the pin and its area are, so the thread opens beside them.
  await say({ type: "active", id: "c8" })
  const pin = await placeOf("c8")
  // With its area: the thread goes beside both, so it never covers what the comment is about.
  const pinBox = await frame.evaluate(() => {
    const root = document.querySelector("drop-comments").shadowRoot
    const p = root.querySelector('[data-slot="comment-mark-pin"][data-id="c8"]').getBoundingClientRect()
    const a = root.querySelector('[data-slot="comment-mark-area"][data-for="c8"]').getBoundingClientRect()
    return {
      left: Math.min(p.left, a.left),
      top: Math.min(p.top, a.top),
      right: Math.max(p.right, a.right),
      bottom: Math.max(p.bottom, a.bottom),
    }
  })
  assert.equal(pin.rail, false)
  assert.equal(pin.pin, true)
  assert.deepEqual(pin.rect, pinBox)
  // Another thread open: the first card shows again.
  assert.equal(await cardShows(), "visible")

  // A click on the page away from the pins puts the thread away; with none open, a click says nothing.
  await frame.locator("p").first().click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "page-click"))
  await say({ type: "active", id: null })
  const clicks = await page.evaluate(() => window.posts.filter((m) => m.type === "page-click").length)
  await frame.locator("p").first().click()
  await frame.evaluate(() => new Promise(requestAnimationFrame))
  assert.equal(await page.evaluate(() => window.posts.filter((m) => m.type === "page-click").length), clicks)
}, 30_000)

test("a saved area is a 1px grey line with no fill, firmer while its thread is open, and the one drawn is ViteHub's comment blue", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const look = () =>
    frame.evaluate(() => {
      const root = document.querySelector("drop-comments").shadowRoot
      const style = (el) => {
        const css = getComputedStyle(el)
        return { border: css.borderTopColor, width: css.borderTopWidth, fill: css.backgroundColor }
      }
      const drawing = document.createElement("div")
      drawing.dataset.slot = "comment-mark-area"
      drawing.dataset.draft = "true"
      root.querySelector(".draft").appendChild(drawing)
      // ViteHub's comment blue (--vh-comment-mark in @vite-hub/ui/comment-marks.css) for the one being drawn, and its
      // ink (the page's text color) at 22% and 45% for saved areas (Drop comment #1).
      const color = (value) => {
        probe.style.color = value
        return getComputedStyle(probe).color
      }
      const probe = document.createElement("i")
      document.body.appendChild(probe)
      const host = getComputedStyle(root.host)
      const mark = host.getPropertyValue("--vh-comment-mark").trim()
      const ink = host.getPropertyValue("--vh-comment-ink").trim()
      const result = {
        area: style(root.querySelector('[data-slot="comment-mark-area"][data-for="c8"]')),
        draft: style(drawing),
        blue: color(mark),
        soft: color(`color-mix(in oklab, ${ink} 22%, transparent)`),
        firm: color(`color-mix(in oklab, ${ink} 45%, transparent)`),
      }
      probe.remove()
      drawing.remove()
      return result
    })
  const saved = await look()
  // A soft grey line with no fill: it shows on a light page and a dark one, and covers nothing.
  assert.equal(saved.area.border, saved.soft)
  assert.equal(saved.area.width, "1px")
  assert.equal(saved.area.fill, "rgba(0, 0, 0, 0)")
  assert.equal(saved.draft.border, saved.blue)
  assert.equal(saved.draft.width, "2px")

  await page.evaluate(() =>
    document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "active", id: "c8" }, "*"),
  )
  await frame.waitForFunction(() => {
    const area = document
      .querySelector("drop-comments")
      .shadowRoot.querySelector('[data-slot="comment-mark-area"][data-for="c8"]')
    return area.dataset.active === "true" && !area.getAnimations().length
  })
  const focused = await look()
  assert.equal(focused.area.border, focused.firm, "the open thread's area is a firmer grey, not blue")
  assert.equal(focused.area.width, "1px")
  assert.equal(focused.area.fill, "rgba(0, 0, 0, 0)")
}, 30_000)

test("margin quotes deepen the same blue on hover without an underline on light and dark docs", async () => {
  await using browser = await chromium.launch()
  for (const dark of [false, true]) {
    const { context, frame } = await open(browser, 1440, dark)
    await frame.waitForFunction(() => CSS.highlights.get("drop-margin")?.size === 5)
    const look = await frame.evaluate(() => {
      const mark = getComputedStyle(document.documentElement).getPropertyValue("--vh-comment-mark").trim()
      const probe = document.body.appendChild(document.createElement("i"))
      const color = (value) => ((probe.style.color = value), getComputedStyle(probe).color)
      const paragraph = document.querySelector("main > article > p")
      const quote = getComputedStyle(paragraph, "::highlight(drop-margin)")
      const active = getComputedStyle(paragraph, "::highlight(drop-margin-active)")
      const result = {
        mark: color(mark),
        // The area's blue, from the shadow host (@vite-hub/ui/comment-marks.css).
        area: color(getComputedStyle(document.querySelector("drop-comments")).getPropertyValue("--vh-comment-mark")),
        fill: quote.backgroundColor,
        active: active.backgroundColor,
        decorations: [quote.textDecorationLine, active.textDecorationLine],
        wantFill: color(`color-mix(in srgb, ${mark} 15%, transparent)`),
        wantActive: color(`color-mix(in srgb, ${mark} 32%, transparent)`),
      }
      probe.remove()
      return result
    })
    assert.equal(look.mark, look.area, dark ? "dark" : "light")
    assert.equal(look.fill, look.wantFill)
    assert.equal(look.active, look.wantActive)
    assert.deepEqual(look.decorations, ["none", "none"])
    await context.close()
  }
}, 30_000)

test("with comments hidden, an area Drop still shows draws alone, and pops out with its pin when it goes", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const say = (message) =>
    page.evaluate(
      (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*"),
      message,
    )
  const layer = () =>
    frame.evaluate(() => {
      const root = document.querySelector("drop-comments").shadowRoot
      const visible = (selector) =>
        [...root.querySelectorAll(selector)]
          .filter((el) => el.checkVisibility())
          .map((el) => el.dataset.id ?? el.dataset.for)
      return {
        pins: visible('.marks > [data-slot="comment-mark-pin"]'),
        areas: visible('.marks > [data-slot="comment-mark-area"]'),
        rail: document.documentElement.getAttribute("data-drop-rail"),
        leaving: root.querySelectorAll(".leave > *").length,
      }
    })
  await say({ type: "view", pins: false, only: ["c8"] })
  await frame.locator("drop-bubble").first().waitFor({ state: "hidden" })
  assert.deepEqual(await layer(), { pins: ["c8"], areas: ["c8"], rail: "open", leaving: 0 })
  await say({ type: "view", pins: false, only: [] })
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".leave > *"))
  assert.deepEqual(await layer(), { pins: [], areas: [], rail: "open", leaving: 2 })
  await frame.waitForFunction(() => !document.querySelector("drop-comments").shadowRoot.querySelector(".leave > *"))
}, 30_000)

test("missing earlier-version anchors stay unplaced while overlays are hidden or temporarily revealed", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const missing = [
    text("missing-text", "A paragraph removed in version two", { earlier: true }),
    { ...markers[7], id: "missing-area", selector: "#removed", earlier: true },
    { ...markers[7], id: "changed-area", label: 'h1 "Old title"', earlier: true },
  ]
  const say = async (message) => {
    await page.evaluate((message) => {
      document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*")
    }, message)
    await frame.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.waitForFunction(() => window.posts.some((message) => message.type === "unplaced"))
    return page.evaluate(() => window.posts.findLast((message) => message.type === "unplaced").ids)
  }
  const expected = missing.map((marker) => marker.id).sort()
  assert.deepEqual((await say({ type: "markers", markers: [...markers, ...missing] })).sort(), expected)
  for (const view of [
    { pins: false, only: [] },
    { pins: false, only: ["c8"] },
    { pins: false, only: [] },
    { pins: true },
  ]) {
    assert.deepEqual((await say({ type: "view", ...view })).sort(), expected)
  }
}, 30_000)

test("words selected inside text the page is editing get no Comment or Suggest bar", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  const select = (selector) =>
    frame.evaluate((selector) => {
      const p = document.querySelector(selector)
      const range = document.createRange()
      range.selectNodeContents(p)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      document.dispatchEvent(new MouseEvent("mouseup"))
    }, selector)
  await frame.evaluate(() => {
    const p = document.createElement("p")
    p.id = "price"
    p.textContent = "39 per surveyor, monthly"
    p.contentEditable = "plaintext-only"
    document.querySelector("main > article").append(p)
  })
  await select("#price")
  await select("main > article > p:first-of-type")
  await page.waitForFunction(() =>
    window.posts.some((m) => m.type === "selection" && m.quote?.startsWith("Drop keeps")),
  )
  assert.deepEqual(
    await page.evaluate(() => window.posts.filter((m) => m.type === "selection" && m.quote?.includes("surveyor"))),
    [],
  )
}, 30_000)

test("a comment stays on the selected occurrence of repeated words after the paragraph is replaced", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  await frame.evaluate(() => {
    const p = document.createElement("p")
    p.id = "stock"
    p.textContent = "Available in Madrid. Available in Bilbao."
    document.querySelector("main > article").append(p)
    const range = document.createRange()
    const at = p.textContent.lastIndexOf("Available")
    range.setStart(p.firstChild, at)
    range.setEnd(p.firstChild, at + "Available in ".length)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    document.dispatchEvent(new MouseEvent("mouseup"))
  })
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote === "Available in"))
  const selected = await page.evaluate(() => window.posts.findLast((m) => m.type === "selection"))
  assert.deepEqual(selected.quoteContext, { prefix: "Available in Madrid. ", suffix: " Bilbao." })
  await frame.evaluate(() => {
    getSelection().removeAllRanges()
    document.querySelector("#stock").innerHTML = "<b>Today</b> Available in Madrid. Available  in Bilbao."
  })
  const marker = text("c9", selected.quote, { selector: selected.selector, quoteContext: selected.quoteContext })
  const show = () =>
    page.evaluate(
      (marker) =>
        document
          .querySelector("iframe")
          .contentWindow.postMessage({ __drop: true, type: "markers", markers: [marker] }, "*"),
      marker,
    )
  await show()
  await frame.waitForSelector('#stock drop-bubble[data-id="c9"]')
  assert.equal(
    await frame.evaluate(() => document.querySelector("#stock drop-bubble").nextSibling.textContent),
    " Bilbao.",
  )
  await frame.evaluate(() => {
    const stock = document.querySelector("#stock")
    stock.textContent = "Available in Madrid."
    stock.insertAdjacentHTML("afterend", '<p id="moved">Available in Bilbao.</p>')
  })
  await show()
  await frame.waitForSelector('#moved drop-bubble[data-id="c9"]')
  assert.equal(
    await frame.evaluate(() => document.querySelector("#moved drop-bubble").nextSibling.textContent),
    " Bilbao.",
  )
})

test("a truncated quote keeps the next selected character as context", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  await frame.evaluate(() => {
    const p = document.createElement("p")
    const words = "x".repeat(500)
    p.textContent = words + "A " + words + "B"
    document.querySelector("main > article").append(p)
    getSelection().setBaseAndExtent(p.firstChild, 0, p.firstChild, 501)
    document.dispatchEvent(new MouseEvent("mouseup"))
  })
  await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote))
  const selected = await page.evaluate(() => window.posts.findLast((m) => m.type === "selection"))
  assert.equal(selected.quote, "x".repeat(500))
  assert.equal(selected.quoteContext.suffix, "A " + "x".repeat(30))
})

test("rendering many margin cards batches height reads instead of forcing a layout per card", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, 1440)
  // Keep document height stable so adding 12 cards doesn't toggle a vertical scrollbar and trigger a second render.
  await frame.evaluate(() => {
    document.body.style.minHeight = "2000px"
  })
  await frame.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const many = [
    "The comments move",
    "own tables",
    "both products",
    "share one store",
    "one set of numbers",
    "behind the new API",
    "keeps the numbering",
    "comment #12 stays #12",
    "returns the same shape",
    "Resolved threads move",
    "nothing shows them",
    "compare both stores",
  ].map((quote, i) => text(`m${i + 1}`, quote))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const layouts = async () =>
    (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "LayoutCount").value
  // The comment layer can lay out again a little after it draws, so each count waits until no more layouts come.
  const settled = async () => {
    for (let last = await layouts(); ;) {
      await page.waitForTimeout(200)
      const now = await layouts()
      if (now === last) return now
      last = now
    }
  }
  const renderLayouts = async (list) => {
    const before = await settled()
    await page.evaluate(
      (markers) =>
        document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "markers", markers }, "*"),
      list,
    )
    await frame.waitForFunction(
      (n) => document.querySelector("drop-comments").shadowRoot.querySelectorAll(".rail .cr-card").length === n,
      list.length,
    )
    return (await settled()) - before
  }
  const two = await renderLayouts(many.slice(0, 2))
  const twelve = await renderLayouts(many)
  const cards = (await drawn(frame)).cards
  assert.equal(cards.length, 12)
  for (let i = 1; i < cards.length; i++) assert.ok(cards[i].top >= cards[i - 1].bottom + 7)
  assert.ok(twelve <= two + 2, `12 margin cards caused ${twelve} layouts vs ${two} for 2 cards`)
}, 30_000)

test("scrolling tracks sticky and transformed quotes without replacing cards", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const { page, frame } = await open(browser, 1440)
  await frame.evaluate(() => {
    document.querySelector("article").innerHTML = `
      <div id="wide" style="overflow:auto;width:520px">
        <div style="width:1600px"><span style="position:sticky;left:0">Sticky</span>
        <span style="display:inline-block;margin-left:240px;transform:scale(.9)">Moving</span></div>
      </div>
      <pre style="overflow:auto;width:520px"><code>${"abc".repeat(120)}</code></pre>
      <p>Outside</p>`
  })
  await page.evaluate(
    (markers) =>
      document.querySelector("iframe").contentWindow.postMessage({ __drop: true, type: "markers", markers }, "*"),
    [
      text("s0", "Sticky"),
      text("s1", "Moving", {
        replies: 1,
        repliers: [{ name: "Ben", image: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" }],
      }),
      text("s2", "Outside"),
    ],
  )
  await frame.waitForFunction(() => document.querySelector('#wide drop-bubble[data-id="s1"] img'))
  const result = await frame.evaluate(async () => {
    const tick = () => new Promise((resolve) => requestAnimationFrame(resolve))
    await tick()
    await tick()
    const rail = document.querySelector("drop-comments").shadowRoot.querySelector(".rail")
    const hits = []
    const offsets = []
    for (const selector of ["pre", "#wide"]) {
      document.querySelector(selector).scrollLeft = 160
      await tick()
      await tick()
      offsets.push(document.querySelector(selector).scrollLeft)
      for (const el of document.querySelectorAll("#wide > div > span, article > p")) {
        const range = document.createRange()
        range.selectNodeContents(el.firstChild)
        const r = range.getBoundingClientRect()
        document.dispatchEvent(new MouseEvent("mousemove", { clientX: r.left + 5, clientY: r.top + 5 }))
        await tick()
        hits.push(document.querySelector("drop-bubble[data-on]")?.dataset.id)
      }
    }
    return { offsets, hits, kept: rail.isConnected }
  })
  assert.deepEqual(result.offsets, [160, 160])
  assert.deepEqual(result.hits, ["s0", "s1", "s2", "s0", "s1", "s2"])
  assert.ok(result.kept)
})
