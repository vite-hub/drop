import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { afterAll, beforeAll, test } from "vite-plus/test"
import { previewSandbox } from "../../app/utils/feedback.ts"
import { blockKey } from "../../shared/draft-blocks.ts"
import { planDocument } from "../../shared/documents.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const source = `# Weekend trip

We leave Friday after work, see [the map](https://example.com/map).

::draft{#d1 author="Fran"}
Somewhere **quiet** near [the map](https://example.com/map).
::

Packing list comes later.
`

const screenshotModule = await readFile(new URL(import.meta.resolve("modern-screenshot")), "utf8")
const styles = await readFile(new URL("../../shared/typeset.css", import.meta.url), "utf8")

let browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(() => browser?.close())

async function open(markdown = source, name = "draft-mode.md", options = {}) {
  const { html } = await renderMarkdownCached(name, async () => markdown)
  const escaped = planDocument("markdown", markdown, false, html)
    .replace("</head>", `<style>${styles}</style></head>`)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, ...options })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === "drop.test" && url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: screenshotModule,
      })
    if (url.hostname !== "drop.test" || url.pathname !== "/") return route.abort()
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<iframe sandbox="${previewSandbox("markdown")}" srcdoc="${escaped}" style="width:100vw;height:100vh;border:0"></iframe>
        <textarea></textarea>
        <script>window.posts = []; addEventListener("message", (e) => {
          if (!e.data?.__drop) return;
          window.posts.push(e.data)
          if (e.data.type === "edit-at") document.querySelector("textarea").focus({ preventScroll: true })
          if (e.data.type === "selection" && e.data.quote) document.querySelector("iframe").focus()
        });
        window.toFrame = (m) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...m }, "*");</script>`,
    })
  })
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
  const frame = page.frames()[1]
  const posted = (type) => page.evaluate((kind) => window.posts.filter((m) => m.type === kind), type)
  const nextPost = (type, after) =>
    page
      .waitForFunction(
        ([kind, seen]) =>
          window.posts.filter((m) => m.type === kind).length > seen && window.posts.findLast((m) => m.type === kind),
        [type, after],
      )
      .then((handle) => handle.jsonValue())
  async function readPoint(after) {
    const click = await nextPost("edit-at", after)
    assert.equal(click.point, undefined, "clicking does not send the whole document")
    const count = (await posted("edit-point")).length
    await page.evaluate((id) => {
      window.toFrame({ type: "edit-preview", id, text: "Hello ", caret: 6 })
      window.toFrame({ type: "edit-point", id })
    }, click.id)
    const result = await nextPost("edit-point", count)
    assert.equal(result.id, click.id)
    return result.point
  }
  return { page, frame, posted, nextPost, readPoint }
}

test("in draft mode a click holds a place under the paragraph and tells Drop where its editor goes", async () => {
  const { page, frame, posted, nextPost } = await open()
  await frame.locator("p", { hasText: "We leave Friday" }).click()
  assert.equal(await frame.locator("[data-draft-composer]").count(), 0, "a click outside draft mode opens nothing")

  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  await frame.locator("p", { hasText: "We leave Friday" }).click({ position: { x: 20, y: 5 } })
  const opened = await nextPost("draft-open", 0)
  const notes = frame.locator("[data-draft-composer] .drop-draft-notes")
  assert.equal(
    await frame.evaluate(() => document.querySelector("[data-draft-composer]").previousElementSibling.localName),
    "p",
  )
  assert.deepEqual(opened.write, {
    op: "add",
    anchor: { kind: "block", key: blockKey("We leave Friday after work, see the map."), nth: 0, index: 1, count: 4 },
  })
  assert.equal(opened.source, "")
  const box = await notes.evaluate((el) => el.getBoundingClientRect().toJSON())
  assert.deepEqual(
    [opened.rect.left, opened.rect.top, opened.rect.right].map(Math.round),
    [box.left, box.top, box.right].map(Math.round),
  )

  await frame.locator("p", { hasText: "Packing list" }).click()
  assert.equal(await frame.locator("[data-draft-composer]").count(), 1, "a click while a draft is open opens no other")
  assert.equal((await posted("draft-open")).length, 1)

  const rects = (await posted("draft-rect")).length
  await page.evaluate(() => window.toFrame({ type: "draft-size", height: 140 }))
  const moved = await nextPost("draft-rect", rects)
  assert.equal(Math.round(moved.rect.bottom - moved.rect.top), 140, "the box grows to the editor's height")

  await page.evaluate(() => window.toFrame({ type: "draft-close" }))
  await frame.waitForFunction(() => !document.querySelector("[data-draft-composer]"))
  await page.close()
})

test("in draft mode a click on a block's text opens its Markdown, and Copy prompt still copies", async () => {
  const { page, frame, nextPost } = await open()
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  const notes = frame.locator("section[data-draft='d1'] .drop-draft-notes")
  await notes.click()
  const opened = await nextPost("draft-open", 0)
  assert.deepEqual(opened.write, { op: "edit", id: "d1" })
  assert.equal(opened.source, "Somewhere **quiet** near [the map](https://example.com/map).")
  assert.equal(await frame.locator("section[data-draft='d1'][data-draft-editing]").count(), 1)
  assert.equal(await notes.evaluate((el) => getComputedStyle(el).visibility), "hidden", "Drop's editor takes its place")
  await page.evaluate(() => window.toFrame({ type: "draft-close" }))
  await frame.waitForFunction(() => !document.querySelector("[data-draft-editing]"))
  assert.equal(await notes.locator("strong").innerText(), "quiet")

  await frame.locator("section[data-draft='d1']").click({ position: { x: 4, y: 20 } })
  const after = await nextPost("draft-open", 1)
  assert.deepEqual(after.write, { op: "add", anchor: { kind: "draft", id: "d1" } })
  await page.evaluate(() => window.toFrame({ type: "draft-close" }))

  await frame.locator("[data-draft-prompt='d1']").click()
  await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-prompt" && m.id === "d1"))
  await page.close()
})

test("the open box reports where it moves as the page scrolls, and leaving draft mode closes it", async () => {
  const { page, frame, nextPost } = await open()
  await page.setViewportSize({ width: 1000, height: 240 })
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  await frame.locator("h1").click()
  const opened = await nextPost("draft-open", 0)
  await page.evaluate(() => window.toFrame({ type: "draft-size", height: 400 }))
  await frame.waitForFunction(() => document.documentElement.scrollHeight > innerHeight + 60)
  await frame.evaluate(() => scrollBy(0, 60))
  const moved = await page
    .waitForFunction(
      (top) => window.posts.findLast((m) => m.type === "draft-rect" && m.rect.top < top - 30),
      opened.rect.top,
    )
    .then((handle) => handle.jsonValue())
  assert.equal(Math.round(opened.rect.top - moved.rect.top), 60)

  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: false }))
  await frame.waitForFunction(() => !document.querySelector("[data-draft-composer]"))
  await page.close()
})

test("the thread button on a Human only block starts a thread about it, then opens that thread", async () => {
  const { page, frame, posted, nextPost } = await open()
  const block = frame.locator("section[data-draft='d1']")
  const border = () => block.evaluate((el) => getComputedStyle(el).borderTopStyle)
  const start = block.getByRole("button", { name: "Start a thread" })
  assert.equal(await start.isVisible(), false, "nobody who can't comment sees it")
  await page.evaluate(() => window.toFrame({ type: "draft-tools", on: false, comments: true }))
  await start.click()
  const area = await nextPost("area", 0)
  assert.deepEqual([area.start, area.ox, area.oy, area.ow, area.oh], [true, 0, 0, 1000, 1000])
  assert.equal(await border(), "solid", "its own border shows what the message is about")
  assert.equal(await frame.locator("drop-comments .da:visible").count(), 0, "no second frame crosses the pill")

  await page.evaluate(
    ({ selector, label, ox, oy, ow, oh }) =>
      window.toFrame({
        type: "markers",
        markers: [{ id: "about", n: 1, kind: "area", selector, label, ox, oy, ow, oh, replies: 2, unread: true }],
        on: true,
        scroll: null,
      }),
    area,
  )
  await page.evaluate(() => window.toFrame({ type: "clear-area" }))
  const thread = block.getByRole("button", { name: "Open the thread, 3 messages, new replies" })
  await thread.click()
  assert.equal((await nextPost("marker", 0)).id, "about")
  await page.evaluate(() => window.toFrame({ type: "focus", id: "about", open: true }))
  assert.equal((await nextPost("marker", 1)).focused, true)
  assert.equal((await posted("area")).length, 1)

  await page.evaluate(({ selector, label, ox, oy, ow, oh }) => {
    const anchor = { kind: "area", selector, label, ox, oy, ow, oh }
    window.toFrame({
      type: "markers",
      markers: [
        { ...anchor, id: "about", n: 1 },
        { ...anchor, id: "another", n: 2 },
      ],
      on: true,
      scroll: null,
    })
  }, area)
  await page.evaluate(() => window.toFrame({ type: "view", pins: false }))
  await block.getByRole("button", { name: "Comment", exact: true }).waitFor()
  assert.equal(await block.locator(".drop-draft-thread[data-count], .drop-draft-thread > i").count(), 0)
  await block.getByRole("button", { name: "Comment", exact: true }).click()
  assert.equal((await nextPost("area", 1)).start, true)
  await page.evaluate(() => {
    window.toFrame({ type: "clear-area" })
    window.toFrame({ type: "view", pins: true })
  })
  for (const [index, id] of ["about", "another"].entries()) {
    await block.getByRole("button", { name: "Choose from 2 threads" }).click()
    const before = (await posted("marker")).length
    await frame.getByRole("button", { name: "#" + (index + 1), exact: true }).click()
    assert.equal((await nextPost("marker", before)).id, id)
  }
  await page.close()
})

test("a message's picture frames the block where it ends up once the chat opens beside the page", async () => {
  const { page, frame, nextPost } = await open()
  const block = frame.locator("section[data-draft='d1']")
  await page.evaluate(() => {
    window.toFrame({ type: "draft-tools", on: false, comments: true })
    addEventListener("message", (e) => {
      if (e.data?.type === "area") document.querySelector("iframe").style.width = "480px"
    })
  })
  const place = () =>
    block.evaluate((el) => {
      const { left, right } = el.getBoundingClientRect()
      return { left, right }
    })
  const before = await place()
  await block.getByRole("button", { name: "Start a thread" }).click()
  await nextPost("area-shot", 0)
  const after = await place()
  assert.ok(before.right - before.left - (after.right - after.left) > 100, "the page was laid out again")
  const width = await page.evaluate(async () => {
    const { image } = window.posts.find((m) => m.type === "area-shot")
    return (await createImageBitmap(image)).width
  })
  const shown = Math.min(480, after.right + 24) - Math.max(0, after.left - 24)
  assert.ok(Math.abs(width - shown) <= 2, `the picture is ${width}px wide for a ${shown}px cut`)
  await page.close()
}, 20_000)

test("Box and Draw never make the page scroll further than it did", async () => {
  for (const width of [1000, 390]) {
    const { page, frame } = await open()
    await page.setViewportSize({ width, height: 600 })
    const size = () =>
      frame.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight, innerWidth])
    const before = await size()
    assert.ok(before[0] <= before[2], JSON.stringify(before))
    await page.evaluate(() => window.toFrame({ type: "draft-tools", on: true, comments: true }))
    for (const tool of ["comment", "mark"]) {
      await page.evaluate((tool) => window.toFrame({ type: "tool", tool, clickComments: true }), tool)
      await page.waitForFunction((tool) => window.posts.some((m) => m.type === "tool" && m.tool === tool), tool)
      for (const [x, y] of [
        [width / 2, 60],
        [width - 2, 300],
        [width / 2, 598],
      ]) {
        await page.mouse.move(x, y)
        assert.deepEqual(await size(), before, `${tool} at ${width}px`)
      }
    }
    await page.mouse.move(40, 20)
    await page.mouse.down()
    await page.mouse.move(width + 30, 640, { steps: 4 })
    assert.deepEqual(await size(), before, `drawing past the edge at ${width}px`)
    await page.mouse.up()
    await page.close()
  }
}, 20_000)

test("Human only in the right-click menu opens a block under the paragraph at the pointer", async () => {
  const { page, frame, nextPost } = await open()
  const at = await frame.locator("p", { hasText: "Packing list" }).boundingBox()
  await page.evaluate((y) => window.toFrame({ type: "draft-at", x: 20, y }), at.y + 4)
  const opened = await nextPost("draft-open", 0)
  assert.equal(opened.write.op, "add")
  assert.equal(
    await frame.locator("[data-draft-composer]").evaluate((el) => el.previousElementSibling.textContent),
    "Packing list comes later.",
  )
  await page.close()
})

test("D in the page is Drop's Human only key, and Shift+D its Download key", async () => {
  const { page, frame } = await open()
  await frame.locator("p", { hasText: "Packing list" }).click()
  await page.keyboard.press("d")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "key" && m.key === "d"))
  await page.keyboard.press("Shift+D")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "key" && m.key === "D"))
  assert.equal((await page.evaluate(() => window.posts.filter((m) => m.type === "key" && m.key === "d"))).length, 1)
  await page.close()
})

const answered = `# Trip

Intro.

::draft{#d2 author="Fran" agent="Claude"}
Where do we park?

#reply
Ask the **host** about the second car.
::

The end.
`

test("people who can edit promote their text or discard a suggestion, and any reader copies it", async () => {
  const { page, frame, posted, nextPost } = await open(answered, "draft-answered.md")
  const draft = frame.locator("section[data-draft='d2']")
  const promote = draft.getByRole("button", { name: "Promote" })
  const discard = draft.getByRole("button", { name: "Discard Claude’s text" })
  const copy = draft.getByRole("button", { name: "Copy Claude’s text" })
  const opacity = (button) => button.evaluate((el) => Number(getComputedStyle(el).opacity))
  assert.equal(await promote.isVisible(), false, "readers can't promote")
  assert.equal(await discard.isVisible(), false)
  await copy.click()
  assert.equal((await nextPost("copy", 0)).text, "Ask the **host** about the second car.")
  await draft.getByRole("button", { name: "Copied" }).waitFor()
  await copy.waitFor()

  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(() => window.toFrame({ type: "draft-tools", on: true }))
  await promote.waitFor()
  await page.mouse.move(0, 0)
  await frame.evaluate(() => document.activeElement.blur())
  assert.equal(await opacity(discard), 0, "hidden until hover or focus")
  await draft.locator(".drop-draft-notes").hover()
  assert.equal(await opacity(discard), 0)
  await draft.locator(".drop-draft-reply-text").hover()
  assert.equal(await opacity(discard), 1)
  await page.mouse.move(0, 0)
  await promote.focus()
  await page.keyboard.press("Enter")
  assert.deepEqual(await nextPost("draft-act", 0), { __drop: true, type: "draft-act", act: "promote", id: "d2" })
  await page.keyboard.press("Tab")
  assert.equal(await opacity(discard), 1)
  await page.keyboard.press("Enter")
  assert.equal((await nextPost("draft-act", 1)).act, "discard")
  if (process.env.DRAFT_SHOT) {
    for (const [name, width, dark] of [
      ["light", 1000],
      ["dark", 1000, true],
      ["phone", 390],
    ]) {
      await page.setViewportSize({ width, height: 520 })
      await frame.evaluate((on) => document.documentElement.classList.toggle("dark", Boolean(on)), dark)
      await draft.locator(".drop-draft-reply-text").hover()
      await page.screenshot({ path: `${process.env.DRAFT_SHOT}-${name}.png` })
    }
  }

  await page.evaluate(() => window.toFrame({ type: "draft-tools", on: false }))
  await frame.waitForFunction(() => !("dropDraftTools" in document.documentElement.dataset))
  assert.equal(await promote.isVisible(), false)
  assert.equal((await posted("draft-open")).length, 0)
  await page.close()
})

test("on a touch screen Promote and Discard always show, with 44px to touch", async () => {
  const { page, frame } = await open(answered, "draft-answered.md", { hasTouch: true, isMobile: true })
  await page.evaluate(() => window.toFrame({ type: "draft-tools", on: true }))
  const draft = frame.locator("section[data-draft='d2']")
  for (const name of ["Promote", "Discard Claude’s text", "Copy Claude’s text"]) {
    const button = draft.getByRole("button", { name })
    await button.waitFor()
    assert.equal(await button.evaluate((el) => Number(getComputedStyle(el).opacity)), 1)
    const [width, height] = await button.evaluate((el) => {
      const area = getComputedStyle(el, "::before")
      const box = el.getBoundingClientRect()
      return [box.width, Math.max(box.height, parseFloat(area.height) || 0)]
    })
    assert.ok(width >= 44 && height >= 44, `${name}: ${width}x${height}`)
  }
  await page.close()
})

test("a click on a block's text edits it outside draft mode, and Promote still acts while it's open", async () => {
  const { page, frame, posted, nextPost } = await open()
  const notes = frame.locator("section[data-draft='d1'] .drop-draft-notes")
  await notes.click({ position: { x: 5, y: 8 } })
  await page.waitForTimeout(100)
  assert.equal((await posted("draft-open")).length, 0, "readers can't edit it")

  await page.evaluate(() => {
    window.toFrame({ type: "editable", on: true })
    window.toFrame({ type: "draft-tools", on: true })
  })
  await frame.waitForFunction(() => document.documentElement.hasAttribute("data-drop-editable"))
  await notes.click({ position: { x: 5, y: 8 } })
  assert.deepEqual((await nextPost("draft-open", 0)).write, { op: "edit", id: "d1" })
  await frame.getByText("Packing list comes later.").click()
  assert.equal((await posted("edit-at")).length, 0, "a click away only leaves the text")
  await frame.locator("section[data-draft='d1']").getByRole("button", { name: "Promote" }).click()
  assert.equal((await nextPost("draft-act", 0)).act, "promote")
  await page.close()
})

test("only an editable document sends a caret, leaving links, drafts and word selections alone", async () => {
  const { page, frame, posted, readPoint } = await open()
  try {
    const paragraph = frame.getByText("Packing list comes later.")
    await paragraph.click()
    await page.waitForTimeout(300)
    assert.deepEqual(await posted("edit-at"), [])
    await page.evaluate(() => {
      window.toFrame({ type: "active", id: "in-chat", floating: false })
      window.toFrame({ type: "editable", on: true })
    })
    await frame.waitForFunction(() => document.documentElement.hasAttribute("data-drop-editable"))
    // Let the first click's edit-at message focus the editor before the second press selects the word.
    const position = await paragraph.evaluate((el) => {
      const range = document.createRange()
      range.setStart(el.firstChild, 2)
      range.setEnd(el.firstChild, 3)
      const letter = range.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return { x: letter.left - box.left + letter.width / 2, y: letter.top - box.top + letter.height / 2 }
    })
    await paragraph.click({ position })
    await page.waitForFunction(() => document.activeElement.tagName === "TEXTAREA")
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.up({ clickCount: 2 })
    await page.waitForFunction(() => window.posts.some((m) => m.type === "selection" && m.quote === "Packing"))
    assert.equal(await frame.evaluate(() => getSelection().toString().trim()), "Packing")
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "IFRAME")
    const clicks = (await posted("edit-at")).length
    await frame.locator(".drop-draft-notes").click({ position: { x: 5, y: 8 } })
    await page.waitForFunction(() => window.posts.some((m) => m.type === "draft-open"))
    await page.evaluate(() => window.toFrame({ type: "draft-close" }))
    await frame.waitForFunction(() => !document.querySelector("[data-draft-editing]"))
    await frame.locator("a[href='https://example.com/map']").first().click()
    await page.waitForTimeout(300)
    assert.equal((await posted("edit-at")).length, clicks)
    await paragraph.click({ position })
    const point = await readPoint(clicks)
    await page.keyboard.type("d")
    assert.equal(await page.locator("textarea").inputValue(), "d")
    assert.deepEqual(point.blocks[point.index], ["p", "Packing list comes later."])
    assert.ok(point.offset > 0 && point.offset < 6)
  } finally {
    await page.close()
  }
})

test("typing in an empty document replaces the hint at the start of the first paragraph", async () => {
  const { page, frame, readPoint } = await open("", "empty.md")
  try {
    await page.evaluate(() => window.toFrame({ type: "editable", on: true }))
    await frame.locator("html[data-drop-editable]").waitFor({ state: "attached" })
    const hint = frame.locator(".empty-document")
    await hint.click()
    assert.deepEqual(await readPoint(0), { blocks: [["p", ""]], index: 0, offset: 0 })
    assert.equal(await hint.textContent(), "Hello ")
    await page.evaluate(() => window.toFrame({ type: "edit-preview", id: 1 }))
    await frame.getByText("This document is empty.").waitFor()
  } finally {
    await page.close()
  }
})

test("a reader click after an image inserts in the synced paragraph", async () => {
  const { getSchema } = await import("@tiptap/core")
  const { EditorState } = await import("@tiptap/pm/state")
  const { liveEditor } = await import("../../server/utils/live-editor.ts")
  const { editorPosition } = await import("../../app/utils/editor-position.ts")
  const markdown = "![Map](map.png)\n\nSecond stop."
  const { page, frame, readPoint } = await open(markdown, "trip-map.md")
  try {
    await page.evaluate(() => window.toFrame({ type: "editable", on: true }))
    await frame.waitForFunction(() => document.documentElement.hasAttribute("data-drop-editable"))
    await frame.getByText("Second stop.", { exact: true }).click({ position: { x: 1, y: 8 } })
    const point = await readPoint(0)
    const schema = getSchema(liveEditor.extensions())
    const doc = schema.nodeFromJSON(await liveEditor.fromMarkdown(markdown))
    const pos = editorPosition(doc, point, schema.nodeFromJSON(await liveEditor.fromMarkdown(markdown)))
    assert.equal(typeof pos, "number")
    assert.equal(EditorState.create({ doc }).tr.insertText("Our ", pos).doc.lastChild.textContent, "Our Second stop.")
  } finally {
    await page.close()
  }
})

test("reader counts bare cells and the newline before a second line", async () => {
  const { page, frame, readPoint } = await open(
    "| Status |\n| --- |\n| Pending |\n\nPending\n\nHere  \nNow\n",
    "hard-break.md",
  )
  try {
    await page.evaluate(() => window.toFrame({ type: "editable", on: true }))
    await frame.waitForFunction(() => document.documentElement.hasAttribute("data-drop-editable"))
    await frame
      .locator("article > p")
      .first()
      .click({ position: { x: 1, y: 8 } })
    const blocks = [
      ["th/p", "Status"],
      ["td/p", "Pending"],
      ["p", "Pending"],
      ["p", "Here\nNow"],
    ]
    assert.deepEqual(await readPoint(0), { blocks, index: 2, offset: 0 })
    const last = frame.locator("article > p").last()
    const box = await last.boundingBox()
    await last.click({ position: { x: 1, y: box.height - 8 } })
    assert.deepEqual(await readPoint(1), { blocks, index: 3, offset: 5 })
  } finally {
    await page.close()
  }
})

test("only a distinct paragraph opening identifies an older local note", async () => {
  const prefix = "station".repeat(20)
  const { page, frame, nextPost } = await open(
    `${prefix} Madrid\n\n${prefix} Valencia\n\n${"beach".repeat(30)} Bilbao`,
    "notes.md",
  )
  await page.evaluate(() => window.toFrame({ type: "draft-mode", on: true }))
  await frame.waitForFunction(() => "dropDraftMode" in document.documentElement.dataset)
  for (const [index, city] of ["Madrid", "Valencia", "Bilbao"].entries()) {
    await frame.locator("p", { hasText: city }).click()
    const { write } = await nextPost("draft-open", index)
    assert.equal(write.uniquePrefix, city === "Bilbao")
    await page.evaluate(() => window.toFrame({ type: "draft-close" }))
    await frame.waitForFunction(() => !document.querySelector("[data-draft-composer]"))
  }
  await page.close()
})
