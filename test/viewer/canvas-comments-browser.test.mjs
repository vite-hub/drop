import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { injectRuntime, loadPicker, withVariantBar } from "../../shared/plan-runtime.ts"

const SCREENSHOT_MODULE = readFileSync(new URL(import.meta.resolve("modern-screenshot")), "utf8")

await loadPicker()

// A prototype on Drop's canvas: three items side by side, which the picker moves with transforms as the reader pans.
const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<section id="v-one" data-variant="One" data-width="320" data-height="240"><p style="margin:0;height:240px">one</p></section>
<section id="v-two" data-variant="Two" data-width="320" data-height="240"><p style="margin:0;height:240px">two</p></section>
<section id="v-three" data-variant="Three" data-width="320" data-height="240"><p style="margin:0;height:240px">three</p></section>
</body></html>`

const marker = {
  id: "c1",
  n: 1,
  kind: "area",
  selector: "#v-two",
  ox: 100,
  oy: 100,
  ow: 500,
  oh: 500,
  quote: null,
  label: "section",
  resolved: false,
  earlier: false,
  author: "Max",
  image: null,
  body: "About this.",
  replies: 0,
}

// In Drop's viewer (bar), the picker takes the bar's commands, such as Space held in Drop's window.
async function open(browser, { bar = false } = {}) {
  const runtime = injectRuntime(html, false, 0, true)
  const escaped = (bar ? withVariantBar(runtime) : runtime).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const context = await browser.newContext({ viewport: { width: 1200, height: 700 } })
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).hostname !== "drop.test") return route.abort()
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:600px;display:block}</style>
        <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
        <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
        window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
  const frame = page.frames()[1]
  await frame.waitForFunction(() => document.documentElement.dataset.prototypeLayout === "canvas", null, {
    timeout: 5000,
  })
  // The first visit fits every item once fonts are in and two frames have passed: the pans start after that.
  await frame.evaluate(async () => {
    await document.fonts.ready
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
  })
  return { page, frame }
}

// Pans the canvas by a wheel and reports, two frames later and long before the gesture settles (160 ms), where the
// item and what Drop drew on it are. So nothing waits for a resize to catch up.
const panAndMeasure = (frame, dx) =>
  frame.evaluate(async (dx) => {
    const shadow = document.querySelector("drop-comments").shadowRoot
    const before = document.querySelector("#v-two").getBoundingClientRect().left
    document.body.dispatchEvent(
      new WheelEvent("wheel", { deltaX: dx, deltaY: 0, clientX: 600, clientY: 40, bubbles: true, cancelable: true }),
    )
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const item = document.querySelector("#v-two").getBoundingClientRect()
    const box = (el) => el && { left: el.getBoundingClientRect().left, top: el.getBoundingClientRect().top }
    return {
      moved: item.left - before,
      item: { left: item.left, top: item.top, width: item.width, height: item.height },
      area: box(shadow.querySelector('.marks [data-slot="comment-mark-area"]')),
      pin: box(shadow.querySelector('.marks [data-slot="comment-mark-pin"]')),
      draft: box(shadow.querySelector('.draft [data-slot="comment-mark-area"]')),
    }
  }, dx)

test("pins and areas on a canvas item move with it in the same frame as the pan", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await page.evaluate((marker) => send({ type: "markers", markers: [marker] }), marker)
  await frame.waitForFunction(() =>
    document.querySelector("drop-comments").shadowRoot.querySelector('.marks [data-slot="comment-mark-area"]'),
  )
  for (const dx of [120, -260]) {
    const at = await panAndMeasure(frame, dx)
    assert.ok(Math.abs(at.moved + dx) < 1, "the canvas panned")
    assert.ok(Math.abs(at.area.left - (at.item.left + 0.1 * at.item.width)) < 1.5, "the area stays on its item")
    assert.ok(Math.abs(at.area.top - (at.item.top + 0.1 * at.item.height)) < 1.5, "the area stays on its item")
  }
}, 30_000)

test("with Space down in the page, letting go of ⌘ puts the Hand down, so a click comments again", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, { bar: true })
  await page.evaluate(() => send({ type: "tool", tool: "comment", clickComments: true }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  await frame.evaluate(() => {
    document.activeElement?.blur()
    window.focus()
  })
  // On a Mac, Space let go while ⌘ is down sends no keyup: only ⌘'s keyup reaches the page.
  await page.keyboard.down(" ")
  await frame.waitForFunction(() => document.documentElement.dataset.prototypeHand === "")
  await page.keyboard.down("Meta")
  await page.keyboard.up("Meta")
  await frame.waitForFunction(() => !("prototypeHand" in document.documentElement.dataset))
  const two = await frame.locator("#v-two").boundingBox()
  await page.mouse.click(two.x + 100, two.y + 100)
  await page.waitForFunction(() => posts.some((m) => m.type === "area"))
  await page.keyboard.up(" ")
}, 30_000)

test("an area drawn across two canvas items goes on the one it covers most, and stays on it while it's written", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await page.evaluate(() => send({ type: "tool", tool: "comment" }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  const one = await frame.locator("#v-one").boundingBox()
  const two = await frame.locator("#v-two").boundingBox()
  // From the right edge of the first item to well inside the second: most of it is on the second.
  await page.mouse.move(one.x + one.width - 30, two.y + 40)
  await page.mouse.down()
  await page.mouse.move(two.x + 200, two.y + 160, { steps: 6 })
  await page.mouse.up()
  const area = await page.waitForFunction(() => posts.find((m) => m.type === "area")).then((h) => h.jsonValue())
  assert.equal(area.selector, "#v-two")
  assert.equal(area.ox, 0, "cut to the item's left edge")
  assert.ok(area.ow > 500 && area.ox + area.ow <= 1000)
  // Drop floats the composer under the area, from where the frame says it is now.
  await page.waitForFunction(() => posts.some((m) => m.type === "draft-place" && !m.id))

  const at = await panAndMeasure(frame, 150)
  assert.ok(Math.abs(at.moved + 150) < 1, "the canvas panned")
  assert.ok(Math.abs(at.draft.left - at.item.left) < 1.5, "the drawn area stays on its item")
  assert.ok(Math.abs(at.draft.top - (at.item.top + (area.oy / 1000) * at.item.height)) < 1.5)
  const place = await page.evaluate(() => posts.findLast((m) => m.type === "draft-place" && !m.id).rect)
  assert.ok(Math.abs(place.left - at.item.left) < 1.5, "the composer's place moved with it")

  // Sent or dropped: Drop clears the area, and the canvas moves alone again.
  await page.evaluate(() => send({ type: "clear-area" }))
  const count = await page.evaluate(() => posts.filter((m) => m.type === "draft-place").length)
  const after = await panAndMeasure(frame, 80)
  assert.ok(Math.abs(after.moved + 80) < 1, "the canvas panned")
  assert.equal(after.draft, null)
  assert.equal(await page.evaluate(() => posts.filter((m) => m.type === "draft-place").length), count)
}, 30_000)

test("Space held under the comment tool pans the canvas instead of drawing an area, until the drag ends", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, { bar: true })
  await page.evaluate(() => send({ type: "tool", tool: "comment" }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  const left = () => frame.evaluate(() => document.querySelector("#v-two").getBoundingClientRect().left)
  const two = await frame.locator("#v-two").boundingBox()
  const start = { x: two.x + 100, y: two.y + 100 }
  const cursor = () =>
    frame.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x, y)
        return getComputedStyle(el.shadowRoot?.elementFromPoint(x, y) ?? el).cursor
      },
      [start.x, start.y],
    )
  assert.equal(await cursor(), "crosshair")

  // Space from Drop's window, as the bar sends it, then a drag over an item: the canvas follows it.
  await page.evaluate(() => send({ type: "picker", do: "hold" }))
  await frame.waitForFunction(() => document.documentElement.dataset.prototypeHand === "")
  assert.equal(await cursor(), "grab")
  let before = await left()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 40, start.y, { steps: 4 })
  // Letting go of Space mid-drag finishes the pan.
  await page.evaluate(() => send({ type: "picker", do: "release" }))
  await page.mouse.move(start.x + 90, start.y, { steps: 4 })
  await page.mouse.up()
  assert.equal(Math.round((await left()) - before), 90)
  await frame.waitForFunction(() => !("prototypeHand" in document.documentElement.dataset))
  assert.equal(await page.evaluate(() => posts.some((m) => m.type === "area")), false, "the pan drew no area")

  // Space pressed in the page does the same.
  await frame.evaluate(() => {
    document.activeElement?.blur()
    window.focus()
  })
  await page.keyboard.down(" ")
  before = await left()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x - 60, start.y, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up(" ")
  assert.equal(Math.round((await left()) - before), -60)
  assert.equal(await page.evaluate(() => posts.some((m) => m.type === "area")), false)

  // Space let go: the comment tool takes the pointer again.
  assert.equal(await cursor(), "crosshair")
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 80, start.y + 60, { steps: 4 })
  await page.mouse.up()
  await page.waitForFunction(() => posts.some((m) => m.type === "area"))
}, 30_000)

test("a pan with areas on the canvas measures their items once a frame, not once per area", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  const markers = Array.from({ length: 8 }, (_, n) => ({
    ...marker,
    id: `c${n}`,
    n: n + 1,
    selector: ["#v-one", "#v-two", "#v-three"][n % 3],
    ox: 100 * n,
    oy: 50 * n,
    ow: 200,
    oh: 200,
  }))
  await page.evaluate((markers) => send({ type: "markers", markers }), markers)
  await frame.waitForFunction(
    () =>
      document.querySelector("drop-comments").shadowRoot.querySelectorAll('[data-slot="comment-mark-area"]').length ===
      8,
  )
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const metrics = async () =>
    Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]))
  const before = await metrics()
  await frame.evaluate(async () => {
    for (let n = 0; n < 30; n++) {
      document.body.dispatchEvent(
        new WheelEvent("wheel", { deltaX: 4, deltaY: 0, clientX: 600, clientY: 40, bubbles: true, cancelable: true }),
      )
      await new Promise(requestAnimationFrame)
    }
    await new Promise(requestAnimationFrame)
  })
  const after = await metrics()
  const layouts = after.LayoutCount - before.LayoutCount,
    recalcs = after.RecalcStyleCount - before.RecalcStyleCount
  assert.ok(layouts <= 60, `30 pans laid out the page ${layouts} times`)
  assert.ok(recalcs <= 90, `30 pans recalculated styles ${recalcs} times`)
}, 30_000)

test("canvas zoom keeps pen paths and scales their tips with the transformed target", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const { page, frame } = await open(browser)
  await frame.evaluate(() => {
    document.querySelector("#v-two p").style.transform = "scale(.75, .5)"
  })
  const ink = {
    w: 120,
    h: 60,
    strokes: [
      {
        tool: "pen",
        width: 4,
        color: "#123456",
        points: [
          [0, 0],
          [120, 60],
        ],
      },
    ],
  }
  await page.evaluate((m) => send({ type: "markers", markers: [m] }), { ...marker, selector: "#v-two p", ink })
  const path = frame.locator("drop-comments .marks .inkp path")
  await path.waitFor()
  await frame.waitForTimeout(250)
  const result = await path.evaluate(async (line) => {
    const target = document.querySelector("#v-two p")
    const before = target.getBoundingClientRect().width
    document.body.dispatchEvent(
      new WheelEvent("wheel", {
        ctrlKey: true,
        deltaY: -24,
        clientX: 600,
        clientY: 40,
        bubbles: true,
        cancelable: true,
      }),
    )
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const item = target.getBoundingClientRect()
    const root = document.querySelector("drop-comments").shadowRoot
    const current = root.querySelector(".marks .inkp path")
    const bounds = current.getBoundingClientRect()
    const pin = root.querySelector('.marks [data-slot="comment-mark-pin"]').getBoundingClientRect()
    const tip = Number(current.getAttribute("stroke-width")) * current.getScreenCTM().a
    const variant = document.querySelector("#v-two")
    variant.style.setProperty("transform", variant.style.transform + " scaleY(.5)", "important")
    document.dispatchEvent(new Event("canvasmove"))
    const stretched = root.querySelector(".marks .inkp path")
    const narrowTip = Number(stretched.getAttribute("stroke-width")) * stretched.getScreenCTM().a
    return {
      same: current === line,
      zoom: item.width / before,
      left: bounds.left - (item.left + item.width * 0.1),
      top: bounds.top - (item.top + item.height * 0.1),
      pin: pin.left + pin.width / 2 - bounds.left,
      width: bounds.width - item.width / 2,
      tip: tip - (4 * item.width) / 240,
      narrowTip: narrowTip - tip / 2,
    }
  })
  assert.ok(result.zoom > 1.2)
  for (const key of ["left", "top", "pin", "width", "tip", "narrowTip"]) assert.ok(Math.abs(result[key]) < 0.2, key)
  assert.ok(result.same, "zoom reuses the saved path")
}, 30_000)

test("canvasmove repositions existing area and pin nodes in place without reshow rebuilds, and unobserves removed targets", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await page.evaluate((marker) => send({ type: "markers", markers: [marker] }), marker)
  await frame.waitForFunction(() =>
    document.querySelector("drop-comments").shadowRoot.querySelector('.marks [data-slot="comment-mark-area"]'),
  )
  // Past the initial fit settle (160ms) and the initial ResizeObserver observation on #v-two.
  await frame.waitForTimeout(250)
  const panned = await frame.evaluate(async () => {
    const shadow = document.querySelector("drop-comments").shadowRoot
    const area = shadow.querySelector('.marks [data-slot="comment-mark-area"]')
    const pin = shadow.querySelector('.marks [data-slot="comment-mark-pin"]')
    const before = document.querySelector("#v-two").getBoundingClientRect().left
    document.body.dispatchEvent(
      new WheelEvent("wheel", { deltaX: 120, deltaY: 0, clientX: 600, clientY: 40, bubbles: true, cancelable: true }),
    )
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const item = document.querySelector("#v-two").getBoundingClientRect()
    return {
      moved: item.left - before,
      sameArea: shadow.querySelector('.marks [data-slot="comment-mark-area"]') === area,
      samePin: shadow.querySelector('.marks [data-slot="comment-mark-pin"]') === pin,
      areaLeft: area.getBoundingClientRect().left,
      expectedLeft: item.left + 0.1 * item.width,
    }
  })
  assert.ok(Math.abs(panned.moved + 120) < 1, "the canvas panned")
  assert.equal(panned.sameArea, true, "area DOM node was updated in place")
  assert.equal(panned.samePin, true, "pin DOM node was updated in place")
  assert.ok(Math.abs(panned.areaLeft - panned.expectedLeft) < 1.5, "repositioned area stays aligned with its item")

  // Wait past picker settle(), then verify transform-only style mutations on a variant do not trigger reshow() 100ms later.
  await frame.waitForTimeout(250)
  const stable = await frame.evaluate(async () => {
    const shadow = document.querySelector("drop-comments").shadowRoot
    const area = shadow.querySelector('.marks [data-slot="comment-mark-area"]')
    const pin = shadow.querySelector('.marks [data-slot="comment-mark-pin"]')
    const item = document.querySelector("#v-two")
    const next = item.style.transform.replace(/translate\(([-\d.]+)px/, (_, x) => `translate(${Number(x) - 40}px`)
    item.style.setProperty("transform", next, "important")
    document.dispatchEvent(new Event("canvasmove"))
    await new Promise((resolve) => setTimeout(resolve, 160))
    return {
      sameArea: shadow.querySelector('.marks [data-slot="comment-mark-area"]') === area,
      samePin: shadow.querySelector('.marks [data-slot="comment-mark-pin"]') === pin,
    }
  })
  assert.equal(stable.sameArea, true, "transform-only variant style mutation did not trigger reshow() rebuild")
  assert.equal(stable.samePin, true, "pin survived past reshow() window")

  // Removing markers unobserves their old elements from ResizeObserver.
  await frame.evaluate(() => {
    window.__unobserved = []
    const { value: original } = Object.getOwnPropertyDescriptor(ResizeObserver.prototype, "unobserve")
    ResizeObserver.prototype.unobserve = function (el) {
      if (el instanceof Element) window.__unobserved.push(el.id)
      return original.call(this, el)
    }
  })
  await page.evaluate(() => send({ type: "markers", markers: [] }))
  await frame.waitForFunction(() => window.__unobserved.includes("v-two"))
}, 30_000)

test("comment screenshots on a multi-page prototype skip off-screen and hidden items and share SVG icon styles", async () => {
  const tokens = Array.from({ length: 60 }, (_, i) => `--ui-token-${i}: oklch(0.${50 + (i % 40)} 0.02 250);`).join(" ")
  const section = (id, name) =>
    `<section id="${id}" data-variant="${name}" data-width="1280" data-height="900">${Array.from(
      { length: 60 },
      (_, i) =>
        `<div class="row"><svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg><span>${name} row ${i}</span></div>`,
    ).join("")}</section>`
  const multi = `<!doctype html><html><head><meta charset="utf-8"><style>:root{${tokens}}body{margin:0;font:14px/1.4 sans-serif}.row{display:flex;gap:6px;padding:6px;border-bottom:1px solid #eee}</style></head><body>${Array.from(
    { length: 6 },
    (_, i) => section(`v-page-${i}`, `Page ${i}`),
  ).join("")}</body></html>`
  const runtime = injectRuntime(multi, false, 0, true)
  const escaped = withVariantBar(runtime).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  await using browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1200, height: 700 } })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test") return route.abort()
    if (url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: SCREENSHOT_MODULE,
      })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:700px;display:block}</style>
          <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
          <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
          window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
  const frame = page.frames()[1]
  await frame.waitForFunction(() => document.documentElement.dataset.prototypeLayout === "canvas", null, {
    timeout: 5000,
  })
  await frame.evaluate(() => {
    window.svgs = []
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...src,
      set(value) {
        if (String(value).startsWith("data:image/svg")) window.svgs.push(String(value).length)
        src.set.call(this, value)
      },
    })
  })
  // Zoom onto Page 0 so Pages 1–5 are off-screen on the canvas.
  await page.evaluate(() => send({ type: "picker", do: "view", hash: "@v-page-0,640,350,100z" }))
  await page.evaluate(() => send({ type: "tool", tool: "comment", clickComments: true }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  // A cancel left over from before a reload names a shot this frame hasn't taken, and must not stop its first one.
  await frame.evaluate(() =>
    addEventListener("message", (event) => {
      if (event.data?.type === "cancel-shot") window.cancelSeen = true
    }),
  )
  await page.evaluate(() => send({ type: "cancel-shot", shot: 1 }))
  await frame.waitForFunction(() => window.cancelSeen)
  await page.mouse.click(300, 200)
  const first = await page.waitForFunction(() => posts.find((m) => m.type === "area")).then((h) => h.jsonValue())
  const taken = await page
    .waitForFunction((n) => posts.find((m) => m.type === "area-shot" && m.shot === n), first.shot, {
      timeout: 15_000,
    })
    .then((h) => h.evaluate((m) => Boolean(m.image)))
  assert.equal(first.shot, 1)
  assert.ok(taken, "the first shot is taken")
  const canvasSvg = await frame.evaluate(() => window.svgs.at(-1))
  assert.ok(canvasSvg && canvasSvg < 1_000_000, `canvas SVG stayed small, got ${(canvasSvg / 1e6).toFixed(2)} MB`)

  // Focus Page 0 so Pages 1–5 are display:none.
  await page.evaluate(() => send({ type: "picker", do: "show", index: 0 }))
  await frame.waitForFunction(() => document.getElementById("v-page-1").hidden)
  await page.mouse.click(300, 200)
  const second = await page
    .waitForFunction((prev) => posts.find((m) => m.type === "area" && m.shot !== prev), first.shot)
    .then((h) => h.jsonValue())
  await page.waitForFunction((n) => posts.some((m) => m.type === "area-shot" && m.shot === n), second.shot, {
    timeout: 15_000,
  })
  const focusSvg = await frame.evaluate(() => window.svgs.at(-1))
  assert.ok(focusSvg && focusSvg < 1_000_000, `focus SVG stayed small, got ${(focusSvg / 1e6).toFixed(2)} MB`)

  // Cancelling a draft shot as soon as it starts stops its capture without decoding another SVG.
  const beforeCancel = await frame.evaluate(() => window.svgs.length)
  await page.evaluate(() => {
    window.addEventListener("message", (event) => {
      if (event.data?.__drop && event.data.type === "area" && window.cancelNextShot) {
        window.cancelNextShot = false
        window.send({ type: "cancel-shot", shot: event.data.shot })
      }
    })
    window.cancelNextShot = true
  })
  await page.mouse.click(300, 260)
  const third = await page
    .waitForFunction((prev) => posts.find((m) => m.type === "area" && m.shot > prev), second.shot)
    .then((h) => h.jsonValue())
  const cancelled = await page
    .waitForFunction((n) => posts.find((m) => m.type === "area-shot" && m.shot === n), third.shot, {
      timeout: 10_000,
    })
    .then((h) => h.jsonValue())
  assert.equal(cancelled.image, null)
  assert.equal(await frame.evaluate(() => window.svgs.length), beforeCancel)
}, 45_000)

test("off-screen variants with SVG IDs stay pruned while preserving referenced gradients", async () => {
  const section = (id, name, i) => {
    const extra =
      i === 0
        ? `<svg id="swatch" width="120" height="120" style="display:block;margin:20px 0 20px 100px"><rect width="120" height="120" fill="url(#offscreen-gold)"/></svg>`
        : `<svg viewBox="0 0 120 40" width="120" height="40"><defs><marker id="drop-flow-head-${i}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10Z"/></marker>${
            i === 1 ? `<linearGradient id="offscreen-gold"><stop stop-color="yellow"/></linearGradient>` : ""
          }</defs><path d="M0 20L100 20" stroke="#111" marker-end="url(#drop-flow-head-${i})"/></svg>`
    const rows = Array.from(
      { length: 60 },
      (_, r) =>
        `<div class="row"><svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg><span>${name} row ${r}</span></div>`,
    ).join("")
    return `<section id="${id}" data-variant="${name}" data-width="1280" data-height="900">${extra}${rows}</section>`
  }
  const multi = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:14px/1.4 sans-serif}.row{display:flex;gap:6px;padding:6px;border-bottom:1px solid #eee}</style></head><body>${Array.from(
    { length: 6 },
    (_, i) => section(`v-page-${i}`, `Page ${i}`, i),
  ).join("")}</body></html>`
  const runtime = injectRuntime(multi, false, 0, true)
  const escaped = withVariantBar(runtime).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  await using browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1200, height: 700 } })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test") return route.abort()
    if (url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: SCREENSHOT_MODULE,
      })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:700px;display:block}</style>
          <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
          <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
          window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
  const frame = page.frames()[1]
  await frame.waitForFunction(() => document.documentElement.dataset.prototypeLayout === "canvas", null, {
    timeout: 5000,
  })
  await frame.evaluate(() => {
    window.svgs = []
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...src,
      set(value) {
        if (String(value).startsWith("data:image/svg")) window.svgs.push(decodeURIComponent(String(value)))
        src.set.call(this, value)
      },
    })
  })
  // Zoom onto Page 0 so Pages 1–5 (each with SVG marker/gradient IDs) are off-screen.
  await page.evaluate(() => send({ type: "picker", do: "view", hash: "@v-page-0,640,350,100z" }))
  await frame.waitForFunction(
    () => document.getElementById("v-page-1").getBoundingClientRect().left >= innerWidth + 64,
    null,
    { timeout: 5000 },
  )
  await page.evaluate(() => send({ type: "tool", tool: "comment" }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  const swatch = await frame.locator("#swatch").boundingBox()
  await page.mouse.move(swatch.x - 4, swatch.y - 4)
  await page.mouse.down()
  await page.mouse.move(swatch.x + swatch.width + 4, swatch.y + swatch.height + 4, { steps: 6 })
  await page.mouse.up()
  const area = await page.waitForFunction(() => posts.find((m) => m.type === "area")).then((h) => h.jsonValue())
  const pixel = await page
    .waitForFunction((n) => posts.find((m) => m.type === "area-shot" && m.shot === n), area.shot, {
      timeout: 15_000,
    })
    .then((h) =>
      h.evaluate(async (m) => {
        const bitmap = await createImageBitmap(m.image)
        const canvas = document.createElement("canvas")
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const g = canvas.getContext("2d")
        g.drawImage(bitmap, 0, 0)
        bitmap.close()
        return Array.from(g.getImageData(Math.round(canvas.width / 2), Math.round(canvas.height / 2), 1, 1).data)
      }),
    )
  const svg = await frame.evaluate(() => window.svgs.at(-1))
  assert.ok(svg && svg.length < 1_000_000, `SVG stayed small, got ${(svg.length / 1e6).toFixed(2)} MB`)
  assert.ok(svg.includes("Page 0 row 0"), "visible Page 0 content is captured")
  for (let i = 1; i < 6; i++)
    assert.equal(svg.includes(`Page ${i} row 0`), false, `off-screen Page ${i} rows stayed pruned despite SVG IDs`)
  assert.ok(pixel[0] > 240 && pixel[1] > 240 && pixel[2] < 20, `off-screen gradient still paints yellow, got ${pixel}`)
}, 45_000)

test("a Fit All canvas comment skips pages outside its crop box and encodes WebP once without createImageBitmap", async () => {
  const section = (id, name) =>
    `<section id="${id}" data-variant="${name}" data-width="1280" data-height="900">${Array.from(
      { length: 60 },
      (_, r) =>
        `<div class="row"><svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg><span>${name} row ${r}</span></div>`,
    ).join("")}</section>`
  const multi = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:14px/1.4 sans-serif}.row{display:flex;gap:6px;padding:6px;border-bottom:1px solid #eee}</style></head><body>${Array.from(
    { length: 6 },
    (_, i) => section(`v-page-${i}`, `Page ${i}`),
  ).join("")}</body></html>`
  const runtime = injectRuntime(multi, false, 0, true)
  const escaped = withVariantBar(runtime).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  await using browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1200, height: 700 } })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test") return route.abort()
    if (url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: SCREENSHOT_MODULE,
      })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:700px;display:block}</style>
          <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
          <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
          window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
  const frame = page.frames()[1]
  await frame.waitForFunction(() => document.documentElement.dataset.prototypeLayout === "canvas", null, {
    timeout: 5000,
  })
  await frame.evaluate(async () => {
    await document.fonts.ready
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    window.svgs = []
    window.bitmapCalls = 0
    window.toBlobCalls = []
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...src,
      set(value) {
        if (String(value).startsWith("data:image/svg")) window.svgs.push(decodeURIComponent(String(value)))
        src.set.call(this, value)
      },
    })
    const createBitmap = window.createImageBitmap
    window.createImageBitmap = (...args) => {
      window.bitmapCalls++
      return createBitmap.apply(window, args)
    }
    const { value: toBlob } = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "toBlob")
    HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) {
      window.toBlobCalls.push(type)
      return Reflect.apply(toBlob, this, [cb, type, quality])
    }
  })
  // In Fit All, Page 5 is still inside the viewport, yet outside a small crop box drawn on Page 0.
  const fitAllVisible = await frame.evaluate(() => {
    const r = document.getElementById("v-page-5").getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
  })
  assert.equal(fitAllVisible, true, "Page 5 is visible inside the Fit All viewport")
  await page.evaluate(() => send({ type: "tool", tool: "comment" }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  const page0 = await frame.locator("#v-page-0").boundingBox()
  await page.mouse.move(page0.x + 10, page0.y + 10)
  await page.mouse.down()
  await page.mouse.move(page0.x + 50, page0.y + 50, { steps: 6 })
  await page.mouse.up()
  const area = await page.waitForFunction(() => posts.find((m) => m.type === "area")).then((h) => h.jsonValue())
  const shot = await page
    .waitForFunction((n) => posts.find((m) => m.type === "area-shot" && m.shot === n), area.shot, {
      timeout: 15_000,
    })
    .then((h) =>
      h.evaluate(async (m) => {
        const bitmap = await createImageBitmap(m.image)
        const dims = { width: bitmap.width, height: bitmap.height }
        bitmap.close()
        return { type: m.image.type, size: m.image.size, ...dims }
      }),
    )
  assert.equal(shot.type, "image/webp")
  assert.ok(shot.size > 0 && shot.width > 0 && shot.height > 0, `valid WebP shot, got ${JSON.stringify(shot)}`)
  const stats = await frame.evaluate(() => ({
    svg: window.svgs.at(-1),
    bitmapCalls: window.bitmapCalls,
    toBlobCalls: window.toBlobCalls,
  }))
  assert.equal(stats.bitmapCalls, 0, "shoot() crops directly from the captured canvas without createImageBitmap")
  assert.deepEqual(stats.toBlobCalls, ["image/webp"], "shoot() encodes WebP in a single pass")
  assert.ok(stats.svg && stats.svg.includes("Page 0 row 0"), "Page 0 inside cut is captured")
  assert.equal(stats.svg.includes("Page 4 row 0"), false, "Page 4 outside cut is skipped in Fit All")
  assert.equal(stats.svg.includes("Page 5 row 0"), false, "Page 5 outside cut is skipped in Fit All")
}, 45_000)
