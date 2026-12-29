import assert from "node:assert/strict"
import { chromium, firefox } from "playwright"
import { expect, test } from "vite-plus/test"
import { commentIconPath } from "vite-hub/ui"
import { reviewScript } from "../../shared/review-script.ts"
import { pickFromMenu, pinAction } from "./pill-menu.mjs"

const SITE = "https://shop.example.com"
const SCRIPT = reviewScript({ host: "extension" })

const html = `<!doctype html><html><body style="margin:0;padding:40px;font:16px sans-serif">
  <h1 id="price">Pro costs 12 € a month</h1>
</body></html>`

// The content script's side: a host whose send() answers as the extension's background would, and records each message.
async function open(browser, { wholePageComments = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 } })
  await context.addInitScript((wholePageComments) => {
    const { value: attach } = Object.getOwnPropertyDescriptor(Element.prototype, "attachShadow")
    Element.prototype.attachShadow = function (init) {
      return Reflect.apply(attach, this, [{ ...init, mode: "open" }])
    }
    const shot = () => {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 20
      canvas.getContext("2d").fillRect(0, 0, 20, 20)
      return canvas.toDataURL()
    }
    const json = (status, body) => ({ status, type: "application/json", text: JSON.stringify(body) })
    const threads = {}
    window.sent = []
    window.fakeHost = {
      version: 1,
      drop: "https://drop.example.com",
      ...(wholePageComments ? { wholePageComments: true } : {}),
      targets: [
        { id: "pr-12", name: "PR 12 review", access: "Team" },
        { id: "notes", name: "My notes", access: "private" },
      ],
      async send(message) {
        window.sent.push(message)
        if (message.type === "session") return message.clear ? null : { name: "Ada", expiresAt: Date.now() + 3600_000 }
        if (message.type === "list")
          return json(200, {
            threads: threads[message.target] || [],
            waiting: window.waiting || 0,
            unseen: window.unseen,
          })
        if (message.type === "open") return { opened: true }
        if (message.type === "call" && message.path.startsWith("/api/review/prompt"))
          return window.promptAnswer || json(200, { prompt: null })
        if (message.type === "call" && message.path.startsWith("/api/review/link"))
          return window.linkAnswer || json(200, { link: window.fakeHost.drop + message.path })
        if (message.type === "presence") return json(404, { message: "No one else sees this review." })
        if (message.type === "capture") return { dataUrl: shot() }
        if (message.type === "call" && message.path === "/api/review/folder")
          return json(200, (window.folders || {})[message.target] || { folder: null })
        if (message.type === "call" && message.path === "/api/review/approval")
          return json(200, { approval: message.json.approved ? { by: "Ada", at: 0 } : null })
        if (message.type !== "upload") return json(200, {})
        const { data } = message
        const list = (threads[message.target] ||= [])
        const thread = {
          n: list.length + 1,
          requestId: data.requestId,
          body: data.body,
          author: { name: "Ada", image: null },
          createdAt: Date.now(),
          resolved: false,
          waiting: true,
          mine: true,
          canResolve: true,
          page: data.page,
          element: data.selector ? { selector: data.selector, label: data.label } : null,
          spot: data.spot,
          box: { ox: data.ox, oy: data.oy, ow: data.ow, oh: data.oh },
          screenshot: null,
          images: [],
          replies: [],
        }
        list.push(thread)
        return json(200, { n: thread.n, thread })
      },
    }
  }, wholePageComments)
  // Nothing but the site loads: the toolbar reaches Drop only through send().
  const elsewhere = []
  await context.route("**/*", (route) => {
    const url = route.request().url()
    if (new URL(url).origin === SITE) return route.fulfill({ contentType: "text/html; charset=utf-8", body: html })
    elsewhere.push(url)
    return route.abort()
  })
  const page = await context.newPage()
  await page.goto(SITE + "/pricing")
  return { page, elsewhere, ui: page.locator("drop-review") }
}

async function inject(page) {
  await page.evaluate(() => {
    if (!window.stopPill || window.stopPill.signal.aborted) window.stopPill = new AbortController()
    globalThis.__dropReviewHost = Object.assign(window.fakeHost, { signal: window.stopPill.signal })
  })
  await page.addScriptTag({ content: SCRIPT })
}
const sent = (page, type) => page.evaluate((type) => window.sent.filter((m) => !type || m.type === type), type)

async function compose(page, ui, words) {
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  await page.mouse.click(120, 60)
  await ui.getByRole("textbox", { name: "Comment" }).fill(words)
}

test("the extension can still send area comments to a Drop that doesn't advertise whole-page comments", async () => {
  await using browser = await chromium.launch()
  const { page, elsewhere, ui } = await open(browser, { wholePageComments: false })
  await inject(page)
  await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
  assert.deepEqual(
    (await sent(page, "session"))[0],
    { v: 1, type: "session", target: "pr-12" },
    "the session is the background's, for the first target",
  )
  const more = ui.getByRole("button", { name: "More", exact: true })
  await more.click()
  await ui.locator("[data-item=mark]").waitFor()
  assert.equal(await ui.locator("[data-item=page]").count(), 0)
  await more.click()

  await compose(page, ui, "Should be 10 €")
  const draft = ui.locator(".pop")
  const preview = draft.getByRole("button", { name: "View and draw on screenshot" })
  await expect.poll(() => preview.isEnabled()).toBe(true)
  const before = await preview.boundingBox()
  const badge = await preview.locator(".shot-copy").boundingBox()
  const cursorAtBadge = await page.evaluate(
    ({ x, y }) => {
      const hit = document.querySelector("drop-review").shadowRoot.elementFromPoint(x, y)
      return hit && getComputedStyle(hit).cursor
    },
    { x: badge.x + badge.width / 2, y: badge.y + badge.height / 2 },
  )
  assert.equal(cursorAtBadge, "pointer", "the draw badge shows a button cursor, not the zoom one")
  const note = draft.getByRole("textbox", { name: "Comment" })
  await note.fill("A longer comment that spans several lines. ".repeat(10))
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.deepEqual(await preview.boundingBox(), before)
  await note.fill("Should be 10 €")
  // A click or a submit a script makes sends nothing.
  await page.evaluate(() => {
    const root = document.querySelector("drop-review").shadowRoot
    root.querySelector(".pop [type=submit]").click()
    root.querySelector(".pop").requestSubmit()
  })
  await page.waitForTimeout(300)
  assert.equal((await sent(page, "upload")).length, 0)
  assert.equal(await ui.locator(".pop").isVisible(), true, "the note is still there")

  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
  const [upload] = await sent(page, "upload")
  assert.equal(upload.target, "pr-12")
  assert.equal(upload.path, "/api/review/comments")
  assert.equal(upload.data.body, "Should be 10 €")
  assert.deepEqual(
    upload.files.map((file) => file.field),
    ["screenshot"],
  )
  assert.match(upload.files[0].type, /^image\/(webp|jpeg)$/)
  assert.ok(upload.files[0].base64.length > 0)
  assert.equal((await sent(page, "capture")).length, 1)
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.querySelector("drop-review")).opacity),
    "1",
    "shown again",
  )

  await page.setViewportSize({ width: 360, height: 600 })
  await pickFromMenu(ui, "list")
  const list = ui.getByRole("dialog", { name: "Comments on this page" })
  await ui.locator(".thread").getByText("Should be 10 €").waitFor()
  const price = await page.locator("#price").boundingBox()
  const card = await ui.locator(".thread").boundingBox()
  assert.ok(card.y > price.y + price.height, "the reply card leaves the price visible")
  assert.equal(await ui.getByRole("button", { name: "Close", exact: true }).count(), 0)
  assert.ok(await list.isHidden(), "one comment opens directly")
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 900, height: 600 })
  await compose(page, ui, "How much per year?")
  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByRole("button", { name: "2 comments here" }).waitFor()
  await pickFromMenu(ui, "list")
  await list.getByText("Should be 10 €").waitFor()
  assert.equal(await list.getByRole("button").count(), 2)
  assert.equal(await list.getByRole("link").count(), 0)
  assert.equal(await list.getByRole("combobox").count(), 0)
  assert.equal(await list.getByRole("button", { name: "Close" }).count(), 0)
  await page.keyboard.press("ArrowDown")
  await list.locator(":focus").getByText("How much per year?").waitFor()
  await page.keyboard.press("Enter")
  await ui.locator(".thread").getByText("How much per year?").waitFor()
  await page.keyboard.press("Escape")
  await list.locator(":focus").getByText("How much per year?").waitFor()
  await page.keyboard.press("Escape")
  assert.ok(await list.isHidden())
  await pickFromMenu(ui, "list")
  await list.waitFor()
  await page.mouse.click(10, 10)
  assert.ok(await list.isHidden())
  assert.deepEqual(elsewhere, [])
}, 30_000)

test("the draft shows the clean capture, allows more ink, and sends the edited pixels without recapturing", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", "<drop-comments></drop-comments><div data-comments-ui></div>")
    const { send } = window.fakeHost
    window.fakeHost.send = (message) => {
      if (message.type === "capture") {
        window.opacities = [...document.querySelectorAll("drop-review, drop-comments, [data-comments-ui]")].map(
          (el) => getComputedStyle(el).opacity,
        )
      }
      return send(message)
    }
  })
  await inject(page)
  await compose(page, ui, "Keep my note")
  const preview = ui.getByRole("button", { name: "View and draw on screenshot" })
  const img = preview.locator("img")
  await preview.click()
  assert.deepEqual(await page.evaluate(() => window.opacities), ["0", "0", "0"])
  assert.equal(await page.locator("drop-comments").evaluate((el) => getComputedStyle(el).opacity), "1")
  const original = await img.getAttribute("src")
  const dialog = ui.getByRole("dialog", { name: "Draw on screenshot" })
  await dialog.waitFor()
  // The screenshot sits beside the comment, so strokes are placed by where it is, not by the viewport.
  const shot = await dialog.locator("img").boundingBox()
  const at = (fx, fy) => [shot.x + shot.width * fx, shot.y + shot.height * fy]
  for (const key of ["Enter", "Space"]) {
    await page.mouse.move(...at(0.2, 0.15))
    await page.mouse.down()
    await page.mouse.move(...at(0.25, 0.3), { steps: 4 })
    await page.mouse.up()
    await dialog.getByRole("button", { name: "Cancel" }).press(key)
    assert.equal(await dialog.isVisible(), false)
    await expect.poll(() => preview.isEnabled()).toBe(true)
    assert.equal(await img.getAttribute("src"), original)
    await preview.click()
  }
  await dialog.locator('[data-tip="pen"]').click()
  await page.mouse.move(...at(0.3, 0.4))
  await page.mouse.down()
  await page.mouse.move(...at(0.7, 0.4), { steps: 10 })
  await page.mouse.up()
  await dialog.getByRole("button", { name: "Done" }).click()
  await expect.poll(() => img.getAttribute("src")).not.toBe(original)
  await preview.click()
  await page.keyboard.press("Escape")
  assert.equal(await preview.evaluate((button) => button.matches(":focus")), true)
  const edited = await img.evaluate(async (el) => {
    const blob = await (await fetch(el.src)).blob()
    const pixels = await createImageBitmap(blob)
    const ctx = new OffscreenCanvas(pixels.width, pixels.height).getContext("2d")
    ctx.drawImage(pixels, 0, 0)
    if (ctx.getImageData(Math.round(pixels.width * 0.5), Math.round(pixels.height * 0.4), 1, 1).data[0] < 40)
      throw new Error("Missing stroke")
    return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
  })
  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
  const [upload] = await sent(page, "upload")
  assert.equal(upload.data.body, "Keep my note")
  assert.equal(upload.files[0].base64, edited)
  assert.equal((await sent(page, "capture")).length, 1)
}, 30_000)

test("the screenshot editor is an overlay beside the comment that keeps the drawing however it closes", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await compose(page, ui, "First words")
  const draft = ui.locator(".pop")
  const preview = draft.getByRole("button", { name: "View and draw on screenshot" })
  await expect.poll(() => preview.isEnabled()).toBe(true)
  const dialog = ui.getByRole("dialog", { name: "Draw on screenshot" })
  const note = dialog.getByRole("textbox", { name: "Comment" })
  const draw = async () => {
    const shot = await dialog.locator("img").boundingBox()
    await dialog.locator('[data-tip="pen"]').click()
    await page.mouse.move(shot.x + shot.width * 0.3, shot.y + shot.height * 0.4)
    await page.mouse.down()
    await page.mouse.move(shot.x + shot.width * 0.7, shot.y + shot.height * 0.4, { steps: 8 })
    await page.mouse.up()
  }
  // The comment is the same one as the draft's, in both places.
  await preview.click()
  await dialog.waitFor()
  assert.equal(await note.inputValue(), "First words")
  await note.fill("Changed here")
  // Esc keeps the drawing on the screenshot.
  const original = await preview.locator("img").getAttribute("src")
  await draw()
  await page.keyboard.press("Escape")
  assert.equal(await dialog.isVisible(), false)
  await expect.poll(() => preview.locator("img").getAttribute("src")).not.toBe(original)
  assert.equal(await draft.getByRole("textbox", { name: "Comment" }).inputValue(), "Changed here")
  // So do the X and a click on the dark area.
  for (const close of [() => dialog.getByRole("button", { name: "Close" }).click(), () => page.mouse.click(8, 8)]) {
    await expect.poll(() => preview.isEnabled()).toBe(true)
    const before = await preview.locator("img").getAttribute("src")
    await preview.click()
    await dialog.waitFor()
    await draw()
    await close()
    assert.equal(await dialog.isVisible(), false)
    await expect.poll(() => preview.locator("img").getAttribute("src")).not.toBe(before)
  }
  // Send in the editor sends the comment with the screenshot.
  await expect.poll(() => preview.isEnabled()).toBe(true)
  await preview.click()
  await dialog.waitFor()
  await note.fill("Sent from the editor")
  await dialog.getByRole("button", { name: "Send" }).click()
  await expect.poll(async () => (await sent(page, "upload")).map((m) => m.data.body)).toEqual(["Sent from the editor"])
}, 40_000)

test("the extension's Comments names the page's open comments, not what's new on the whole review", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    window.unseen = { count: 12, by: "Bo", at: 0, messages: [] }
  })
  await inject(page)
  await compose(page, ui, "Too pricey")
  await ui.getByRole("button", { name: "Send" }).click()
  await expect
    .poll(() => ui.locator("[data-action=comments]").getAttribute("title"))
    .toBe("Comment on the page. 1 open comment on this page (C)")
}, 30_000)

test("a pinned screenshot opens and copies at full size, and the extension passes the comment and reply to Drop", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE })
  await page.evaluate(() => {
    const { send } = window.fakeHost
    let screenshot
    window.fakeHost.send = async (message) => {
      const answer = await send(message)
      if (message.path === "/api/review/images/shot") return { status: 200, ...screenshot }
      if (message.type !== "upload" && message.type !== "list") return answer
      if (message.files) screenshot = message.files[0]
      const body = JSON.parse(answer.text)
      const thread = body.thread || body.threads[0]
      if (thread) {
        thread.screenshot = "shot"
        thread.replies = [{ id: "r1", author: { name: "Ben" }, body: "Done", images: [], createdAt: Date.now() }]
      }
      return { ...answer, text: JSON.stringify(body) }
    }
  })
  await inject(page)
  await compose(page, ui, "Keep this price")
  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByRole("button", { name: /^Comment #1 by / }).click()
  const shot = ui.getByRole("img", { name: "Screenshot" })
  const copyShot = ui.getByRole("button", { name: "Copy full screenshot" })
  await copyShot.waitFor()
  await ui.getByRole("link", { name: "View full screenshot" }).click()
  await ui.locator(".zoom[open]").waitFor()
  await page.keyboard.press("Escape")
  await ui.locator(".zoom[open]").waitFor({ state: "detached" })
  await ui.locator(".shot-card").hover()
  await copyShot.click()
  await ui.getByText("Full screenshot copied.").waitFor()
  const dimensions = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const image = await createImageBitmap(await item.getType("image/png"))
    return [image.width, image.height]
  })
  assert.deepEqual(dimensions, await shot.evaluate((img) => [img.naturalWidth, img.naturalHeight]))
  assert.ok(dimensions[0] > (await ui.locator(".wide").boundingBox()).width)
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  const link = "https://drop.example.com/api/review/link?path=%2Fpricing&comment=1"
  await ui.getByRole("button", { name: "Copy comment link" }).click()
  await expect.poll(copied).toBe(link)
  await ui.getByText("Link copied.").waitFor()
  await ui.getByRole("button", { name: "Copy reply link" }).click()
  await expect.poll(copied).toBe(link + "&reply=r1")
  assert.deepEqual(await sent(page, "open"), [])
  // An older Drop has no /api/review/link: its window copies, as before.
  await page.evaluate(() => {
    const send = window.fakeHost.send
    window.fakeHost.send = async (message) => {
      if (message.path?.startsWith("/api/review/link")) {
        if (message.path.includes("reply=")) history.replaceState(null, "", "/plans")
        return { status: 404, type: "application/json", text: "{}" }
      }
      return send(message)
    }
  })
  await ui.getByRole("button", { name: "Copy comment link" }).click()
  await ui.getByRole("button", { name: "Copy reply link" }).click()
  await page.waitForFunction(() => window.sent.filter((message) => message.type === "open").length === 2)
  assert.deepEqual(
    (await sent(page, "open")).map(({ what, path, comment, reply }) => [what, path, comment, reply]),
    [
      ["copy-link", "/pricing", 1, undefined],
      ["copy-link", "/pricing", 1, "r1"],
    ],
  )
}, 20_000)

test("a delayed receipt confirms Send without restoring a thread after sign-out", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    const answer = window.fakeHost.send
    window.fakeHost.send = async (message) => {
      if (message.type === "list" && window.releaseReceipt) return { status: 401 }
      const response = await answer(message)
      if (message.type === "upload") await new Promise((resolve) => (window.releaseReceipt = resolve))
      return response
    }
  })
  await inject(page)
  await page.waitForFunction(() => window.sent.some((message) => message.type === "list"))
  await compose(page, ui, "Saved just before disconnect")
  await ui.getByRole("button", { name: "Send", exact: true }).click()
  await page.waitForFunction(() => Boolean(window.releaseReceipt))
  await ui.locator(".pin.sending").waitFor({ state: "attached" })
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await ui.locator(".pin").waitFor({ state: "detached" })
  await page.evaluate(() => window.releaseReceipt())
  // Signed out before the receipt, the comment has no pin here: the toast says it went.
  await ui.getByText("Sent as #1.").waitFor()
  assert.equal(await ui.locator(".pin").count(), 0)
  await ui.getByRole("button", { name: "More", exact: true }).click()
  assert.equal(await ui.locator("[data-item=list]").count(), 0)
  assert.equal(await ui.locator(".pop textarea").inputValue(), "")
}, 30_000)

test("a screenshot retry cannot attach a viewport that scrolled since selection", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    document.body.style.minHeight = "2000px"
    const answer = window.fakeHost.send
    window.fakeHost.send = async (message) => {
      if (message.type === "capture" && !window.canCapture) {
        window.sent.push(message)
        throw new Error("Press the toolbar button first.")
      }
      return answer(message)
    }
  })
  await inject(page)
  await page.waitForFunction(() => window.sent.some((message) => message.type === "list"))
  await compose(page, ui, "Keep this draft")
  const retry = ui.getByRole("button", { name: "Retry screenshot" })
  await retry.waitFor()
  await page.evaluate(() => {
    window.canCapture = true
    window.scrollTo(0, 700)
  })
  await retry.click()
  await ui.getByText(/The page moved/).waitFor()
  assert.equal((await sent(page, "capture")).length, 1)
  assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "Keep this draft")
  await ui.getByRole("button", { name: "Send without screenshot" }).click()
  await ui.getByText(/Sent as #1 without a screenshot/).waitFor()
  assert.deepEqual((await sent(page, "upload"))[0].files, [])
}, 30_000)

test("clicking outside or pressing Escape dismisses a comment without sending", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await compose(page, ui, "Draft")
  const note = ui.getByRole("textbox", { name: "Comment" })
  await note.click()
  assert.ok(await note.isVisible())
  await page.mouse.click(10, 10)
  assert.ok(await note.isHidden())
  await compose(page, ui, "Another draft")
  await page.keyboard.press("Escape")
  assert.ok(await note.isHidden())
  assert.equal((await sent(page, "upload")).length, 0)
}, 30_000)

test("Add comment from the popup preserves an unfinished Marker drawing", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await pickFromMenu(ui, "mark")
  const done = ui.getByRole("button", { name: "Done", exact: true })
  await done.waitFor()
  await page.mouse.move(120, 60)
  await page.mouse.down()
  await page.mouse.move(240, 60, { steps: 5 })
  await page.mouse.up()
  assert.equal(await done.isEnabled(), true)
  await page.evaluate(() => globalThis.__dropReviewHost.comment())
  await ui.getByText("Finish or cancel your drawing before adding a comment.").waitFor()
  assert.equal(await done.isVisible(), true)
  assert.equal(await done.isEnabled(), true)
}, 30_000)

test("Copy comments collects feedback from other pages without opening a window or submitting it", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE })
  const comments = "Page: /pricing\nChange the price\nPage: /cart\nShow the total"
  await page.evaluate((comments) => {
    window.waiting = 2
    window.promptAnswer = { status: 200, type: "application/json", text: JSON.stringify({ comments }) }
  }, comments)
  await inject(page)
  const copy = ui.getByRole("button", { name: "Copy comments" })
  await copy.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(comments)
  assert.ok(
    (await sent(page, "call")).some(
      ({ path, method }) => method === "POST" && path === "/api/review/prompt/refresh?format=markdown",
    ),
  )
  await page.evaluate(() => {
    window.promptAnswer = { status: 200, type: "application/json", text: JSON.stringify({ prompt: "old link" }) }
  })
  await copy.click()
  await ui.getByText(/Couldn't copy comments/).waitFor()
  await page.evaluate(() => {
    window.promptAnswer = { status: 404, type: "application/json", text: "{}" }
  })
  await copy.click()
  await ui.getByText("Update Drop to copy comments as text.").waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), comments)
  assert.deepEqual(await sent(page, "open"), [])
  assert.deepEqual(await sent(page, "upload"), [])
}, 30_000)

test("Copy prompt in the extension copies in the press, with a window fallback for older Drops or clipboard rejection", async () => {
  await using browser = await chromium.launch()
  const { page, elsewhere, ui } = await open(browser)
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE })
  await page.evaluate(() => {
    window.waiting = 1
    window.promptAnswer = { status: 200, type: "application/json", text: JSON.stringify({ prompt: "Resolve #1" }) }
  })
  await inject(page)
  assert.equal(await ui.locator("[data-action=prompt]").count(), 0)
  await pickFromMenu(ui, "prompt")
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Resolve #1")
  await ui.getByText("Prompt copied.").waitFor()
  assert.deepEqual(await sent(page, "open"), [])

  await pinAction(ui, "prompt")
  const copy = ui.getByRole("button", { name: "Copy prompt" })
  // An older Drop has no /api/review/prompt: its window copies, as before.
  await page.evaluate(() => {
    window.promptAnswer = { status: 404, type: "application/json", text: "{}" }
  })
  await copy.click()
  await page.waitForFunction(() => window.sent.some((m) => m.type === "open"))
  assert.deepEqual(
    (await sent(page, "open")).map((m) => m.what),
    ["copy-prompt"],
  )

  await page.evaluate(() => {
    window.promptAnswer = { status: 200, type: "application/json", text: JSON.stringify({ prompt: "Resolve #2" }) }
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("Clipboard denied", "NotAllowedError"))
  })
  await copy.click()
  await page.waitForFunction(() => window.sent.filter((message) => message.type === "open").length === 2)
  assert.deepEqual(
    (await sent(page, "open")).map(({ target, what }) => [target, what]),
    [
      ["pr-12", "copy-prompt"],
      ["pr-12", "copy-prompt"],
    ],
  )
  assert.deepEqual(elsewhere, [])
}, 30_000)

test("the extension rejects non-images and releases a draft's previews when it closes", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await compose(page, ui, "Feedback")
  const draft = ui.locator(".pop")
  const input = draft.locator("input[type=file]")
  await input.setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("hello") })
  await draft.getByText("Images must be PNG, JPEG, WebP, or GIF.").waitFor()
  const png = await page.locator("h1").screenshot()
  await input.setInputFiles({ name: "point.png", mimeType: "image/png", buffer: png })
  const preview = await draft.getByAltText("point.png").getAttribute("src")
  assert.match(preview, /^blob:/)
  assert.equal(await page.evaluate(async (url) => (await fetch(url)).ok, preview), true)
  await page.evaluate(() => window.stopPill.abort())
  assert.equal(
    await page.evaluate(
      (url) =>
        fetch(url).then(
          () => true,
          () => false,
        ),
      preview,
    ),
    false,
  )
}, 30_000)

test("retrying a reply after a lost answer reuses its key until the save succeeds", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await compose(page, ui, "Check the price")
  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByRole("button", { name: /^Comment #1 by / }).click()
  await page.evaluate(() => {
    const send = window.fakeHost.send
    window.replies = []
    window.fakeHost.send = async (message) => {
      if (message.path?.endsWith("/replies")) {
        window.replies.push(message.json)
        if (window.replies.length === 1) throw new Error("Lost answer")
      }
      return send(message)
    }
  })
  const thread = ui.getByRole("dialog", { name: "Comment #1" })
  const field = thread.getByRole("textbox")
  await field.fill("Same reply")
  await field.press("Enter")
  await thread.getByText("Lost answer").waitFor()
  assert.equal(await field.inputValue(), "Same reply")
  await field.press("Enter")
  await expect.poll(() => field.inputValue()).toBe("")
  await field.fill("Same reply")
  await field.press("Enter")
  await expect.poll(() => field.inputValue()).toBe("")
  const [first, retry, next] = await page.evaluate(() => window.replies)
  assert.match(first.requestId, /^[0-9a-f-]{36}$/)
  assert.deepEqual(retry, first)
  assert.notEqual(next.requestId, first.requestId)
}, 30_000)

test("a failed Copy prompt request opens no window after the extension leaves the page", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    window.waiting = 1
    window.promptAnswer = new Promise((resolve) => {
      window.finishPrompt = () => resolve({ status: 404, type: "application/json", text: "{}" })
    })
  })
  await inject(page)
  await pickFromMenu(ui, "prompt")
  await page.waitForFunction(() => window.sent.some((message) => message.path === "/api/review/prompt"))
  await page.evaluate(async () => {
    window.stopPill.abort()
    window.finishPrompt()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.deepEqual(await sent(page, "open"), [])
}, 30_000)

test("the extension starts with Approve and lets reviewers add folder navigation from More", async () => {
  await using browser = await chromium.launch()
  const { page, elsewhere, ui } = await open(browser)
  await page.evaluate(() => {
    const item = (title, open, pr) => ({ title, kind: "site", pr, approved: false, open })
    const folder = { folder: { title: "Launch", open: "f" }, at: 0, approval: null, canApprove: true }
    const items = [item("Shop", "h0", true), item("Plan", "h1", false)]
    window.folders = { "pr-12": { ...folder, items } }
  })
  await inject(page)
  await ui.getByRole("button", { name: "Approve" }).waitFor()
  assert.equal(await ui.locator("[slot=folder]").isVisible(), false)
  assert.equal(await ui.locator("[data-action=share]").count(), 0)
  await page.keyboard.press("[")
  assert.equal(await ui.locator("#folder-items").isVisible(), false)
  const more = ui.getByRole("button", { name: "More", exact: true })
  await more.press("Enter")
  const share = ui.locator("[data-item=share]")
  await share.waitFor()
  await share.press("Escape")
  assert.equal(await share.isVisible(), false)
  assert.equal(await more.evaluate((button) => button.matches(":focus")), true)
  await pickFromMenu(ui, "share")
  assert.equal((await sent(page, "open"))[0].what, "share")

  await pickFromMenu(ui, "folder")
  await ui.locator("#folder-items").waitFor()
  await page.keyboard.press("Escape")
  assert.equal(await more.evaluate((button) => button.matches(":focus")), true)
  await pinAction(ui, "folder")
  assert.equal(await ui.locator("[data-act=items]").textContent(), "1/ 2")
  await page.keyboard.press("[")
  await ui.locator("#folder-items").waitFor()
  await page.keyboard.press("Escape")

  // A click or an A the page's script makes approves nothing.
  await page.evaluate(() => {
    document
      .querySelector("drop-review")
      .shadowRoot.querySelector(".pill-actions")
      .shadowRoot.querySelector("[data-action=approve]")
      .click()
    document.documentElement.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }))
  })
  await page.waitForTimeout(300)
  assert.ok(!(await sent(page, "call")).some((m) => m.path === "/api/review/approval"))

  await ui.getByRole("button", { name: "Approve" }).click()
  await page.waitForFunction(() => window.sent.some((m) => m.type === "call" && m.path === "/api/review/approval"))
  const call = (await sent(page, "call")).find((m) => m.path === "/api/review/approval")
  assert.deepEqual(call, {
    v: 1,
    type: "call",
    target: "pr-12",
    path: "/api/review/approval",
    method: "POST",
    json: { approved: true },
  })
  await expect.poll(() => ui.locator("[data-action=approve]").getAttribute("title")).toBe("Approved by Ada · undo (A)")

  assert.deepEqual(elsewhere, [])
}, 30_000)

const importance = {
  type: "object",
  required: ["importance"],
  properties: { importance: { type: "integer", title: "Importance", minimum: 1, maximum: 5 } },
}

test("an area comment uses the review's fields even while the comment list is loading", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate((fields) => {
    window.fakeHost.targets[0].fields = fields
    const send = window.fakeHost.send
    window.fakeHost.send = (message) => (message.type === "list" ? new Promise(() => {}) : send(message))
  }, importance)
  await inject(page)
  const comments = ui.locator("[data-action=comments]")
  const icon = comments.locator("svg path")
  assert.equal(await icon.getAttribute("d"), commentIconPath())
  await comments.click()
  assert.equal(await icon.getAttribute("d"), commentIconPath(true))
  await page.mouse.move(70, 50)
  await page.mouse.down()
  await page.mouse.move(270, 180, { steps: 5 })
  await page.mouse.up()
  await ui.getByRole("textbox", { name: "Comment" }).fill("Check this chart")
  const send = ui.getByRole("button", { name: "Send", exact: true })
  assert.equal(await send.isDisabled(), true)
  const rating = ui.getByRole("group", { name: "Importance" })
  assert.deepEqual(await rating.getByRole("button").allTextContents(), ["1", "2", "3", "4", "5"])
  await rating.getByRole("button", { name: "3" }).click()
  await send.click()
  await expect.poll(async () => (await sent(page, "upload"))[0]?.data.fields).toEqual({ importance: 3 })
  assert.ok(!(await sent(page, "call")).some((m) => m.path === "/api/review/fields"))
}, 30_000)

test("a site previously set to private notes still sends privately and skips the review folder", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate((fields) => {
    window.fakeHost.targets[0].fields = fields
    window.fakeHost.target = "notes"
  }, importance)
  await inject(page)
  await compose(page, ui, "Note to self")
  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
  assert.deepEqual(
    (await sent(page, "upload")).map((m) => m.target),
    ["notes"],
  )
  assert.ok(!(await sent(page, "call")).some((m) => m.path === "/api/review/folder"))
}, 30_000)

test("only its host takes the toolbar off, not the page; a second copy waits for that, and a new one starts after", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
  await page.waitForFunction(() => window.sent.some((m) => m.type === "list"))
  // Injected again while it runs: nothing new.
  const before = (await sent(page)).length
  await inject(page)
  assert.equal(await page.locator("drop-review").count(), 1)
  assert.equal((await sent(page)).length, before)

  await page.evaluate(() => window.dispatchEvent(new Event("drop-review:yield")))
  assert.equal(await page.locator("drop-review").count(), 1, "a page can't remove the extension's toolbar")
  await page.evaluate(() => window.stopPill.abort())
  assert.equal(await page.locator("drop-review").count(), 0)
  const after = (await sent(page)).length
  // What would make a running toolbar ask Drop again: focus, and a single-page app's new address.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"))
    history.pushState(null, "", "/plans")
    document.body.append(document.createElement("p"))
  })
  await page.waitForTimeout(1500)
  assert.equal((await sent(page)).length, after, "nothing is sent after it stops")

  await inject(page)
  await ui.getByRole("button", { name: /^Comments\b/ }).waitFor()
  await page.waitForFunction((after) => window.sent.slice(after).some((m) => m.type === "list"), after)
  assert.equal((await sent(page, "list")).at(-1).page, "/plans")
}, 30_000)

test("shown by itself the hand starts folded, and an unlinked extension asks to connect only at Send, keeping the note", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    const answer = window.fakeHost.send
    window.fakeHost.collapsed = true
    window.fakeHost.send = async (message) => {
      if (message.type === "session") {
        window.sent.push(message)
        return null
      }
      if (message.type === "connect") {
        window.sent.push(message)
        throw new Error("Connect to Drop in the tab that opened, then press Send again.")
      }
      return answer(message)
    }
  })
  await inject(page)
  const pill = ui.locator("drop-review-pill")
  await pill.waitFor({ state: "attached" })
  assert.equal(await pill.getAttribute("collapsed"), "", "folded")
  assert.equal(await page.evaluate(() => globalThis.__dropReviewHost.unfold()), true, "the toolbar button opens it")
  assert.equal(await pill.getAttribute("collapsed"), null)
  assert.equal(
    await page.evaluate(() => globalThis.__dropReviewHost.unfold()),
    false,
    "and on an open one, does nothing",
  )
  await compose(page, ui, "Should be 10 €")
  assert.equal((await sent(page, "connect")).length, 0, "drawing and writing ask nothing")
  await ui.getByRole("button", { name: "Send" }).click()
  await ui.getByText("Connect to Drop in the tab that opened, then press Send again.").waitFor()
  assert.equal((await sent(page, "connect")).length, 1)
  assert.equal(await ui.getByRole("textbox", { name: "Comment" }).inputValue(), "Should be 10 €")
}, 30_000)

for (const [name, type] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
]) {
  test(`${name}: paste a whole-page comment without selecting a spot or capturing the page`, async () => {
    await using browser = await type.launch({
      firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true },
    })
    const { page, ui } = await open(browser)
    if (type === chromium) await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await inject(page)
    await ui.locator("[data-action=comments]").click()
    const note = ui.getByPlaceholder("Comment on the whole page")
    await note.waitFor()
    assert.ok(await note.evaluate((field) => field.matches(":focus")))
    await page.evaluate(() => navigator.clipboard.writeText("example.org/pricing"))
    await note.press("ControlOrMeta+V")
    await expect.poll(() => note.inputValue()).toBe("example.org/pricing")
    assert.equal((await sent(page, "upload")).length, 0)
    await note.selectText()
    await page.evaluate(() => navigator.clipboard.writeText("Update ./README.md with the new setup steps"))
    await note.press("ControlOrMeta+V")
    await expect.poll(async () => (await sent(page, "upload")).length).toBe(1)
    const [upload] = await sent(page, "upload")
    assert.equal(upload.data.kind, "page")
    assert.equal(upload.data.page, "/pricing")
    assert.equal(upload.data.body, "Update ./README.md with the new setup steps")
    assert.equal(upload.data.selector, undefined)
    assert.equal((await sent(page, "capture")).length, 0)
    await pickFromMenu(ui, "list")
    await ui.locator(".thread").getByText("Update ./README.md with the new setup steps").waitFor()
  }, 30_000)

  test(`${name}: in the extension only the reviewer's own paste sends, and only while editable`, async () => {
    await using browser = await type.launch({
      firefoxUserPrefs: { "dom.events.testing.asyncClipboard": true, "dom.events.asyncClipboard.readText": true },
    })
    const { page, ui } = await open(browser)
    await page.evaluate(() => {
      const answer = window.fakeHost.send
      window.fakeHost.send = async (message) => {
        if (message.type === "capture") await new Promise((release) => (window.releaseCapture = release))
        return answer(message)
      }
    })
    await inject(page)
    await compose(page, ui, "")
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.setData("text/plain", "Should be 10 €")
      const note = document.querySelector("drop-review").shadowRoot.querySelector(".pop textarea")
      // Firefox leaves a constructed ClipboardEvent's clipboardData empty, so the data goes on the event itself.
      const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true })
      Object.defineProperty(paste, "clipboardData", { value: data })
      note.dispatchEvent(paste)
    })
    await page.waitForTimeout(300)
    assert.equal((await sent(page, "upload")).length, 0)
    assert.equal(await ui.locator(".pop").isVisible(), true)

    if (type === chromium) await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await page.evaluate(() => navigator.clipboard.writeText("Should be 10 €"))
    const note = ui.getByRole("textbox", { name: "Comment" })
    await note.focus()
    await page.keyboard.press("ControlOrMeta+V")
    await ui.locator(".pop textarea[readonly]").waitFor()
    await page.evaluate(() => navigator.clipboard.writeText("Should be 20 €"))
    await note.evaluate((field) => field.select())
    await page.keyboard.press("ControlOrMeta+V")
    assert.equal(await note.inputValue(), "Should be 10 €")
    await page.mouse.click(10, 10)
    assert.ok(await note.isVisible())
    await page.waitForFunction(() => window.releaseCapture)
    await page.evaluate(() => window.releaseCapture())
    await ui.getByRole("button", { name: /^Comment #1 by / }).waitFor()
    assert.deepEqual(
      (await sent(page, "upload")).map((upload) => upload.data.body),
      ["Should be 10 €"],
    )
  }, 30_000)
}

test("a reviewer can comment on a tour step through the extension without sending the tour key", async () => {
  await using browser = await chromium.launch()
  const { page, ui, elsewhere } = await open(browser)
  page.setDefaultTimeout(3000)
  await page.evaluate(() => {
    location.hash = "drop-tour=" + crypto.randomUUID()
    const send = window.fakeHost.send
    window.fakeHost.send = (message) => {
      if (!message.path?.startsWith("/api/review/tour?")) return send(message)
      if (message.path.includes("&image=")) return { status: 404 }
      const steps = [
        {
          target: "#price",
          after: location.origin + "/pricing",
          before: "https://main.example/pricing",
          title: "Pricing",
        },
      ]
      return { status: 200, text: JSON.stringify({ steps }) }
    }
  })
  await inject(page)
  await ui.locator("[data-action=tour]").click()
  await ui.locator(".tour .ghost").click()
  const field = ui.getByRole("textbox", { name: "Comment" })
  await field.fill("Check the amount")
  await field.press("Control+Enter")
  await expect.poll(async () => (await sent(page, "upload")).length).toBe(1)
  const [{ data }] = await sent(page, "upload")
  assert.equal(data.page, "/pricing")
  assert.match(data.selector, /price/)
  await ui.getByRole("button", { name: "Resume Tour" }).click()
  await ui.getByRole("button", { name: "General comment" }).click()
  const general = ui.getByPlaceholder("Comment on the whole page")
  await general.fill("The plans need an introduction")
  await general.press("Control+Enter")
  await expect.poll(async () => (await sent(page, "upload")).length).toBe(2)
  const [, note] = await sent(page, "upload")
  assert.equal(note.data.kind, "page")
  assert.equal(note.data.page, "/pricing")
  assert.deepEqual(note.files, [])
  await ui.getByRole("button", { name: "Resume Tour" }).click()
  await ui.locator(".tour").getByLabel("Close tour").click()
  assert.ok(await ui.locator(".tour").isHidden())
  assert.deepEqual(elsewhere, [])
})

test("starting a tour without a review never creates private notes", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await page.evaluate(() => {
    location.hash = "drop-tour=" + crypto.randomUUID()
    window.fakeHost.targets = [window.fakeHost.targets[1]]
    window.fakeHost.send = (message) => {
      window.sent.push(message)
      return null
    }
  })
  await inject(page)
  await ui.locator("[data-action=tour]").click()
  await ui.getByText(/existing Drop review/).waitFor()
  assert.deepEqual(
    (await sent(page)).map((message) => message.type),
    ["session"],
  )
})

for (const [name, engine] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
]) {
  test(`${name}: Customize pill changes the comment key without taking keys from the site`, async () => {
    await using browser = await engine.launch()
    const { page, ui } = await open(browser)
    await inject(page)
    const comments = ui.locator("[data-action=comments]")
    await ui.getByRole("button", { name: "More", exact: true }).click()
    await ui.locator("[data-item=customize]").click()
    const key = ui.locator('[data-shortcut="comments"]')
    await key.click()
    await page.keyboard.press("s")
    assert.equal(await key.textContent(), "C")
    await page.keyboard.press("Shift+M")
    await expect.poll(() => comments.getAttribute("aria-keyshortcuts")).toBe("Shift+M")
    await page.reload()
    await inject(page)
    await comments.waitFor()
    await page.evaluate(() => {
      const input = document.body.appendChild(document.createElement("input"))
      input.focus()
    })
    await page.keyboard.press("Shift+M")
    assert.equal(await page.locator("body > input").inputValue(), "M")
    await page.locator("body > input").blur()
    await page.keyboard.press("c")
    await page.keyboard.press("m")
    await page.evaluate(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "M", shiftKey: true, bubbles: true }))
      window.addEventListener("keydown", function reserve(event) {
        if (event.key !== "M") return
        event.preventDefault()
        window.removeEventListener("keydown", reserve)
      })
    })
    await page.keyboard.press("Shift+M")
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)))
    assert.equal(await ui.locator(".draw").isVisible(), false)
    await page.keyboard.press("Shift+M")
    await ui.locator(".draw").waitFor()
  }, 30_000)

  test(`${name}: C starts a comment without leaving the hovered element`, async () => {
    await using browser = await engine.launch()
    const { page, ui } = await open(browser)
    await inject(page)
    await ui.locator("[data-action=comments]").waitFor()
    await page.locator("#price").hover()
    await page.keyboard.press("c")
    await ui.locator(".draw").waitFor()
    assert.equal(await page.locator("#price").evaluate((el) => el.matches(":hover")), true)
    await page.mouse.down()
    await page.mouse.up()
    await ui.getByRole("textbox", { name: "Comment" }).fill("Check this price")
    await ui.getByRole("button", { name: "Send" }).click()
    await expect.poll(async () => (await sent(page, "upload"))[0]?.data.selector).toBe("#price")
  }, 30_000)

  test(`${name}: a tooltip opened by hover stays open under Comments, in the screenshot and while the note is written`, async () => {
    await using browser = await engine.launch()
    const { page, ui } = await open(browser, { wholePageComments: false })
    await page.evaluate(() => {
      const bar = document.createElement("button")
      bar.id = "bar"
      bar.textContent = "November"
      bar.style.cssText = "position:absolute;left:300px;top:200px;width:120px;height:40px"
      const tip = document.createElement("div")
      tip.id = "tip"
      tip.hidden = true
      tip.textContent = "+12.42 %"
      document.body.append(bar, tip)
      bar.addEventListener("mouseenter", () => (tip.hidden = false))
      bar.addEventListener("mouseleave", () => (tip.hidden = true))
      window.heard = []
      for (const type of ["pointerdown", "mousedown", "mouseup", "click", "auxclick", "contextmenu", "focus"])
        bar.addEventListener(type, () => window.heard.push(type))
      const send = window.fakeHost.send
      window.fakeHost.send = (message) => {
        if (message.type === "capture") window.tipInShot = !tip.hidden
        return send(message)
      }
    })
    await inject(page)
    const tipOpen = () => page.evaluate(() => !document.getElementById("tip").hidden)
    await ui.getByRole("button", { name: /^Comments\b/ }).click()
    await page.mouse.move(360, 220, { steps: 3 })
    assert.equal(await tipOpen(), true, "the page still hears the hover under Comments")
    assert.deepEqual(await ui.locator(".aim").boundingBox(), await page.locator("#bar").boundingBox())
    await page.mouse.click(360, 220, { button: "middle" })
    await page.mouse.click(360, 220, { button: "right" })
    assert.deepEqual(await page.evaluate(() => window.heard), [], "the other buttons do nothing while picking")

    await page.mouse.click(360, 220)
    const note = ui.getByRole("textbox", { name: "Comment" })
    await note.waitFor()
    await expect.poll(() => page.evaluate(() => window.tipInShot)).toBe(true)
    await page.mouse.move(700, 500, { steps: 3 })
    assert.equal(await tipOpen(), true, "the tooltip stays while the note is written")
    assert.deepEqual(await page.evaluate(() => window.heard), [], "the press is Drop's, not the page's")
    assert.equal(await note.evaluate((el) => el.getRootNode().activeElement === el), true)

    await page.keyboard.press("Escape")
    assert.equal(await tipOpen(), false, "the page hears the pointer leave once the note closes")
    await page.mouse.click(360, 220)
    assert.deepEqual(await page.evaluate(() => window.heard), ["pointerdown", "mousedown", "focus", "mouseup", "click"])
  }, 30_000)
}

test("a drag that ends over the docked note still picks its area", async () => {
  await using browser = await chromium.launch()
  const { page, ui } = await open(browser)
  await inject(page)
  await ui.getByRole("button", { name: /^Comments\b/ }).click()
  const note = ui.getByRole("textbox", { name: "Comment" })
  const at = await note.boundingBox()
  await page.mouse.move(120, 60)
  await page.mouse.down()
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 5 })
  await page.mouse.up()
  const area = await ui.locator(".box").boundingBox()
  assert.deepEqual([area.x, area.y], [120, 60])
  assert.equal(await note.isVisible(), true, "the note is still open for the area")
  assert.equal(await ui.locator(".draw").isHidden(), true)
}, 30_000)

for (const where of ["the page", "a web component"]) {
  test(`a click over a frame embedded in ${where} comments on it instead of reaching it`, async () => {
    await using browser = await chromium.launch()
    const { page, ui } = await open(browser, { wholePageComments: false })
    await page.evaluate((nested) => {
      const frame = document.createElement("iframe")
      frame.srcdoc = '<body onclick="parent.frameClicked = true">Embedded chart</body>'
      frame.style.cssText = "width:300px;height:200px;border:0"
      const embed = document.createElement("div")
      embed.id = "embed"
      embed.style.cssText = "position:absolute;left:300px;top:200px;width:300px;height:200px"
      if (nested) embed.attachShadow({ mode: "open" }).append(frame)
      else embed.append(frame)
      document.body.append(embed)
    }, where !== "the page")
    await inject(page)
    await ui.getByRole("button", { name: /^Comments\b/ }).click()
    await page.mouse.move(200, 150)
    await page.mouse.move(450, 300, { steps: 5 })
    await page.mouse.click(450, 300)
    await ui.getByRole("textbox", { name: "Comment" }).fill("Wrong axis")
    await ui.getByRole("button", { name: "Send" }).click()
    await expect.poll(async () => (await sent(page, "upload"))[0]?.data.selector).toMatch(/embed/)
    assert.equal(await page.evaluate(() => window.frameClicked), undefined)
  }, 30_000)
}
