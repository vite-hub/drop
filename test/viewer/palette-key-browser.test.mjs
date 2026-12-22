import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { planDocument } from "../../shared/documents.ts"
import { loadPicker } from "../../shared/plan-runtime.ts"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"

await loadPicker()

// ⌘K opens Drop's palette from Drop's window: ⌘ on a Mac, Ctrl elsewhere. Once a page in a frame
// has the focus, the key goes to the frame, which passes it on.
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36"
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36"

// Each key's event, once its dispatch is over: whether anything took it from the browser.
const RECORD = `<script>window.keys = [];
  addEventListener("keydown", (e) => setTimeout(() => keys.push({ key: e.key, prevented: e.defaultPrevented })));
</script>`
const PAGE = `<!doctype html><html><head><style>body { margin: 0; padding: 40px }</style></head><body>
  <p>A page</p><input id="field" aria-label="Field">${RECORD}</body></html>`

async function openDoc(browser, userAgent, source = PAGE, focus = "p") {
  const escaped = planDocument("html", source).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  const context = await browser.newContext({ viewport: { width: 900, height: 600 }, userAgent })
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).hostname !== "drop.test") return route.abort()
    return route.fulfill({
      contentType: "text/html",
      body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
        <iframe sandbox="${PREVIEW_SANDBOX}" srcdoc="${escaped}"></iframe>
        <script>window.posts = []; addEventListener("message", (e) => { if (e.data?.__drop) window.posts.push(e.data) });</script>`,
    })
  })
  const page = await context.newPage()
  await page.goto("https://drop.test/")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "ready"))
  const frame = page.frames()[1]
  await frame.locator(focus).click()
  return { page, frame }
}

// A site open on its own has no Drop around it, and nothing posted.
const paletteKeys = (page) =>
  page.evaluate(() => (window.posts ?? []).filter((m) => m.type === "key" && m.key === "meta_k"))
/** Presses `key` in the frame and says whether Drop heard ⌘K and whether the browser lost the key. */
async function press(page, frame, key) {
  const before = (await paletteKeys(page)).length
  const pressed = (await frame.evaluate(() => keys.length)) + 1
  await page.keyboard.press(key)
  await frame.waitForFunction((n) => keys.length >= n, pressed)
  await page.waitForTimeout(50)
  return {
    posted: (await paletteKeys(page)).length - before,
    prevented: await frame.evaluate(() => keys.at(-1).prevented),
  }
}

test(
  "⌘K in a drop's frame opens Drop's palette on a Mac, from a field in the page too",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const { page, frame } = await openDoc(browser, MAC)
    assert.deepEqual(await press(page, frame, "Meta+k"), { posted: 1, prevented: true })
    await frame.focus("#field")
    assert.deepEqual(await press(page, frame, "Meta+k"), { posted: 1, prevented: true })
    // Ctrl+K on a Mac is a field's own key (delete to the line's end).
    assert.deepEqual(await press(page, frame, "Control+k"), { posted: 0, prevented: false })
    await frame.click("p")
    assert.deepEqual(await press(page, frame, "k"), { posted: 0, prevented: false })
    assert.deepEqual(await press(page, frame, "Meta+Shift+k"), { posted: 0, prevented: false })
  },
)

test(
  "Ctrl+K in a drop's frame opens Drop's palette off a Mac, and keeps the browser's search bar away",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const { page, frame } = await openDoc(browser, LINUX)
    assert.deepEqual(await press(page, frame, "Control+k"), { posted: 1, prevented: true })
    assert.deepEqual(await press(page, frame, "Meta+k"), { posted: 0, prevented: false })
    assert.deepEqual(await press(page, frame, "k"), { posted: 0, prevented: false })
  },
)

test("a page that uses ⌘K itself keeps it", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const own = PAGE.replace(
    "</body>",
    `<script>document.addEventListener("keydown", (e) => { if (e.key === "k" && e.ctrlKey) e.preventDefault() })</script></body>`,
  )
  const { page, frame } = await openDoc(browser, LINUX, own)
  assert.deepEqual(await press(page, frame, "Control+k"), { posted: 0, prevented: true })
})

test("the prototype Move handle relays Ctrl+K unless it uses the key", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const prototype = `<!doctype html><html><head></head><body>
      <section id="v-one" data-variant="One" data-width="240" data-height="180"><div id="widget"></div></section>
      <section id="v-two" data-variant="Two" data-width="240" data-height="180">Two</section>${RECORD}</body></html>`
  const { page, frame } = await openDoc(browser, LINUX, prototype, 'button[aria-label="Move One"]')
  assert.equal(
    await frame.locator("prototype-picker").evaluate((host) => host.shadowRoot.activeElement?.ariaLabel),
    "Move One",
  )
  assert.deepEqual(await press(page, frame, "Control+k"), { posted: 1, prevented: true })
  assert.deepEqual(await press(page, frame, "k"), { posted: 0, prevented: false })
  await frame.getByRole("button", { name: "Move One" }).evaluate((handle) => {
    handle.addEventListener("keydown", (event) => {
      if (event.ctrlKey && event.key === "k") event.preventDefault()
    })
  })
  assert.deepEqual(await press(page, frame, "Control+k"), { posted: 0, prevented: true })
  await frame.locator("#widget").evaluate((host) => {
    const field = document.createElement("textarea")
    host.attachShadow({ mode: "open" }).append(field)
    field.focus()
  })
  assert.deepEqual(await press(page, frame, "Control+k"), { posted: 0, prevented: false })
})

// A reviewed site in Drop's site frame, with the review script, and Drop's window around it, which answers the script's
// "review-ready" as ViewerSiteFrame does unless `answer` is off.
const SITE = "https://site.test"
const DROP = "https://drop.test"
async function openSite(browser, { framed = true, answer = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 }, userAgent: LINUX })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin === SITE)
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><h1>Pro</h1>${RECORD}<script src="${DROP}/review.js"></script>`,
      })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe src="${SITE}/"></iframe>
          <script>window.posts = []; addEventListener("message", (e) => {
            if (e.origin !== "${SITE}" || !e.data?.__drop) return;
            window.posts.push(e.data);
            if (e.data.type === "review-ready" && ${answer}) e.source.postMessage({ __drop: true, type: "hello" }, e.origin);
          });</script>`,
      })
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
      headers: { "access-control-allow-origin": "*" },
    })
  })
  const page = await context.newPage()
  await page.goto(framed ? `${DROP}/` : `${SITE}/`)
  const frame = framed ? page.frames()[1] : page.mainFrame()
  await frame.waitForFunction(() => document.querySelector("drop-review"))
  if (framed)
    await page.waitForFunction(() => window.posts.some((m) => m.type === "review-ready"), undefined, { timeout: 5000 })
  await page.waitForTimeout(100)
  await frame.click("h1")
  return { page, frame }
}

test("Ctrl+K on a reviewed site in Drop's frame opens Drop's palette", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await openSite(browser)
  assert.deepEqual(await press(page, frame, "Control+k"), { posted: 1, prevented: true })
  assert.deepEqual(await press(page, frame, "k"), { posted: 0, prevented: false })
})

test("a reviewed site keeps Ctrl+K on its own, or in a frame that isn't Drop's", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const alone = await openSite(browser, { framed: false })
  assert.deepEqual(await press(alone.page, alone.frame, "Control+k"), { posted: 0, prevented: false })
  const elsewhere = await openSite(browser, { answer: false })
  assert.deepEqual(await press(elsewhere.page, elsewhere.frame, "Control+k"), { posted: 0, prevented: false })
})

// Z, zen mode, is one of the pill's keys the frame passes on, like V or U: never from a field, never with ⌘ or Ctrl.
test("Z in a drop's frame toggles Drop's zen mode, but not from a field", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await openDoc(browser, LINUX)
  const zKeys = () => page.evaluate(() => window.posts.filter((m) => m.type === "key" && m.key === "z").length)
  await page.keyboard.press("z")
  await page.waitForFunction(() => window.posts.some((m) => m.type === "key" && m.key === "z"), undefined, {
    timeout: 5000,
  })
  assert.equal(await zKeys(), 1)
  await page.keyboard.press("Control+z")
  await frame.focus("#field")
  await page.keyboard.press("z")
  await page.waitForTimeout(100)
  assert.equal(await zKeys(), 1)
})

// In the installed app Drop names the keys its tabs take. Anywhere else, and with one tab, Ctrl+W stays the browser's.
const appKeysOf = (page) =>
  page.evaluate(() => window.posts.filter((m) => m.type === "key" && m.key.endsWith("_tab")).map((m) => m.key))
async function pressAll(page, frame) {
  for (const key of ["Control+t", "Control+w", "Control+Tab", "Control+Shift+Tab"]) {
    const pressed = (await frame.evaluate(() => keys.length)) + 1
    await page.keyboard.press(key)
    await frame.waitForFunction((n) => keys.length >= n, pressed)
  }
}
const ALL = ["new_tab", "close_tab", "next_tab", "previous_tab"]
const tellFrame = (page, message) =>
  page.evaluate((data) => {
    document.querySelector("iframe").contentWindow.postMessage({ __drop: true, ...data }, "*")
  }, message)

test("a drop's frame passes on the installed app's tab keys, only those Drop names", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await openDoc(browser, LINUX)
  await pressAll(page, frame)
  assert.deepEqual(await appKeysOf(page), [])
  await tellFrame(page, { type: "app-keys", keys: ["new_tab"] })
  await page.waitForTimeout(50)
  await pressAll(page, frame)
  assert.deepEqual(await appKeysOf(page), ["new_tab"])
  await tellFrame(page, { type: "app-keys", keys: ALL })
  await page.waitForTimeout(50)
  await frame.focus("#field")
  await pressAll(page, frame)
  assert.deepEqual(await appKeysOf(page), ["new_tab", ...ALL])
  assert.equal(await frame.evaluate(() => keys.at(-1).prevented), true)
})

test("a reviewed site passes on the installed app's tab keys once Drop names them", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { page, frame } = await openSite(browser)
  await pressAll(page, frame)
  assert.deepEqual(await appKeysOf(page), [])
  await tellFrame(page, { type: "hello", bar: 0, keys: ALL })
  await page.waitForTimeout(50)
  await frame.click("h1")
  await pressAll(page, frame)
  assert.deepEqual(await appKeysOf(page), ALL)
})
