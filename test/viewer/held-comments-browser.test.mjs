import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { injectRuntime, loadPicker } from "../../shared/plan-runtime.ts"

await loadPicker()

// A tooltip like the demand-outlier prototype's (drop z1ddehrxxznb): hover opens it, a click keeps it open, and it
// closes when the pointer leaves, when its button loses focus, and on any click outside it. It opens over a row smaller
// than itself, as the prototype's opens over the next alert. One variant at a time (`data-layout="single"`), so the
// second one is off, as Drop's picker leaves it.
const html = `<!doctype html><html><head><style>
  body { margin: 40px; font: 16px/1.5 sans-serif; }
  .tip { position: relative; display: inline-block; }
  .tip-content { display: none; position: absolute; left: 0; top: 32px; width: 260px; padding: 12px; background: #222; color: #fff; }
  .tip.is-open .tip-content { display: block; }
  /* The prototype's own: hidden but keeping its box. */
  .fade .fade-content { position: absolute; left: 0; top: 32px; width: 200px; padding: 8px; background: #222; color: #fff; visibility: hidden; opacity: 0; }
  .fade.is-open .fade-content { visibility: visible; opacity: 1; }
  dialog p { width: 300px; height: 80px; margin: 0; }
</style></head><body data-layout="single">
<section id="v-a" data-variant="A">
  <span class="tip" data-tip><button id="v-a-trigger" type="button" aria-describedby="v-a-tip">25.8× average demand line</button>
  <span class="tip-content" role="tooltip" id="v-a-tip"><b>Compared with</b> the average line for this product.</span></span>
  <p id="v-a-row" style="margin: 0; width: 220px; height: 40px">Example product B</p>
  <span class="fade" data-fade style="position: relative; display: inline-block; margin-top: 120px"><button id="v-a-fade-trigger" type="button" aria-describedby="v-a-fade">8.4× average demand line</button>
  <span class="fade-content" role="tooltip" id="v-a-fade"><b>Compared with</b> the average line.</span></span>
  <dialog id="v-a-dialog"><p>Resolve this alert for every planner?</p></dialog>
  <p id="v-a-text">Below the tooltip.</p>
</section>
<section id="v-b" data-variant="B" hidden><p id="v-b-text">The second variant.</p></section>
<script>
  window.pageClicks = 0;
  const tip = document.querySelector("[data-tip]"), trigger = tip.querySelector("button");
  const set = (open) => tip.classList.toggle("is-open", open);
  tip.addEventListener("pointerenter", () => set(true));
  tip.addEventListener("pointerleave", () => { if (!tip.classList.contains("is-pinned")) set(false); });
  trigger.addEventListener("blur", () => { tip.classList.remove("is-pinned"); set(false); });
  trigger.addEventListener("click", (e) => { e.stopPropagation(); tip.classList.add("is-pinned"); set(true); });
  document.addEventListener("click", (e) => { pageClicks++; if (!e.target.closest("[data-tip]")) { tip.classList.remove("is-pinned"); set(false); } });
  const fade = document.querySelector("[data-fade]");
  fade.addEventListener("pointerenter", () => fade.classList.add("is-open"));
  fade.addEventListener("pointerleave", () => fade.classList.remove("is-open"));
</script></body></html>`

// modern-screenshot, as the frame loads it from Drop's vendor assets: a plain grey viewport, so the test needs no network.
const SCREENSHOT_STUB = `export async function createContext(node, options) { return { ...options, drawImageCount: 0 } }
export async function domToCanvas(context) {
  window.__keptOut = ["drop-comments", "drop-bubble", "drop-ins", "p"].filter((name) => !context.filter(document.createElement(name)));
  const canvas = document.createElement("canvas");
  canvas.width = context.width; canvas.height = context.height;
  const g = canvas.getContext("2d"); g.fillStyle = "#888"; g.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}`

const marker = (id, selector, extra = {}) => ({
  id,
  n: Number(id.slice(1)),
  kind: "area",
  selector,
  ox: 0,
  oy: 0,
  ow: 1000,
  oh: 1000,
  quote: null,
  label: "span",
  resolved: false,
  earlier: false,
  author: "Max",
  image: null,
  body: "About this.",
  replies: 0,
  ...extra,
})

async function open(browser, { page: source = html, ...options } = {}) {
  const escaped = injectRuntime(source, false, 0, true).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, ...options })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== "drop.test") return route.abort()
    if (url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: SCREENSHOT_STUB,
      })
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:600px;display:block}</style>
        <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe><textarea id="composer"></textarea>
        <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data); });
        window.send = (message) => document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...message }, "*");</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  page.on("console", (m) => process.env.DEBUG && console.log("frame:", m.text()))
  page.on("pageerror", (e) => process.env.DEBUG && console.log("error:", e.message))
  await page.waitForFunction(() => posts.some((m) => m.type === "ready"), null, { timeout: 5000 })
  return { context, page, frame: page.frames()[1] }
}

const isOpen = (frame, selector = "[data-tip]") =>
  frame.evaluate((selector) => document.querySelector(selector).classList.contains("is-open"), selector)
async function drag(page, box, dx = 110, dy = 10) {
  await page.mouse.move(box.left + 10, box.top + 6)
  await page.mouse.down()
  await page.mouse.move(box.left + 10 + dx, box.top + 6 + dy, { steps: 5 })
  await page.mouse.up()
}
const pins = (frame) =>
  frame.evaluate(() =>
    [...document.querySelector("drop-comments").shadowRoot.querySelectorAll('[data-slot="comment-mark-pin"]')].map(
      (pin) => ({
        id: pin.dataset.id,
        away: pin.classList.contains("away"),
        // The spot: a round pin's middle, a point pin's bottom-left corner.
        left: parseFloat(pin.style.left) + (pin.dataset.shape === "round" ? pin.offsetWidth / 2 : 0),
        top: parseFloat(pin.style.top) + (pin.dataset.shape === "round" ? pin.offsetHeight / 2 : pin.offsetHeight),
      }),
    ),
  )
async function setTool(page, tool) {
  await page.evaluate((tool) => send({ type: "tool", tool }), tool)
  await page.waitForFunction((tool) => posts.some((m) => m.type === "tool" && m.tool === tool), tool, { timeout: 5000 })
}

for (const touch of [false, true]) {
  test(`click comments select the current element without a prior pointer move (${touch ? "touch" : "mouse"})`, async () => {
    await using browser = await chromium.launch()
    const { page, frame } = await open(browser, { hasTouch: touch })
    const box = await frame.locator("#v-a-row").boundingBox()
    const x = box.x + 20,
      y = box.y + 20
    if (!touch) await page.mouse.move(x, y)
    await page.evaluate(() => send({ type: "tool", tool: "comment", clickComments: true }))
    await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
    if (touch) await page.touchscreen.tap(x, y)
    else {
      await page.mouse.down()
      await page.mouse.up()
    }
    const area = await page
      .waitForFunction(() => posts.find((m) => m.type === "area"), null, { timeout: 5000 })
      .then((h) => h.jsonValue())
    assert.match(area.selector, /#v-a-row/)
    assert.equal(area.ow, 1000)
    assert.equal(area.oh, 1000)
  })
}

test("a click comment keeps a picture of its box, with room around it and none of Drop's comment layer", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  const box = await frame.locator("#v-a-row").boundingBox()
  await page.evaluate(() => send({ type: "tool", tool: "comment", clickComments: true }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  await page.mouse.click(box.x + 20, box.y + 20)
  const area = await page
    .waitForFunction(() => posts.find((m) => m.type === "area"), null, { timeout: 5000 })
    .then((h) => h.jsonValue())
  assert.equal(typeof area.shot, "number")
  await page.waitForFunction((n) => posts.some((m) => m.type === "area-shot" && m.shot === n), area.shot, {
    timeout: 5000,
  })
  const shot = await page.evaluate(async (n) => {
    const { image } = posts.find((m) => m.type === "area-shot" && m.shot === n)
    const bitmap = await createImageBitmap(image)
    return { width: bitmap.width, height: bitmap.height }
  }, area.shot)
  // The row with 24px around it, not the whole viewport.
  assert.deepEqual(shot, { width: Math.round(box.width + 48), height: Math.round(box.height + 48) })
  assert.deepEqual(await frame.evaluate(() => window.__keptOut), ["drop-comments", "drop-bubble", "drop-ins"])
})

test("Escape the page used itself stays in the page; any other Escape goes to Drop", async () => {
  await using browser = await chromium.launch()
  // No items, so no picker, which takes Escape itself to go back to the canvas.
  const { page, frame } = await open(browser, { page: '<!doctype html><body><p id="text">A plain page.</p></body>' })
  await frame.evaluate(() => {
    window.ownEscape = (e) => e.key === "Escape" && e.preventDefault()
    document.addEventListener("keydown", window.ownEscape)
  })
  await frame.click("#text")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => posts.some((m) => m.type === "key" && m.key === "Escape")), false)
  await frame.evaluate(() => document.removeEventListener("keydown", window.ownEscape))
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => posts.some((m) => m.type === "key" && m.key === "Escape"), null, { timeout: 5000 })
}, 20_000)

test("in Comments mode a finger's drag scrolls the page and marks no area", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, { hasTouch: true, isMobile: true })
  await frame.evaluate(() => (document.body.style.height = "3000px"))
  await page.evaluate(() => send({ type: "tool", tool: "comment", clickComments: true }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, y) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 300, y }] })
  await touch("touchStart", 450)
  for (let y = 430; y >= 150; y -= 20) await touch("touchMove", y)
  await touch("touchEnd")
  await frame.waitForFunction(() => scrollY > 100, null, { timeout: 5000 })
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => posts.some((m) => m.type === "area")), false)
})

test("click comments hit-test again when the page changes under a stationary pointer", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  const box = await frame.locator("#v-a-row").boundingBox()
  await page.evaluate(() => send({ type: "tool", tool: "comment", clickComments: true }))
  await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw"))
  await page.mouse.move(box.x + 20, box.y + 20)
  await frame.evaluate(() => {
    const before = document.getElementById("v-a-row")
    const after = before.cloneNode(true)
    after.id = "current-row"
    before.replaceWith(after)
  })
  await page.mouse.down()
  await page.mouse.up()
  const area = await page
    .waitForFunction(() => posts.find((m) => m.type === "area"), null, { timeout: 5000 })
    .then((h) => h.jsonValue())
  assert.match(area.selector, /#current-row/)
  assert.equal(area.ow, 1000)
  assert.equal(area.oh, 1000)
})

test("under the Comment tool a pinned tooltip stays open through focus leaving, the drawn box, and its click", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await frame.click("#v-a-trigger")
  assert.equal(await isOpen(frame), true)

  await setTool(page, "comment")
  // Drop's composer takes focus: the trigger's blur would close the tooltip.
  await page.focus("#composer")
  assert.equal(await isOpen(frame), true)

  const box = await frame.evaluate(() => document.getElementById("v-a-tip").getBoundingClientRect().toJSON())
  const clicksBefore = await frame.evaluate(() => pageClicks)
  await page.mouse.move(box.left + 10, box.top + 6)
  await page.mouse.down()
  await page.mouse.move(box.left + 120, box.top + 16, { steps: 5 })
  await page.mouse.up()
  const area = await page
    .waitForFunction(() => posts.find((m) => m.type === "area"), null, { timeout: 5000 })
    .then((h) => h.jsonValue())
  assert.match(area.selector, /#v-a-tip/)
  assert.equal(typeof area.shot, "number")
  // Neither the pointer leaving for the layer nor the click that ends the box reached the page.
  assert.equal(await isOpen(frame), true)
  assert.equal(await frame.evaluate(() => pageClicks), clicksBefore)

  const shot = await page
    .waitForFunction(
      (n) => {
        const m = posts.find((m) => m.type === "area-shot" && m.shot === n)
        return m && { type: m.image.type, size: m.image.size, blob: m.image instanceof Blob }
      },
      area.shot,
      { timeout: 5000 },
    )
    .then((h) => h.jsonValue())
  assert.equal(shot.blob, true)
  assert.match(shot.type, /^image\/(webp|png)$/)
  assert.ok(shot.size > 0)

  // Back under Browse the page has its events again: a click outside closes the tooltip.
  await setTool(page, "browse")
  await frame.click("#v-a-text")
  assert.equal(await isOpen(frame), false)
}, 30_000)

test("a comment on a closed tooltip pins to its trigger, and one in a variant that isn't on draws nothing", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await page.evaluate(
    (markers) => send({ type: "markers", markers }),
    [marker("c1", "#v-a-tip > b"), marker("c2", "#v-b-text"), marker("c3", "#v-a-fade > b")],
  )
  await frame.waitForFunction(
    () => document.querySelector("drop-comments").shadowRoot.querySelector('[data-slot="comment-mark-pin"]'),
    null,
    {
      polling: 100,
      timeout: 5000,
    },
  )
  const trigger = await frame.evaluate(() => document.getElementById("v-a-trigger").getBoundingClientRect().toJSON())
  const fadeTrigger = await frame.evaluate(() =>
    document.getElementById("v-a-fade-trigger").getBoundingClientRect().toJSON(),
  )
  const closed = await pins(frame)
  assert.deepEqual(
    closed.map((pin) => [pin.id, pin.away]),
    [
      ["c1", true],
      ["c3", true],
    ],
  )
  assert.ok(Math.abs(closed[0].left - trigger.right) < 1 && Math.abs(closed[0].top - trigger.top) < 1)
  // A tooltip hidden with visibility keeps its box, but its comment still waits on its trigger.
  assert.ok(Math.abs(closed[1].left - fadeTrigger.right) < 1 && Math.abs(closed[1].top - fadeTrigger.top) < 1)

  // Opened, the tooltip shows and its comment moves back onto it.
  await frame.hover("#v-a-trigger", { timeout: 5000 })
  await frame.waitForFunction(
    () =>
      [...document.querySelector("drop-comments").shadowRoot.querySelectorAll('[data-slot="comment-mark-pin"]')].some(
        (pin) => !pin.classList.contains("away"),
      ),
    null,
    { polling: 100, timeout: 5000 },
  )
  const shown = await pins(frame)
  const tip = await frame.evaluate(() => document.querySelector("#v-a-tip > b").getBoundingClientRect().toJSON())
  assert.deepEqual(
    shown.map((pin) => [pin.id, pin.away]),
    [
      ["c1", false],
      ["c3", true],
    ],
  )
  assert.ok(Math.abs(shown[0].left - tip.left) < 1 && Math.abs(shown[0].top - tip.top) < 1)

  // The fading one shows again by a class, with no change in size.
  await frame.hover("#v-a-fade-trigger")
  await frame.waitForFunction(
    () =>
      !document
        .querySelector("drop-comments")
        .shadowRoot.querySelector('[data-slot="comment-mark-pin"][data-id="c3"]')
        .classList.contains("away"),
    null,
    { polling: 100, timeout: 5000 },
  )
}, 30_000)

test("a tooltip opened by hover alone closes once the tool is put down away from it", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await frame.hover("#v-a-trigger")
  assert.equal(await isOpen(frame), true)
  await setTool(page, "comment")
  await page.mouse.move(800, 500, { steps: 5 })
  assert.equal(await isOpen(frame), true)
  await setTool(page, "browse")
  assert.equal(await isOpen(frame), false)
}, 30_000)

test("under the Comment tool a box drawn in a modal dialog comments on the dialog", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser)
  await frame.evaluate(() => document.getElementById("v-a-dialog").showModal())
  await setTool(page, "comment")
  const box = await frame.evaluate(() => document.querySelector("#v-a-dialog p").getBoundingClientRect().toJSON())
  await drag(page, box)
  const area = await page
    .waitForFunction(() => posts.find((m) => m.type === "area"), null, { timeout: 5000 })
    .then((h) => h.jsonValue())
  assert.match(area.selector, /#v-a-dialog/)
  assert.equal(typeof area.shot, "number")
  assert.equal(await frame.evaluate(() => getSelection().isCollapsed), true)
}, 30_000)

// A tooltip shown by a CSS :hover rule alone: no script keeps it open, so the page's hover look itself must hold.
const cssHover = `<!doctype html><html><head><style>
  body { margin: 40px; font: 16px/1.5 sans-serif; }
  .wrap { position: relative; display: inline-block; }
  .tip { display: none; position: absolute; left: 0; top: 100%; width: 320px; padding: 12px; background: #222; color: #fff; }
  .wrap:hover .tip { display: block; }
</style></head><body>
  <span class="wrap"><span class="metric">8.4× average demand line</span>
  <span class="tip" id="css-tip">The average per demand line. Not monthly demand.</span></span>
  <p style="margin-top: 200px">Below the tooltip.</p>
</body></html>`

test("under the Comment tool a tooltip shown only by CSS :hover stays open while a box is drawn and posted", async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await open(browser, { page: cssHover })
  await frame.hover(".metric")
  await frame.locator("#css-tip").waitFor({ state: "visible" })

  await setTool(page, "comment")
  const box = await frame.evaluate(() => document.getElementById("css-tip").getBoundingClientRect().toJSON())
  await drag(page, box, 160, 20)
  const area = await page
    .waitForFunction(() => posts.find((m) => m.type === "area"), null, { timeout: 5000 })
    .then((h) => h.jsonValue())
  assert.match(area.selector, /#css-tip/)
  assert.equal(await frame.locator("#css-tip").isVisible(), true)

  // Back under Browse the page's hover look follows the pointer again.
  await setTool(page, "browse")
  await frame.waitForFunction(() => !document.querySelector("[data-drop-hover]"))
  await page.mouse.move(800, 500, { steps: 5 })
  await frame.locator("#css-tip").waitFor({ state: "hidden" })
}, 30_000)

test("Measure reads shared hover rules once per hold and refreshes them on the next hold", async ({
  onTestFinished,
}) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const { page, frame } = await open(browser, {
    page: `<!doctype html><div id="outer"></div>
    <script>
      const sheet = new CSSStyleSheet()
      let reads = 0
      const rules = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, "cssRules").get
      Object.defineProperty(sheet, "cssRules", { get() { reads++; return rules.call(this) } })
      const outer = document.querySelector("#outer").attachShadow({ mode: "open" })
      outer.innerHTML = "<div></div>"
      const inner = outer.firstChild.attachShadow({ mode: "open" })
      outer.adoptedStyleSheets = inner.adoptedStyleSheets = [sheet]
      inner.innerHTML = "<button>Details</button>"
    </script>`,
  })
  const button = frame.locator("button")
  await button.focus()
  for (const [index, color] of ["rgb(10, 20, 30)", "rgb(40, 50, 60)"].entries()) {
    await frame.evaluate((color) => sheet.replaceSync("button:hover { color: " + color + " }"), color)
    await button.hover()
    await setTool(page, "measure")
    await frame.waitForFunction(() => inner.querySelector("[data-drop-hover]"))
    await page.mouse.move(800, 500)
    assert.equal(await button.evaluate((el) => getComputedStyle(el).color), color)
    assert.equal(await frame.evaluate(() => reads), index + 1)
    await setTool(page, "browse")
    await frame.waitForFunction(() => !inner.querySelector("[data-drop-hover]"))
    assert.equal(await frame.evaluate(() => [outer, inner].some((root) => root.querySelector("style"))), false)
    assert.equal(await button.evaluate((el) => el.matches(":focus")), true)
  }
}, 30_000)

const slide = (color) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="100%" height="100%" fill="${color}"/></svg>`,
  )

for (const legacy of [false, true]) {
  test(`image comments follow the original slide across replacements and swaps (legacy=${legacy})`, async () => {
    await using browser = await chromium.launch()
    const { page, frame } = await open(browser, {
      page: `<!doctype html><html><body><main id="stage"><button><img width="400" height="200" src="${slide("red")}" alt="After"></button></main></body></html>`,
    })
    await page.evaluate(() => send({ type: "tool", tool: "mark", pen: { tool: "pen", color: "#ec4899", width: 8 } }))
    await frame.waitForFunction(() => document.querySelector("drop-comments").shadowRoot.querySelector(".draw.mark"))
    await drag(page, { left: 80, top: 60 })
    const swap = (color) => frame.locator("img").evaluate((img, src) => (img.src = src), slide(color))
    if (!legacy) await swap("blue")
    await page.evaluate(() => send({ type: "mark", do: "done" }))
    const area = await (await page.waitForFunction(() => posts.find((m) => m.type === "area"))).jsonValue()
    assert.equal(area.label, 'img "After"')
    const mark = marker("m1", area.selector, { ...area, imageKey: legacy ? undefined : area.imageKey })
    await page.evaluate((mark) => {
      send({ type: "clear-area" })
      send({ type: "markers", markers: [mark] })
      send({ type: "tool", tool: "browse" })
    }, mark)
    const ink = frame.locator("drop-comments .marks .inkp path")
    if (!legacy) {
      await page.waitForFunction(() => posts.some((m) => m.type === "tool" && m.tool === "browse"))
      assert.ok(area.imageKey)
      assert.equal(await ink.count(), 0)
      assert.deepEqual(await pins(frame), [])
      await swap("red")
    }
    await ink.waitFor({ timeout: 2500 })
    await frame.locator("#stage").evaluate(
      (stage, { legacy, src }) => {
        stage.innerHTML = `<button><img width="400" height="200" src="${src}" alt="${legacy ? "Other" : "After"}"></button>`
      },
      { legacy, src: slide("blue") },
    )
    await ink.waitFor({ state: "hidden", timeout: 2500 })
    assert.deepEqual(await pins(frame), [])
    await frame.locator("img").evaluate((img, src) => {
      img.src = src
      img.alt = "After"
    }, slide("red"))
    await ink.waitFor({ timeout: 2500 })
    assert.equal((await pins(frame)).length, 1)
  }, 20_000)
}

test("placing text pins batches layout even on a scrolled page", async ({ onTestFinished }) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const markers = Array.from({ length: 100 }, (_, i) =>
    marker("c" + i, "#p" + i, { kind: "text", quote: "Paragraph " + i }),
  )
  const { page, frame } = await open(browser, {
    page: "<!doctype html><body>" + markers.map((m, i) => `<p id="p${i}">${m.quote}</p>`).join("") + "</body>",
  })
  await frame.evaluate(() => scrollTo(0, 500))
  const session = await page.context().newCDPSession(page)
  await session.send("Performance.enable")
  const layouts = async () =>
    (await session.send("Performance.getMetrics")).metrics.find((m) => m.name === "LayoutCount").value
  const before = await layouts()
  await page.evaluate((markers) => send({ type: "markers", markers }), markers)
  await frame.waitForFunction(
    (count) =>
      document.querySelector("drop-comments").shadowRoot.querySelectorAll('[data-slot="comment-mark-pin"]').length ===
      count,
    markers.length,
  )
  const count = (await layouts()) - before
  assert.ok(count < markers.length, `Drawing ${markers.length} pins took ${count} layouts`)
  const top = await frame.locator("#p50").evaluate((p) => p.getBoundingClientRect().top + scrollY)
  assert.ok(Math.abs((await pins(frame)).find((p) => p.id === "c50").top - top) < 5)
}, 30_000)
