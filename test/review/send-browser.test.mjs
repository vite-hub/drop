import assert from "node:assert/strict"
import { chromium, firefox } from "playwright"
import { test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"
import { pickFromMenu } from "./pill-menu.mjs"

const SITE = "https://site.test"
const DROP = "https://drop.test"

const html = `<!doctype html><html><body style="margin:0;padding:40px;font:16px sans-serif">
  <h1 id="price">Pro costs 12 € a month</h1>
  <script src="${DROP}/review.js" defer></script>
</body></html>`

// A screenshot that takes as long as the test says: it finishes when the page calls window.finishShot().
const SLOW_SCREENSHOT = `export async function createContext() { return {}; }
export async function domToCanvas() {
  await window.shotReady;
  const canvas = document.createElement("canvas");
  canvas.width = 10; canvas.height = 10;
  return canvas;
}`

const CORS = {
  "access-control-allow-origin": SITE,
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH",
}

/** A fake Drop that holds each POST until the test answers it with `reply(status, body)`. */
async function open(browser, source = html, options = {}) {
  // With `holdGets` on, each GET waits in `held` until the test calls its `release(threads)`.
  const drop = { gets: 0, pages: [], posts: [], replies: [], threads: [], holdGets: false, held: [] }
  const context = await browser.newContext({ viewport: { width: 900, height: 600 }, ...options })
  await context.addInitScript(
    ({ drop }) => {
      window.shotReady = new Promise((resolve) => {
        window.finishShot = resolve
      })
      const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
      Element.prototype.attachShadow = function (init) {
        return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
      }
      sessionStorage.setItem(
        "drop-review:" + drop,
        JSON.stringify({ token: "t", expiresAt: Date.now() + 3600_000, name: "Ada" }),
      )
    },
    { drop: DROP },
  )
  await context.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === SITE) return route.fulfill({ contentType: "text/html; charset=utf-8", body: source })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (url.pathname === "/vendor/modern-screenshot/index.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: SLOW_SCREENSHOT,
      })
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    // Only comment POSTs carry the multipart body these tests hold; this Drop offers no presence ticket.
    if (url.pathname === "/api/review/presence")
      return route.fulfill({ status: 404, contentType: "application/json", headers: CORS, body: "{}" })
    if (request.method() === "POST" && url.pathname === "/api/review/comments/1/replies") {
      const { body } = request.postDataJSON()
      await new Promise((release) => drop.replies.push({ body, release }))
      return route.fulfill({ contentType: "application/json", headers: CORS, body: "{}" })
    }
    if (request.method() === "POST") {
      const data = JSON.parse(
        request
          .postDataBuffer()
          .toString("utf8")
          .match(/\{"body".*?\}(?=\r\n)/)[0],
      )
      const { status, body } = await new Promise((resolve) => drop.posts.push({ data, reply: resolve }))
      return route.fulfill({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(body) })
    }
    drop.gets++
    drop.pages.push(url.searchParams.get("page"))
    const threads = drop.holdGets ? await new Promise((release) => drop.held.push({ release })) : drop.threads
    return route.fulfill({ contentType: "application/json", headers: CORS, body: JSON.stringify({ threads }) })
  })
  const page = await context.newPage()
  await page.goto(SITE + "/pricing")
  const ui = page.locator("drop-review")
  await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
  return { drop, page, ui }
}

async function comment(page, ui, words) {
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await page.mouse.click(120, 60)
  await ui.getByRole("textbox", { name: "Comment" }).fill(words)
  await ui.getByRole("button", { name: "Send" }).click()
}

const thread = (n, data) => ({
  n,
  requestId: data.requestId,
  body: data.body,
  author: { name: "Ada", image: null },
  createdAt: Date.now(),
  resolved: false,
  mine: true,
  canResolve: true,
  page: data.page,
  element: { selector: data.selector, label: data.label },
  spot: data.spot,
  box: { ox: data.ox, oy: data.oy, ow: data.ow, oh: data.oh },
  screenshot: null,
  images: [],
  replies: [],
})

test("a sent comment's pin shows before its screenshot and Drop's answer, and the answer draws it", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await comment(page, ui, "Should be 10 €")
  // The screenshot is still drawing and nothing has reached Drop, yet the pin is there and the composer is gone.
  const sending = ui.getByRole("button", { name: "Sending your comment" })
  await sending.waitFor({ state: "attached" })
  assert.equal(await ui.locator(".pop").isHidden(), true)
  assert.equal(drop.posts.length, 0)
  await page.mouse.click(10, 10)
  // Nothing else opens while it's on its way: the note stays for a send that fails.
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await ui.getByText("Sending your comment…").waitFor()

  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)
  const [post] = drop.posts
  const gets = drop.gets
  post.reply({ status: 200, body: { n: 3, thread: thread(3, post.data) } })
  await ui.getByRole("button", { name: "Comment #3 by Ada" }).waitFor({ state: "attached" })
  await ui.getByRole("button", { name: /^Comment #3 by / }).waitFor()
  assert.equal(await sending.count(), 0)
  assert.equal(drop.gets, gets, "the answer's thread draws the pin; no second request")
}, 20_000)

test("a sent comment joins an existing pin's group after Drop answers, with both comments reachable", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await comment(page, ui, "Should be 10 €")
  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)
  const [post] = drop.posts
  drop.threads = [thread(1, { ...post.data, body: "Earlier note", requestId: "earlier" })]
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  const group = ui.getByRole("button", { name: "2 comments here", exact: true })
  await group.waitFor()
  assert.equal(await group.isDisabled(), true, "the composer keeps the pending note until Drop answers")

  post.reply({ status: 200, body: { n: 2, thread: thread(2, post.data) } })
  await ui.locator(".pin.many:not(.sending)").waitFor()
  assert.equal(await group.isDisabled(), false)
  assert.equal(await ui.locator(".pin:not([hidden])").count(), 1)
  assert.equal(await group.locator("img").count(), 0)
  await group.click()
  assert.deepEqual(await ui.locator(".list .row-item .text").allTextContents(), ["Earlier note", "Should be 10 €"])
}, 20_000)

test("the composer keeps keyboard focus and Send in view, survives a swipe, and dismisses on a tap", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser, html, { hasTouch: true })
  await page.emulateMedia({ forcedColors: "active" })
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await page.mouse.click(120, 500)
  const note = ui.getByRole("textbox", { name: "Comment" })
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Tab")
  assert.ok(await note.evaluate((node) => node.matches(":focus-visible")))
  assert.equal(await note.evaluate((node) => getComputedStyle(node).outlineStyle), "solid")
  const draft = Array(10).fill("A line of text").join("\n")
  await note.fill(draft)
  await page.waitForFunction(() => {
    const root = document.querySelector("drop-review").shadowRoot
    return root.querySelector(".pop .send").getBoundingClientRect().bottom <= innerHeight
  })
  assert.equal(await note.inputValue(), draft)
  assert.ok(await note.evaluate((node) => node.matches(":focus")))
  assert.equal(await ui.locator(".pop .field").getByRole("button").count(), 2)

  await page.evaluate(() => {
    document.body.style.height = "3000px"
    document.addEventListener("scrollend", () => (window.swipeEnded = true), { once: true })
  })
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, y) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 10, y }] })
  await touch("touchStart", 450)
  for (let y = 430; y >= 150; y -= 20) await touch("touchMove", y)
  await touch("touchEnd")
  await page.waitForFunction(() => window.swipeEnded && scrollY > 100, null, { timeout: 5000 })
  assert.ok(await note.isVisible(), "scrolling outside the composer keeps it open")
  assert.equal(await note.inputValue(), draft)

  await page.touchscreen.tap(10, 10)
  assert.ok(await note.isHidden())
  assert.equal(drop.posts.length, 0)
}, 20_000)

test("a saved pin confirms Send only when visible, and thread actions are in the tab order", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  async function save(n) {
    await comment(page, ui, `Note ${n}`)
    await page.evaluate(() => window.finishShot())
    while (drop.posts.length < n) await page.waitForTimeout(10)
    const post = drop.posts[n - 1]
    const saved = thread(n, post.data)
    drop.threads.push(saved)
    post.reply({ status: 200, body: { n, thread: saved } })
    await ui.locator(".pop").waitFor({ state: "hidden" })
  }
  await save(1)
  await ui.getByRole("button", { name: /^Comment #1 by / }).click()
  assert.ok(await ui.getByText("Sent as #1.").isHidden())
  await ui.getByRole("button", { name: "Copy comment link" }).focus()
  await page.keyboard.press("Tab")
  assert.ok(await ui.getByRole("button", { name: "Resolve" }).evaluate((node) => node.matches(":focus")))
  assert.ok(await ui.getByRole("button", { name: "Copy full screenshot" }).isHidden())
  await page.keyboard.press("Escape")
  assert.ok(await ui.locator(".thread").isHidden())
  await pickFromMenu(ui, "pins")
  await save(2)
  await ui.getByText("Sent as #2.").waitFor()
}, 20_000)

test("a tooltip stays open while writing, and its saved comment stays reachable after it closes", async () => {
  await using browser = await chromium.launch()
  const source = `<!doctype html><html><body style="padding:40px;font:16px sans-serif">
      <button id="details">Price details</button>
      <p id="tip" role="tooltip" hidden>The monthly price includes tax.</p>
      <script>
        const details = document.getElementById("details"), tip = document.getElementById("tip");
        details.addEventListener("click", () => { tip.hidden = false; });
        details.addEventListener("focusout", () => { tip.hidden = true; });
        document.addEventListener("click", (e) => { if (!e.target.closest("#details, #tip")) tip.hidden = true; });
      </script>
      <script src="${DROP}/review.js" defer></script>
    </body></html>`
  const { drop, page, ui } = await open(browser, source)
  await page.getByRole("button", { name: "Price details" }).click()
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  const tip = page.getByRole("tooltip")
  const box = await tip.boundingBox()
  await page.mouse.click(box.x + 20, box.y + box.height / 2)
  await ui.getByRole("textbox", { name: "Comment" }).fill("Explain the tax rate")
  assert.equal(await tip.isVisible(), true)
  await ui.getByRole("button", { name: "Send" }).click()
  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)
  const [post] = drop.posts
  assert.equal(post.data.selector, "#tip")
  drop.threads = [thread(1, post.data)]
  post.reply({ status: 200, body: { n: 1, thread: drop.threads[0] } })
  await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()

  await page.mouse.click(10, 10)
  assert.equal(await tip.isHidden(), true)
  assert.equal(await ui.locator("[data-action=comments]").textContent(), "Comments")
  await pickFromMenu(ui, "list")
  await ui.locator(".thread").getByText("Explain the tax rate", { exact: true }).waitFor()
}, 20_000)

test("the page pill keeps rich links and images with a plain text caption in the draft", async () => {
  await using browser = await chromium.launch()
  const { ui, drop } = await open(browser)
  await ui.locator("[data-action=comments]").click()
  const note = ui.getByPlaceholder("Comment on the whole page")
  await note.fill("See ")
  await note.evaluate((field) => {
    for (const [type, value] of [
      ["text/html", '<a href="/pricing">Plans</a>'],
      ["text/html", '<img src="/pricing.png" alt="Plans">'],
      ["text/uri-list", "https://example.org/pricing"],
      ["text/plain", "[Plans](/pricing)"],
    ]) {
      const clipboardData = new DataTransfer()
      clipboardData.setData("text/plain", "Plans")
      clipboardData.setData(type, value)
      field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
    }
  })
  assert.equal(await note.inputValue(), "See ")
  assert.equal(await note.isEditable(), true)
  assert.equal(drop.posts.length, 0)
}, 20_000)

test("Comments opens the whole-page box, and a click on the page pins the same note there", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await ui.locator("[data-action=comments]").click()
  const note = ui.getByPlaceholder("Comment on the whole page")
  await note.waitFor()
  assert.ok(await note.evaluate((field) => field.matches(":focus")))
  await note.fill("Tighter spacing")
  await page.mouse.click(120, 60)
  const pinned = ui.getByRole("textbox", { name: "Comment" })
  while ((await pinned.getAttribute("placeholder")) === "Comment on the whole page") await page.waitForTimeout(10)
  assert.equal(await pinned.inputValue(), "Tighter spacing")
  await ui.getByRole("button", { name: "Send" }).click()
  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)
  assert.notEqual(drop.posts[0].data.kind, "page")
  assert.equal(drop.posts[0].data.body, "Tighter spacing")
}, 20_000)

test("the page pill restores a pasted whole-page comment when Drop refuses it", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await ui.locator("[data-action=comments]").click()
  const note = ui.getByPlaceholder("Comment on the whole page")
  await page.evaluate((text) => navigator.clipboard.writeText(text), DICTATED)
  await note.press("ControlOrMeta+V")
  while (!drop.posts.length) await page.waitForTimeout(10)
  const [post] = drop.posts
  assert.equal(post.data.kind, "page")
  assert.equal(post.data.body, DICTATED)
  post.reply({ status: 429, body: { message: "Try again in a minute." } })
  await ui.getByText("Try again in a minute.").waitFor()
  assert.equal(await note.inputValue(), DICTATED)
  assert.equal(await ui.locator(".pin").count(), 0)
}, 20_000)

test("a send Drop refuses takes its pin away and opens the composer again with the note", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await comment(page, ui, "Should be 10 €")
  await ui.getByRole("button", { name: "Sending your comment" }).waitFor({ state: "attached" })
  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)
  drop.posts[0].reply({ status: 429, body: { message: "Too many comments. Try again in a minute." } })
  await ui.getByText("Too many comments. Try again in a minute.").waitFor()
  assert.equal(await ui.locator(".pop").isVisible(), true)
  assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "Should be 10 €")
  assert.equal(await ui.locator(".pin").count(), 0)

  // Sending again works from the same composer.
  await ui.getByRole("button", { name: "Send" }).click()
  while (drop.posts.length < 2) await page.waitForTimeout(10)
  drop.posts[1].reply({ status: 200, body: { n: 4, thread: thread(4, drop.posts[1].data) } })
  await ui.getByRole("button", { name: "Comment #4 by Ada" }).waitFor({ state: "attached" })
}, 20_000)

test("a read that started before the send was saved doesn't take the sent comment's pin away", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await comment(page, ui, "Should be 10 €")
  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)

  // The window gets focus while the POST is on its way: its read starts before Drop saves the comment.
  drop.holdGets = true
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  while (!drop.held.length) await page.waitForTimeout(10)

  const [post] = drop.posts
  post.reply({ status: 200, body: { n: 1, thread: thread(1, post.data) } })
  const pin = ui.getByRole("button", { name: "Comment #1 by Ada" })
  await pin.waitFor({ state: "attached" })

  const answered = page.waitForResponse(
    (response) => response.request().method() === "GET" && response.url().startsWith(DROP + "/api/"),
  )
  drop.held[0].release([])
  await answered
  await page.waitForTimeout(100)
  assert.equal(await pin.count(), 1)
  assert.equal(await ui.locator("[data-action=comments] .count").count(), 0)
}, 20_000)

test("a comment on its way shows its pin only on the page it was sent from", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser)
  await comment(page, ui, "Should be 10 €")
  const sending = ui.getByRole("button", { name: "Sending your comment" })
  await sending.waitFor({ state: "attached" })

  // The app moves to another view and keeps the heading the comment was left on.
  let reads = drop.pages.length
  await page.evaluate(() => history.pushState(null, "", "/pricing?plan=team"))
  while (!drop.pages.slice(reads).includes("/pricing?plan=team")) await page.waitForTimeout(10)
  await page.waitForTimeout(100)
  assert.equal(await sending.count(), 0)

  // Back on its page, the pin is there again.
  reads = drop.pages.length
  await page.evaluate(() => history.pushState(null, "", "/pricing"))
  await sending.waitFor({ state: "attached" })
  assert.ok(drop.pages.slice(reads).includes("/pricing"))

  // The send went on the whole time, and a refusal still brings the note back.
  await page.evaluate(() => window.finishShot())
  while (!drop.posts.length) await page.waitForTimeout(10)
  assert.equal(drop.posts[0].data.page, "/pricing")
  drop.posts[0].reply({ status: 429, body: { message: "Too many comments. Try again in a minute." } })
  await ui.getByText("Too many comments. Try again in a minute.").waitFor()
  assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "Should be 10 €")
}, 20_000)

// A paste into the composer sends it (drop#365), as the viewer's boxes do: the box never shows the pasted text.
const LAUNCH = {
  firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true },
}
const DICTATED =
  "The second option reads better on a phone, but the button under it wraps onto two lines and the price " +
  "moves below the fold. Could the button keep one line and the price stay next to it?"

async function pasteInto(page, ui, typed, caret) {
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await page.mouse.click(120, 60)
  const note = ui.getByRole("textbox", { name: "Comment" })
  await note.fill(typed)
  await note.evaluate((el, at) => el.setSelectionRange(at, at), caret)
  if (page.context().browser().browserType() === chromium)
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await page.evaluate((text) => navigator.clipboard.writeText(text), DICTATED)
  // Every frame from the paste on: the box's height, whether it shows, and the text in it.
  await page.evaluate(() => {
    const root = document.querySelector("drop-review").shadowRoot
    const note = root.querySelector(".pop textarea")
    window.frames = []
    const sample = () => {
      window.frames.push({
        height: note.getBoundingClientRect().height,
        shown: !root.querySelector(".pop").hidden,
        text: note.value,
      })
      if (window.frames.length < 30) requestAnimationFrame(sample)
    }
    sample()
  })
  await page.keyboard.press("ControlOrMeta+V")
  await page.waitForFunction(() => window.frames.length >= 30)
  return page.evaluate(() => window.frames)
}

for (const [name, type] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
]) {
  test(`${name}: pasting the selected text still sends the comment`, async () => {
    await using browser = await type.launch(LAUNCH)
    const { drop, page, ui } = await open(browser)
    await ui.getByRole("button", { name: /^Comments\b/ }).click()
    await page.mouse.click(120, 60)
    const note = ui.getByRole("textbox", { name: "Comment" })
    await note.fill("Keep this text")
    await note.evaluate((field) => field.setSelectionRange(5, 9))
    if (type === chromium) await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await page.evaluate(() => navigator.clipboard.writeText("this"))
    await page.keyboard.press("ControlOrMeta+V")
    await ui.getByRole("button", { name: "Sending your comment" }).waitFor({ state: "attached" })
    await page.evaluate(() => window.finishShot())
    while (!drop.posts.length) await page.waitForTimeout(10)
    const [post] = drop.posts
    assert.equal(post.data.body, "Keep this text")
    post.reply({ status: 200, body: { n: 5, thread: thread(5, post.data) } })
    await ui.getByRole("button", { name: /^Comment #5 by / }).waitFor()
  }, 30_000)

  test(`${name}: a reply rejects another paste until its send settles`, async () => {
    await using browser = await type.launch(LAUNCH)
    const { drop, page, ui } = await open(browser)
    await comment(page, ui, "Starting a thread")
    await page.evaluate(() => window.finishShot())
    while (!drop.posts.length) await page.waitForTimeout(10)
    const [post] = drop.posts
    const item = thread(1, post.data)
    drop.threads = [item]
    post.reply({ status: 200, body: { n: 1, thread: item } })
    await ui.getByRole("button", { name: "Comment #1 by Ada" }).click()

    const note = ui.getByRole("textbox", { name: "Reply" })
    if (type === chromium) await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await page.evaluate(() => navigator.clipboard.writeText("First reply"))
    await note.press("ControlOrMeta+V")
    while (!drop.replies.length) await page.waitForTimeout(10)

    await page.evaluate(() => navigator.clipboard.writeText("Second reply"))
    await note.selectText()
    await note.press("ControlOrMeta+V")
    assert.equal(await note.inputValue(), "First reply")
    assert.equal(await note.isEditable(), false)
    assert.deepEqual(
      drop.replies.map(({ body }) => body),
      ["First reply"],
    )

    drop.replies[0].release()
    await ui.locator(".reply textarea:not([readonly])").waitFor()
    assert.equal(await note.inputValue(), "")
    await note.press("ControlOrMeta+V")
    while (drop.replies.length < 2) await page.waitForTimeout(10)
    assert.equal(drop.replies[1].body, "Second reply")
    drop.replies[1].release()
  }, 30_000)

  test(`${name}: a paste sends at once around the typed text, and the box never grows to show it`, async () => {
    await using browser = await type.launch(LAUNCH)
    const { drop, page, ui } = await open(browser)
    const frames = await pasteInto(page, ui, "Price: \n\nThanks", 7)
    const [first] = frames
    for (const [at, frame] of frames.entries()) {
      // The send hides the composer; until then it keeps its height and never holds the pasted text.
      if (!frame.shown) continue
      assert.equal(frame.height, first.height, `the box's height on frame ${at}`)
      assert.ok(!frame.text.includes(DICTATED), `the pasted text shows in the box on frame ${at}`)
    }
    await ui.getByRole("button", { name: "Sending your comment" }).waitFor({ state: "attached" })
    await page.evaluate(() => window.finishShot())
    while (!drop.posts.length) await page.waitForTimeout(10)
    drop.posts[0].reply({ status: 200, body: { n: 5, thread: thread(5, drop.posts[0].data) } })
    await ui.getByRole("button", { name: /^Comment #5 by / }).waitFor()
    assert.equal(drop.posts.length, 1)
    assert.equal(drop.posts[0].data.body, "Price: " + DICTATED + "\n\nThanks")
  }, 30_000)

  test(`${name}: a pasted comment Drop refuses comes back in the box with the reason`, async () => {
    await using browser = await type.launch(LAUNCH)
    const { drop, page, ui } = await open(browser)
    await pasteInto(page, ui, "", 0)
    await page.evaluate(() => window.finishShot())
    while (!drop.posts.length) await page.waitForTimeout(10)
    drop.posts[0].reply({ status: 429, body: { message: "Too many comments. Try again in a minute." } })
    await ui.getByText("Too many comments. Try again in a minute.").waitFor()
    assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), DICTATED)
  }, 30_000)

  test(`${name}: a pasted image joins the note and sends nothing`, async () => {
    await using browser = await type.launch(LAUNCH)
    const { page, ui } = await open(browser)
    await ui.getByRole("button", { name: /^Comments\b/ }).click()
    await page.mouse.click(120, 60)
    await ui.getByRole("textbox", { name: "Comment" }).fill("See the screenshot")
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(8)], "shot.png", { type: "image/png" }))
      const note = document.querySelector("drop-review").shadowRoot.querySelector(".pop textarea")
      // Firefox leaves a constructed ClipboardEvent's clipboardData empty, so the data goes on the event itself.
      const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true })
      Object.defineProperty(paste, "clipboardData", { value: data })
      note.dispatchEvent(paste)
    })
    await ui.getByRole("button", { name: "Remove image" }).waitFor()
    await page.waitForTimeout(300)
    assert.equal(await ui.locator(".pop").isVisible(), true)
    assert.equal(await ui.getByRole("button", { name: "Sending your comment" }).count(), 0)
    assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "See the screenshot")
  }, 30_000)

  test(`${name}: a pasted link stays in the note and sends nothing`, async () => {
    await using browser = await type.launch(LAUNCH)
    const { page, ui } = await open(browser)
    await ui.getByRole("button", { name: /^Comments\b/ }).click()
    await page.mouse.click(120, 60)
    const note = ui.getByRole("textbox", { name: "Comment" })
    await note.fill("Write it like ")
    if (type === chromium) await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await page.evaluate(() => navigator.clipboard.writeText("https://paulgraham.com/simply.html"))
    await note.press("ControlOrMeta+V")
    await page.waitForTimeout(300)
    assert.equal(await ui.locator(".pop").isVisible(), true)
    assert.equal(await ui.getByRole("button", { name: "Sending your comment" }).count(), 0)
    assert.equal(await note.inputValue(), "Write it like https://paulgraham.com/simply.html")
  }, 30_000)
}

test("review-script skips 1Hz layout when idle or hidden, ignores noisy attributes, and still tracks route changes and active threads", async () => {
  await using browser = await chromium.launch()
  const { drop, page, ui } = await open(browser, html, { reducedMotion: "reduce" })
  await page.waitForTimeout(100)
  await page.evaluate(() => {
    window.__vis = "visible"
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => window.__vis })
    window.__rafCalls = 0
    const origRaf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (cb) => {
      window.__rafCalls++
      return origRaf(cb)
    }
    window.__priceReads = 0
    const price = document.getElementById("price")
    const origRect = price.getBoundingClientRect.bind(price)
    price.getBoundingClientRect = () => {
      window.__priceReads++
      return origRect()
    }
  })

  // With no active threads or tours, the 1Hz interval skips scheduling layout.
  await page.waitForTimeout(1300)
  assert.deepEqual(await page.evaluate(() => ({ raf: window.__rafCalls, reads: window.__priceReads })), {
    raf: 0,
    reads: 0,
  })

  // Hidden with no threads still detects SPA route changes.
  const getsBefore = drop.gets
  await page.evaluate(() => {
    window.__vis = "hidden"
    document.dispatchEvent(new Event("visibilitychange"))
    history.pushState(null, "", "/plans")
  })
  const deadline = Date.now() + 3000
  while (!drop.pages.includes("/plans") && Date.now() < deadline) await page.waitForTimeout(25)
  assert.equal(drop.pages.includes("/plans"), true)
  assert.ok(drop.gets > getsBefore)

  // Load an active thread while visible, then hide the tab: 1Hz layout must stop while hidden.
  drop.threads = [
    thread(1, {
      body: "Check price",
      page: "/plans",
      selector: "#price",
      label: 'h1 "Pro costs 12 € a month"',
      spot: { x: 500, y: 500 },
      ox: 0,
      oy: 0,
      ow: 100,
      oh: 100,
    }),
  ]
  await page.evaluate(() => {
    window.__vis = "visible"
    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event("focus"))
  })
  await ui.getByRole("button", { name: "Comment #1 by Ada" }).waitFor()

  await page.evaluate(() => {
    window.__vis = "hidden"
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await page.waitForTimeout(150)
  await page.evaluate(() => {
    window.__rafCalls = 0
    window.__priceReads = 0
  })
  await page.waitForTimeout(1300)
  assert.deepEqual(await page.evaluate(() => ({ raf: window.__rafCalls, reads: window.__priceReads })), {
    raf: 0,
    reads: 0,
  })

  // Visible again with an active thread: wait for a 1Hz layout tick, verify unrelated attributes do not trigger layout.
  await page.evaluate(() => {
    window.__vis = "visible"
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await page.waitForTimeout(150)
  await page.evaluate(() => {
    window.__rafCalls = 0
    window.__priceReads = 0
  })
  await page.waitForFunction(() => window.__rafCalls > 0 && window.__priceReads > 0, null, { timeout: 2000 })

  await page.evaluate(() => {
    window.__rafCalls = 0
    window.__priceReads = 0
    const price = document.getElementById("price")
    for (let i = 0; i < 10; i++) price.setAttribute("data-noise", String(i))
  })
  await page.waitForTimeout(200)
  assert.deepEqual(await page.evaluate(() => ({ raf: window.__rafCalls, reads: window.__priceReads })), {
    raf: 0,
    reads: 0,
  })
}, 25_000)

test("the first touch pick over a frame selects it without pressing its contents", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser, html, { hasTouch: true })
  await page.evaluate(() => {
    const frame = document.createElement("iframe")
    frame.style.cssText = "position:fixed;left:500px;top:50px"
    document.body.append(frame)
    frame.contentDocument.body.innerHTML = "<button>Open</button>"
    frame.contentDocument.addEventListener("pointerdown", () => (window.pressed = true))
  })
  await ui.locator("[data-action=comments]").click()
  await ui.locator(".draw").waitFor({ state: "visible", timeout: 5000 })
  await page.touchscreen.tap(520, 70)
  assert.equal(await page.evaluate(() => Boolean(window.pressed)), false)
  assert.ok(await ui.locator(".draw").isHidden())
  assert.ok(await ui.getByRole("textbox", { name: "Comment" }).isVisible())
}, 20_000)

test("touch picking scrolls vertically and draws a tall box", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser, html, { hasTouch: true })
  await page.evaluate(() => (document.querySelector("h1").style.height = "3000px"))
  await ui.locator("[data-action=comments]").click()
  await ui.locator(".draw").waitFor({ state: "visible", timeout: 5000 })
  const cdp = await page.context().newCDPSession(page)
  const drag = async (dx) => {
    for (let i = 0; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: 80 + dx * i, y: 380 - 25 * i }],
      })
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  await drag(0)
  assert.ok(await page.evaluate(() => scrollY > 100))
  assert.ok(await ui.locator(".draw").isVisible())
  await drag(10)
  assert.ok(await ui.locator(".draw").isHidden())
  const box = await ui.locator(".box").boundingBox()
  assert.ok(box && box.height > 200 && box.width > 80)
}, 20_000)
