import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import { expect, test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"
import { pinAction } from "./pill-menu.mjs"

const SITE = "https://site.test"
const DROP = "https://drop.test"
const CORS = { "access-control-allow-origin": SITE, "access-control-allow-headers": "authorization, content-type" }
const viewer = readFileSync(new URL("../../app/components/viewer/ViewerSiteFrame.vue", import.meta.url), "utf8")
const framePolicy = viewer
  .match(/<iframe\b[^>]*>/)[0]
  .match(/\s(?:allow|sandbox)="[^"]*"/g)
  .join("")
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4z8AAQv8BD/kD/XJRmSAAAAAASUVORK5CYII=",
  "base64",
)
const THREAD = {
  n: 1,
  body: "Look",
  resolved: false,
  images: [{ id: "shot", filename: "Shot.png" }],
  author: { name: "Max", participant: "author" },
  element: { selector: "#a", label: "button" },
  spot: { x: 100, y: 100 },
  createdAt: 0,
  replies: [],
}

const FOLDER = {
  folder: { title: "Launch", open: "folder" },
  at: 1,
  items: [
    { title: "Previous", kind: "site", open: "prev" },
    { title: "Current", kind: "site", open: "current", pr: true, approved: false },
    { title: "Next", kind: "site", open: "next" },
  ],
  approval: null,
  canApprove: true,
}

async function open(
  browser,
  {
    folder = null,
    reducedMotion = "no-preference",
    framed = false,
    thread = THREAD,
    touch = false,
    direction = "ltr",
    largeShot = false,
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width: touch ? 320 : 900, height: 600 },
    reducedMotion,
    hasTouch: touch,
  })
  await context.addInitScript(
    ({ drop }) => {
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
    const url = new URL(route.request().url())
    if (url.origin === SITE)
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html dir="${direction}"><body style="margin:0"><button id="a" style="position:absolute;left:100px;top:100px">A</button>
          <script src="${DROP}/review.js" defer></script></body>`,
      })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/frame")
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><button>Focus Drop</button><br><iframe${framePolicy} src="${SITE}/" width="880" height="540"></iframe>`,
      })
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname === "/api/review/images/shot")
      return route.fulfill(
        largeShot
          ? {
              contentType: "image/svg+xml",
              headers: CORS,
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900"/>',
            }
          : { contentType: "image/png", headers: CORS, body: PNG },
      )
    if (url.pathname === "/review/open") return route.fulfill({ body: "Folder item" })
    return route.fulfill({
      contentType: "application/json",
      headers: CORS,
      body: JSON.stringify(
        url.pathname === "/api/review/folder"
          ? (folder ?? { folder: null })
          : url.pathname === "/api/review/approval"
            ? { approval: { by: "Ada", at: 0 } }
            : { threads: [thread] },
      ),
    })
  })
  const page = await context.newPage()
  await page.goto(framed ? DROP + "/frame" : SITE + "/")
  return { page, ui: (framed ? page.frameLocator("iframe") : page).locator("drop-review") }
}

const SCREENSHOT_THREAD = {
  ...THREAD,
  images: [],
  screenshot: "shot",
  box: { ox: 200, oy: 300, ow: 100, oh: 40 },
}

async function expectSelectionIn(view) {
  await expect
    .poll(() =>
      view.locator(".selection").evaluate((selection) => {
        const box = selection.getBoundingClientRect()
        const crop = selection.parentElement.parentElement
        const bounds = crop.getBoundingClientRect()
        return (
          box.left >= bounds.left &&
          box.top >= bounds.top &&
          box.right <= bounds.left + crop.clientWidth &&
          box.bottom <= bounds.top + crop.clientHeight
        )
      }),
    )
    .toBe(true)
}

test("an RTL page frames the screenshot selection in the thread and viewer", async () => {
  const browser = await chromium.launch()
  try {
    const { ui } = await open(browser, { direction: "rtl", largeShot: true, thread: SCREENSHOT_THREAD })
    await ui.locator(".pin:not([hidden])").first().click()
    await expectSelectionIn(ui.locator(".wide .crop"))
    await ui.getByRole("link", { name: "View full screenshot" }).click()
    const zoom = ui.locator(".zoom[open]")
    await expectSelectionIn(zoom.locator(".zoom-stage"))
    await zoom.getByRole("button", { name: "Fit", exact: true }).click()
    await zoom.getByRole("button", { name: "Selection", exact: true }).click()
    await expectSelectionIn(zoom.locator(".zoom-stage"))
  } finally {
    await browser.close()
  }
})

test("the thread reframes the screenshot selection when the viewport narrows", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser, { largeShot: true, thread: SCREENSHOT_THREAD })
    await ui.locator(".pin:not([hidden])").first().click()
    const crop = ui.locator(".wide .crop")
    await expectSelectionIn(crop)
    await page.setViewportSize({ width: 240, height: 600 })
    await expectSelectionIn(crop)
  } finally {
    await browser.close()
  }
})

test("a pinned screenshot copies as a PNG from the cross-origin site viewer", async () => {
  const browser = await chromium.launch({ channel: "chromium" })
  try {
    const { page, ui } = await open(browser, { framed: true, thread: { ...THREAD, images: [], screenshot: "shot" } })
    await ui.locator(".pin:not([hidden])").first().click()
    await ui.locator(".shot-card").hover()
    await ui.getByRole("button", { name: "Copy full screenshot" }).click()
    const toast = ui.getByText(/Full screenshot copied\.|Couldn’t copy the screenshot\./)
    await toast.waitFor()
    assert.equal(await toast.textContent(), "Full screenshot copied.")
    await page.context().grantPermissions(["clipboard-read"], { origin: DROP })
    await page.getByRole("button", { name: "Focus Drop" }).click()
    const dimensions = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read()
      const image = await createImageBitmap(await item.getType("image/png"))
      return [image.width, image.height]
    })
    assert.deepEqual(dimensions, [2, 1])
  } finally {
    await browser.close()
  }
})

test("a marked screenshot fits on touch and a blocked copy preserves the draft", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser, { touch: true, largeShot: true, thread: SCREENSHOT_THREAD })
    await page.context().grantPermissions([], { origin: SITE })
    await ui.locator(".pin:not([hidden])").first().tap()
    const reply = ui.getByRole("textbox", { name: "Reply" })
    await reply.fill("Still working")
    await ui.locator(".wide[href]").waitFor()
    const copyLink = ui.getByRole("button", { name: "Copy comment link" })
    assert.ok(await copyLink.isVisible())
    const viewport = page.viewportSize()
    for (const button of [copyLink, ui.getByRole("button", { name: "Copy full screenshot" })]) {
      const bounds = await button.boundingBox()
      assert.ok(
        bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width,
        `${button} should stay inside the touch viewport: ${JSON.stringify(bounds)}`,
      )
    }
    const position = await ui.locator(".thread").boundingBox()
    await ui.getByRole("link", { name: "View full screenshot" }).tap()
    const zoom = ui.locator(".zoom[open]")
    const close = zoom.getByRole("button", { name: "Close image" })
    await expectSelectionIn(zoom.locator(".zoom-stage"))
    const targets = [close, zoom.locator(".zoom-stage"), ...(await zoom.locator(".zoom-controls > *").all())]
    for (const target of targets) {
      const bounds = await target.boundingBox()
      assert.ok(
        bounds &&
          bounds.x >= 0 &&
          bounds.y >= 0 &&
          bounds.x + bounds.width <= viewport.width &&
          bounds.y + bounds.height <= viewport.height,
        `${target} should be entirely within the touch viewport: ${JSON.stringify(bounds)}`,
      )
    }
    await zoom.getByRole("button", { name: "Copy full screenshot" }).tap()
    await zoom.getByText(/Couldn’t copy the screenshot/).waitFor()
    assert.equal(await ui.getByText("Full screenshot copied.").count(), 0)
    await close.tap()
    await zoom.waitFor({ state: "hidden" })
    assert.equal(await reply.inputValue(), "Still working")
    assert.deepEqual(await ui.locator(".thread").boundingBox(), position)
  } finally {
    await browser.close()
  }
})

test("a picture in a message and one in the reply box zoom in place, and closing the zoom keeps the thread open", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await ui.locator(".pin:not([hidden])").first().click()
    const thread = ui.locator(".thread:not([hidden])")
    const shot = thread.locator(".shots a")
    await shot.locator("img[src^='blob:']").waitFor()
    await shot.click()
    const zoom = ui.locator(".zoom")
    await ui.locator(".zoom[open]").waitFor()
    assert.equal(await zoom.locator(".zoom-head span").textContent(), "Shot.png")
    assert.equal(page.context().pages().length, 1, "the picture does not open a tab")
    await page.keyboard.press("Escape")
    await ui.locator(".zoom[open]").waitFor({ state: "detached" })
    assert.equal(await thread.count(), 1, "Escape closes the zoom, not the thread")

    await thread
      .locator(".reply input[type=file]")
      .setInputFiles({ name: "Mine.png", mimeType: "image/png", buffer: PNG })
    await thread.getByRole("button", { name: "View Mine.png" }).click()
    await ui.locator(".zoom[open]").waitFor()
    assert.equal(await zoom.locator(".zoom-head span").textContent(), "Mine.png")
    await zoom.click()
    await ui.locator(".zoom[open]").waitFor({ state: "detached" })
    assert.equal(await thread.locator(".reply .file").count(), 1, "the picture stays in the box")
  } finally {
    await browser.close()
  }
})

test("the zoom fits the entire portrait attachment at its original aspect ratio", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser, { reducedMotion: "reduce" })
    await ui.locator(".pin:not([hidden])").first().click()
    const thread = ui.locator(".thread:not([hidden])")
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas")
      canvas.width = 1200
      canvas.height = 2400
      return canvas.toDataURL("image/png").split(",")[1]
    })
    await thread.locator(".reply input[type=file]").setInputFiles({
      name: "Portrait.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    })
    await thread.getByRole("button", { name: "View Portrait.png" }).click()
    const image = ui.locator(".zoom[open] img")
    await image.evaluate((img) => img.decode())
    const imageBox = await image.boundingBox()
    const stageBox = await ui.locator(".zoom-stage").boundingBox()
    assert.ok(imageBox.y >= stageBox.y && imageBox.y + imageBox.height <= stageBox.y + stageBox.height)
    assert.ok(imageBox.x >= stageBox.x && imageBox.x + imageBox.width <= stageBox.x + stageBox.width)
    assert.ok(Math.abs(imageBox.width / imageBox.height - 0.5) < 0.001)
  } finally {
    await browser.close()
  }
})

test("folder shortcuts are inactive during zoom and work again after Escape", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser, { folder: FOLDER })
    const approve = ui.locator("[data-action=approve]")
    await approve.waitFor()
    await pinAction(ui, "folder")
    await ui.locator(".pin:not([hidden])").first().click()
    const thread = ui.locator(".thread:not([hidden])")
    await thread.locator(".shots a img[src^='blob:']").click()
    const zoom = ui.locator(".zoom[open]")
    await zoom.waitFor()
    await page.keyboard.press("a")
    assert.equal(await approve.getAttribute("aria-pressed"), "false")
    for (const key of ["[", "l", "j", "k"]) await page.keyboard.press(key)
    assert.equal(await ui.locator("#folder-items").isVisible(), false)
    assert.equal(page.url(), SITE + "/")
    assert.equal(page.context().pages().length, 1, "the copy shortcut does not open a window")
    await page.keyboard.press("Escape")
    await zoom.waitFor({ state: "detached" })
    assert.equal(await thread.count(), 1)

    const approved = page.waitForResponse(
      (response) => response.url().endsWith("/api/review/approval") && response.ok(),
    )
    await page.keyboard.press("a")
    assert.deepEqual((await approved).request().postDataJSON(), { approved: true })
    await expect.poll(() => approve.getAttribute("title")).toBe("Approved by Ada · undo (A)")
    await page.keyboard.press("j")
    await page.waitForURL(DROP + "/review/open#doc=next")
  } finally {
    await browser.close()
  }
})
