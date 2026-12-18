import assert from "node:assert/strict"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"
import { pickFromMenu } from "./pill-menu.mjs"

const SITE = "https://site.test"
const DROP = "https://drop.test"
const CORS = { "access-control-allow-origin": SITE, "access-control-allow-headers": "authorization, content-type" }
const PEOPLE = ["Ben Ortiz", "Cleo Park", "Dan Wu", "Eva Roy"].map((name) => ({ name, participant: name }))
const MAX = { name: "Max", image: "https://avatars.example/max.png", participant: "author" }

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

async function open(browser, { threads = () => THREADS, near = false, avatars, drop } = {}) {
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
          <button id="b" style="position:absolute;left:${near ? 133 : 400}px;top:${near ? 100 : 250}px">B</button>
          <button id="c" style="position:absolute;left:700px;top:400px">C</button>
          <button id="d" style="position:absolute;left:250px;top:480px">D</button>
          <script src="${DROP}/review.js" defer></script></body>`,
      })
    if (url.origin !== DROP) return avatars && url.hostname === "avatars.example" ? avatars(route) : route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (drop && url.pathname.startsWith("/agents/")) return drop(route)
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    return route.fulfill({
      contentType: "application/json",
      headers: CORS,
      body: JSON.stringify({ threads: threads() }),
    })
  })
  const page = await context.newPage()
  await page.goto(SITE + "/")
  const ui = page.locator("drop-review")
  return { page, ui }
}

test("a comment's pin shows who replied: nothing for none, one, three, and more than three", async () => {
  const browser = await chromium.launch()
  try {
    const { ui } = await open(browser)
    const pin = (n) => ui.locator(".pin:not([hidden])").nth(n - 1)
    await pin(4).waitFor()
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

test("All comments shows each other replier once and counts every reply", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser, {
      threads: () => [...THREADS.slice(0, 3), { ...THREADS[3], resolved: true }],
    })
    await page.setViewportSize({ width: 320, height: 600 })
    await pickFromMenu(ui, "list")
    const row = (n) => ui.locator(`.list .row-item[data-n="${n}"]`)
    await row(1).waitFor()
    assert.equal(await row(1).locator(".repliers").count(), 0)
    assert.deepEqual(await row(2).getByRole("img", { name: "Replies from Ben Ortiz", exact: true }).allTextContents(), [
      "BO",
    ])
    assert.equal(await row(2).getByTitle("3 replies").textContent(), "3")
    assert.equal(await row(3).locator(".chip").count(), 3)
    await ui.locator(".list .history").click()
    assert.equal(await row(4).locator(".chip").count(), 3)
    assert.equal(await row(4).getByTitle("4 replies").textContent(), "4")
    assert.equal(await row(4).locator(".more").count(), 0)
    assert.equal(
      await row(4).locator(".repliers").getAttribute("title"),
      "Replies from Ben Ortiz, Cleo Park, Dan Wu, Eva Roy",
    )
    assert.ok(await row(4).locator("b").isVisible())
    assert.ok(
      await row(4)
        .locator(".meta")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
    await row(2).locator(".chip").click()
    await ui.locator(".thread").getByText("Note 2", { exact: true }).waitFor()
  } finally {
    await browser.close()
  }
})

// An agent replying through the author's account comes with its own participant, its name and its logo's path on Drop.
test("a pin shows an agent that replied through the author's account, once, with its logo, and not the author's own reply", async () => {
  const browser = await chromium.launch()
  try {
    const claude = { name: "Claude (Max)", image: "/agents/claude.svg", participant: "claude", agent: "Claude" }
    const logos = []
    const { ui } = await open(browser, {
      threads: () => [
        thread(1, "#a", [reply(claude, 1)]),
        thread(2, "#b", [reply(claude, 2), reply(claude, 3)]),
        thread(3, "#c", [reply(MAX, 4)]),
      ],
      avatars: (route) => route.abort(),
      drop: async (route) => {
        logos.push(route.request().url())
        await route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        })
      },
    })
    const pin = (n) => ui.locator(".pin:not([hidden])").nth(n - 1)
    await pin(3).waitFor()
    for (const n of [1, 2]) {
      assert.equal(await pin(n).locator(".chip").count(), 1)
      assert.match((await pin(n).getAttribute("aria-label")) ?? "", /answered by Claude$/)
      await pin(n).locator(".chip img").waitFor()
    }
    assert.ok(logos.every((url) => url === DROP + "/agents/claude.svg") && logos.length > 0)
    assert.equal(await pin(3).locator(".chip").count(), 0, "the author's own reply is not an answer")
    await pickFromMenu(ui, "list")
    const rows = ui.locator(".list .row-item")
    await rows.nth(1).waitFor()
    assert.equal(await rows.nth(1).getByRole("img", { name: "Replies from Claude", exact: true }).count(), 1)
    await rows.nth(1).locator(".chip img").waitFor()
    assert.equal(await rows.nth(1).getByTitle("2 replies").locator("svg").count(), 0)
    assert.equal(await rows.nth(2).locator(".repliers").count(), 0)
    const count = rows.nth(2).getByTitle("1 reply")
    assert.equal(await count.textContent(), "1")
    assert.ok(await count.locator("svg").isVisible())
    const name = await rows.nth(2).locator("b").boundingBox()
    const time = await rows.nth(2).locator("time").boundingBox()
    assert.ok(time.x - (name.x + name.width) < (await count.boundingBox()).x - (time.x + time.width))
  } finally {
    await browser.close()
  }
})

test("malformed profile images fall back to initials without breaking site pins or threads", async () => {
  const browser = await chromium.launch()
  try {
    const opener = { ...MAX, image: "https://" }
    const replier = { ...PEOPLE[0], image: "https://" }
    const { ui } = await open(browser, {
      threads: () => [
        { ...thread(1, "#a", []), author: opener },
        { ...thread(2, "#b", [reply(replier, 1)]), author: opener },
        thread(3, "#c", []),
      ],
    })
    const pins = ui.locator(".pin:not([hidden])")
    await pins.nth(2).waitFor()
    assert.equal(await pins.nth(0).textContent(), "M")
    assert.equal(await pins.nth(1).locator(".chip").textContent(), "BO")
    await pins.nth(1).click()
    const panel = ui.locator(".thread:not([hidden])")
    await panel.getByText("Answer", { exact: true }).waitFor()
    assert.deepEqual(await panel.locator(".avatar").allTextContents(), ["M", "BO"])
  } finally {
    await browser.close()
  }
})

test("same-name repliers stay distinct and a late author photo cannot replace their faces", async () => {
  const browser = await chromium.launch()
  let releasePhoto
  const photo = new Promise((resolve) => {
    releasePhoto = resolve
  })
  try {
    let replies = []
    const { page, ui } = await open(browser, {
      threads: () => [thread(1, "#a", replies)],
      avatars: async (route) => {
        await photo
        await route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        })
      },
    })
    const pin = ui.locator(".pin:not([hidden])")
    await pin.waitFor()
    const first = { name: "Max", participant: "first" },
      second = { name: "Max", participant: "second" }
    replies = [reply(first, 1), reply(first, 2), reply(second, 3), reply(MAX, 4)]
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await pin.locator(".chip").nth(1).waitFor()
    assert.equal(await pin.locator(".chip").count(), 2)
    assert.match(await pin.getAttribute("aria-label"), /answered by Max, Max$/)
    const loaded = page.waitForEvent("requestfinished", (request) => request.url() === MAX.image)
    releasePhoto()
    await loaded
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await pin.locator(".chip").count(), 2)
  } finally {
    releasePhoto()
    await browser.close()
  }
})

test("a wide stack groups with a nearby pin and both threads open by pointer", async () => {
  const browser = await chromium.launch()
  try {
    const { page, ui } = await open(browser, {
      near: true,
      threads: () => [
        thread(
          1,
          "#a",
          PEOPLE.map((person, index) => reply(person, index)),
        ),
        thread(2, "#b", []),
      ],
    })
    const group = ui.getByRole("button", { name: "2 comments here", exact: true })
    await group.click()
    for (const number of [1, 2]) {
      if (number === 2) await group.click()
      await ui
        .locator(".list .row-item")
        .filter({ hasText: `Note ${number}` })
        .click()
      await ui.locator(".thread:not([hidden])").getByText(`Note ${number}`, { exact: true }).waitFor()
      await page.mouse.click(10, 10)
      assert.ok(await ui.locator(".thread").isHidden())
    }
  } finally {
    await browser.close()
  }
})

test("a web address in a message is a link that opens in a new tab", async () => {
  const browser = await chromium.launch()
  try {
    const filed = { ...reply(PEOPLE[0], 1), body: "Filed as ticket 12: https://tickets.example/12. Thanks <b>" }
    const { ui } = await open(browser, { threads: () => [thread(1, "#a", [filed])] })
    await ui.locator(".pin:not([hidden])").click()
    const text = ui.locator(".thread:not([hidden]) .text").nth(1)
    const link = text.getByRole("link", { name: "https://tickets.example/12", exact: true })
    assert.equal(await link.getAttribute("href"), "https://tickets.example/12")
    assert.equal(await link.getAttribute("target"), "_blank")
    assert.equal(await text.textContent(), filed.body)
    assert.equal(await text.locator("b").count(), 0)
  } finally {
    await browser.close()
  }
})
