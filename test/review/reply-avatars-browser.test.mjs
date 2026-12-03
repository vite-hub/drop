import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"

const SITE = "https://site.test"
const DROP = "https://drop.test"
const CORS = { "access-control-allow-origin": SITE, "access-control-allow-headers": "authorization, content-type" }
const PEOPLE = ["Ben Ortiz", "Cleo Park", "Dan Wu", "Eva Roy"].map((name) => ({ name }))
const MAX = { name: "Max", image: "https://avatars.example/max.png" }

const reply = (author, id) => ({ id: "m" + id, author, body: "Answer", images: [], createdAt: 0 })
const thread = (n, selector, replies) => ({
  n,
  body: "Note " + n,
  resolved: false,
  images: [],
  author: MAX,
  element: { selector, label: "button" },
  spot: { x: 100, y: 100 },
  createdAt: 0,
  replies,
})

// Three comments on three buttons far apart: none answered, answered by one person (twice), three people, and four.
const THREADS = [
  thread(1, "#a", []),
  thread(2, "#b", [reply(PEOPLE[0], 1), reply(PEOPLE[0], 2), reply(MAX, 3)]),
  thread(
    3,
    "#c",
    PEOPLE.slice(0, 3).map((person, index) => reply(person, 10 + index)),
  ),
  thread(
    4,
    "#d",
    PEOPLE.map((person, index) => reply(person, 20 + index)),
  ),
]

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
        body: `<!doctype html><body style="margin:0;font:14px sans-serif">
          <button id="a" style="position:absolute;left:100px;top:100px">A</button>
          <button id="b" style="position:absolute;left:400px;top:250px">B</button>
          <button id="c" style="position:absolute;left:700px;top:400px">C</button>
          <button id="d" style="position:absolute;left:250px;top:480px">D</button>
          <script src="${DROP}/review.js" defer></script></body>`,
      })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    return route.fulfill({ contentType: "application/json", headers: CORS, body: JSON.stringify({ threads: THREADS }) })
  })
  const page = await context.newPage()
  await page.goto(SITE + "/")
  const ui = page.locator("drop-review")
  await ui.locator(".pin:not([hidden])").nth(3).waitFor()
  return { page, ui }
}

test("a comment's pin shows who replied: nothing for none, one, three, and more than three", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser)
    await page.screenshot({ path: process.env.REPLY_SHOT || "/tmp/reply-avatars.png" })
    const pin = (n) => ui.locator(".pin:not([hidden])").nth(n - 1)
    assert.equal(await pin(1).locator(".chip").count(), 0, "an unanswered pin stays the author's face")
    assert.equal(await pin(1).getAttribute("aria-label"), "Comment #1 by Max")
    // The author's own reply does not count as an answer.
    assert.equal(await pin(2).locator(".chip").count(), 1)
    assert.match((await pin(2).getAttribute("aria-label")) ?? "", /answered by Ben Ortiz$/)
    assert.equal(await pin(3).locator(".chip").count(), 3)
    assert.equal(await pin(3).locator(".more").count(), 0)
    assert.equal(await pin(4).locator(".chip").count(), 2)
    assert.equal(await pin(4).locator(".more").textContent(), "+2")
    const box = await pin(4).boundingBox()
    assert.ok(box.height <= 28 && box.width < 80, "the stack stays pin-sized")
  } finally {
    await browser.close()
  }
})
