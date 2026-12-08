import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"

const SITE = "https://site.test"
const DROP = "https://drop.test"
const CORS = { "access-control-allow-origin": SITE, "access-control-allow-headers": "authorization, content-type" }
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwyBDABH4gf5xxVeVQAAAABJRU5ErkJggg==",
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

async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 } })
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
        body: `<!doctype html><body style="margin:0"><button id="a" style="position:absolute;left:100px;top:100px">A</button>
          <script src="${DROP}/review.js" defer></script></body>`,
      })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname === "/api/review/images/shot")
      return route.fulfill({ contentType: "image/png", headers: CORS, body: PNG })
    return route.fulfill({
      contentType: "application/json",
      headers: CORS,
      body: JSON.stringify({ threads: [THREAD] }),
    })
  })
  const page = await context.newPage()
  await page.goto(SITE + "/")
  return { page, ui: page.locator("drop-review") }
}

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
