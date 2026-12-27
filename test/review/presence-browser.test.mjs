import assert from "node:assert/strict"
import { chromium } from "playwright"
import { expect, test } from "vite-plus/test"
import { REVIEW_SCRIPT } from "../../shared/review-script.ts"
import { pickFromMenu } from "./pill-menu.mjs"

const SITE = "https://site.test"
const DROP = "https://drop.test"
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }

// A stand-in for the presence client Drop serves at /review-presence.js: the reviewer is Ada (client 1), and the test
// adds the others through window.__presence, as their awareness would arrive.
const CLIENT = `export function connectRealtimeRoom(definition, room, options) {
  const listeners = new Set(), notices = new Set(), others = new Map(), local = {}, updates = [];
  let status = "connected";
  const me = { id: "ada", name: "Ada", color: "#2563EB", clientId: 1 };
  const emit = () => listeners.forEach((listener) => listener());
  window.__presence = {
    definition, room, options, local, updates,
    set(clientId, person, state) { others.set(clientId, { person: { ...person, clientId }, state }); emit(); },
    leave(clientId) { others.delete(clientId); emit(); },
    notice(body) { notices.forEach((listener) => listener(body)); },
    disconnect() { status = "disconnected"; emit(); },
  };
  return {
    clientId: 1,
    people: () => [me, ...[...others.values()].map((other) => other.person)],
    states: () => new Map([...others].map(([id, other]) => [id, other.state])),
    status: () => status,
    setLocal(field, value) { if (value === null) delete local[field]; else local[field] = value; updates.push({ ...local }); },
    onUpdate(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    onNotice(listener) { notices.add(listener); return () => notices.delete(listener); },
    destroy() { window.__presence.destroyed = true; },
  };
}`

async function open(browser, { presence = true, ticketLife = 3600_000 } = {}) {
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
  const seen = { threads: 0, primary: 0, client: 0, tickets: [] }
  await context.route("**/*", (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === SITE)
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><body style="margin:0"><h1 style="margin:200px 100px;width:400px;height:100px">Pro</h1><script src="${DROP}/review.js"></script>`,
      })
    if (url.origin !== DROP) return route.abort()
    if (url.pathname === "/review.js") return route.fulfill({ contentType: "text/javascript", body: REVIEW_SCRIPT })
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname === "/review-presence.js" && url.searchParams.get("v") === "3") {
      seen.client++
      return route.fulfill({ contentType: "text/javascript", headers: CORS, body: CLIENT })
    }
    if (url.pathname === "/api/review/presence") {
      seen.tickets.push(request.headers().authorization)
      return presence
        ? route.fulfill({
            contentType: "application/json",
            headers: CORS,
            body: JSON.stringify({
              room: "r0",
              ticket: "tk",
              you: { id: "ada", name: "Ada" },
              expiresAt: Date.now() + ticketLife,
            }),
          })
        : route.fulfill({
            status: 404,
            contentType: "application/json",
            headers: CORS,
            body: JSON.stringify({ message: "Only people the review is shared with see who else is here." }),
          })
    }
    if (url.pathname === "/api/review/comments/refresh" && request.method() === "POST") seen.primary++
    seen.threads++
    return route.fulfill({ contentType: "application/json", headers: CORS, body: JSON.stringify({ threads: [] }) })
  })
  const page = await context.newPage()
  await page.goto(SITE + "/")
  await page.locator("drop-review drop-review-pill button.mark").waitFor()
  return { context, page, seen, people: page.locator("drop-review [data-act=people]") }
}

const BEN = { id: "ben", name: "Ben", color: "#E11D48" }

test("review.js loads the first comment from its only other reviewer", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { context, page, seen, people } = await open(browser)
  await page.waitForFunction(() => window.__presence)
  await page.evaluate((ben) => window.__presence.set(2, ben, { active: true, at: "https://site.test/" }), BEN)
  await people.waitFor({ state: "visible" })
  const before = seen.threads
  await page.evaluate(
    (ben) => window.__presence.set(2, ben, { active: true, at: "https://site.test/", comments: "first" }),
    BEN,
  )
  for (let tries = 0; seen.threads === before && tries < 20; tries++) await page.waitForTimeout(50)
  assert.ok(seen.threads > before, "the first comment loads this page's threads immediately")

  // Further awareness updates with the same notification do not load the threads again.
  const after = seen.threads
  await page.evaluate(
    (ben) => window.__presence.set(2, ben, { active: false, at: "https://site.test/", comments: "first" }),
    BEN,
  )
  await page.waitForTimeout(100)
  assert.equal(seen.threads, after)
  await context.close()
})

test(
  "review.js loads the threads again when Drop's server says the comments changed",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const { context, page, seen } = await open(browser)
    await page.waitForFunction(() => window.__presence)
    const before = seen.primary
    await page.evaluate(() => window.__presence.notice({ type: "comments" }))
    for (let tries = 0; seen.primary === before && tries < 20; tries++) await page.waitForTimeout(50)
    assert.ok(seen.primary > before, "an agent's resolve starts a fresh read on the primary without a reload")
    await context.close()
  },
)

test(
  "a site's popover stays open while commenting with presence, and its saved comment stays reachable",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const { context, page } = await open(browser)
    await page.waitForFunction(() => window.__presence)
    const saved = []
    let unread = false
    let newPage = false
    const unseen = () => {
      const messages = [unread && "reply", newPage && "page"].filter(Boolean)
      return messages.length ? { count: messages.length, messages } : null
    }
    await page.route(DROP + "/api/review/seen", async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
      const { messages } = route.request().postDataJSON()
      if (messages.includes("reply")) unread = false
      if (messages.includes("page")) newPage = false
      return route.fulfill({ headers: CORS, json: { unseen: unseen() } })
    })
    await page.route(
      (url) => url.origin === DROP && url.pathname.startsWith("/api/review/comments"),
      async (route) => {
        const request = route.request()
        if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS })
        let body = { threads: saved, unseen: unseen() }
        if (request.method() === "POST" && !request.url().includes("/refresh")) {
          const form = await new Response(request.postDataBuffer(), {
            headers: { "content-type": request.headers()["content-type"] },
          }).formData()
          const data = JSON.parse(form.get("data"))
          saved.push({
            n: 1,
            messageId: "root",
            body: data.body,
            element: { selector: data.selector, label: data.label },
            spot: data.spot,
            author: { name: "Ada" },
            resolved: false,
            replies: [],
            images: [],
            createdAt: Date.now(),
          })
          body = { n: 1, thread: saved[0] }
        }
        return route.fulfill({ contentType: "application/json", headers: CORS, body: JSON.stringify(body) })
      },
    )
    await page.evaluate(() => {
      // A page-owned menu, dismissed by a click outside it, like a portal-mounted application popover.
      document.body.insertAdjacentHTML(
        "beforeend",
        `<button id="details-trigger">Details</button>
        <div id="details" hidden style="position:fixed;left:100px;top:100px;background:white;padding:20px">
          <p id="detail-note">The details in this popover.</p>
        </div>`,
      )
      const trigger = document.getElementById("details-trigger"),
        details = document.getElementById("details")
      trigger.addEventListener("click", () => {
        details.hidden = false
      })
      document.addEventListener("click", (event) => {
        if (!details.contains(event.target) && event.target !== trigger) details.hidden = true
      })
    })
    await page.locator("#details-trigger").click()
    const ui = page.locator("drop-review")
    await ui.getByRole("button", { name: /^Comments\b/ }).click()
    assert.equal(await page.locator("#details").isVisible(), true)
    const box = await page.locator("#detail-note").boundingBox()
    await page.mouse.click(box.x + 20, box.y + 10)
    await ui.getByRole("textbox", { name: "Comment", exact: true }).fill("Keep these details")
    const typing = await page.evaluate(() => window.__presence.local.typing)
    assert.equal(typing.spot.selector, "#detail-note")
    assert.equal(
      JSON.stringify(await page.evaluate(() => window.__presence.updates)).includes("Keep these details"),
      false,
    )
    assert.equal(await page.locator("#details").isVisible(), true)
    await ui.getByRole("button", { name: "Send", exact: true }).click()
    await ui.getByRole("button", { name: "Comment #1 by Ada", exact: true }).waitFor()
    assert.equal(
      typeof (await page.evaluate(() => window.__presence.local.comments)),
      "string",
      "saving the comment from the POST response still notifies other reviewers",
    )
    assert.equal(await page.evaluate(() => window.__presence.local.typing), undefined)
    assert.equal(saved[0].element.selector, "#detail-note")
    const agent = { type: "watch", owner: "Ada", via: "Executor", name: "Codex", image: "/agents/codex.svg" }
    await page.evaluate((agent) => window.__presence.notice(agent), agent)
    const watcher = ui.locator(".people .face.agent")
    assert.match(await watcher.getAttribute("title"), /Codex.*Executor.*Ada.*Watching/)
    assert.equal(await ui.locator(".pin .drop-dots").count(), 0)
    await page.evaluate((agent) => window.__presence.notice({ ...agent, working: { thread: 1, last: "root" } }), agent)
    await ui.locator(".pin .drop-dots").waitFor()
    const cursorToggle = ui.locator("[data-act=people]")
    const cursors = await cursorToggle.getAttribute("aria-pressed")
    await cursorToggle.focus()
    await page.keyboard.press("Tab")
    const working = ui.getByRole("button", { name: /Codex.*Working.*Open comment #1/ })
    await working.and(ui.locator(":focus")).waitFor()
    await page.keyboard.press("Enter")
    await ui.locator(".thread .drop-activity").waitFor()
    assert.equal(await cursorToggle.getAttribute("aria-pressed"), cursors)
    assert.equal(await ui.locator(".thread .drop-activity").textContent(), "Working")
    await ui.locator(".reply textarea").fill("draft reply")
    assert.deepEqual(await page.evaluate(() => window.__presence.local.typing), { thread: 1 })
    await ui.locator(".reply textarea").fill("")
    assert.equal(await page.evaluate(() => window.__presence.local.typing), undefined)
    await page.keyboard.press("Escape")
    saved[0].replies.push({
      id: "reply",
      body: "Done",
      images: [],
      author: { name: "Ada", agent: "Codex", participant: "codex" },
      createdAt: Date.now(),
    })
    saved.push({ ...saved[0], n: 2, messageId: "page", element: null, body: "Check the page", replies: [] })
    unread = true
    newPage = true
    await page.evaluate(() => window.__presence.notice({ type: "comments" }))
    await ui.locator(".pin .drop-unread").waitFor()
    assert.equal(await ui.locator(".pin .drop-dots").count(), 0)
    await Promise.all([
      page.waitForResponse(
        (response) => response.url().endsWith("/api/review/seen") && response.request().method() === "POST",
      ),
      pickFromMenu(ui, "list"),
    ])
    assert.equal(unread, true, "the list previews the root but not the unread reply")
    assert.equal(newPage, false, "the visible comment has been seen")
    await ui.getByRole("button", { name: /New comment.*Check the page/ }).waitFor()
    const row = ui.getByRole("button", { name: /1 reply.*Keep these details/ })
    await row.locator(".drop-unread").waitFor()
    await row.click()
    await ui.locator(".pin .drop-unread").waitFor({ state: "detached" })
    assert.equal(unread, false)
    await page.keyboard.press("Escape")
    await ui.locator(".list").waitFor()
    assert.equal(await row.locator(".drop-unread").count(), 0)
    assert.equal(await page.locator("#details").isVisible(), true)
    // Close it through the page's own outside-click handler, then reach the comment through the review's list.
    await page.locator("h1").click()
    assert.equal(await page.locator("#details").isVisible(), false)
    await pickFromMenu(ui, "list")
    assert.equal(await ui.locator(".row-item .drop-unread").count(), 0)
    assert.ok(await ui.getByRole("img", { name: "Replies from Codex" }).isVisible())
    await page.evaluate(
      (ben) => window.__presence.set(2, ben, { active: true, at: "https://site.test/", typing: { thread: 1 } }),
      BEN,
    )
    await ui.locator(".row-item").getByText("Typing").waitFor()
    assert.equal(await ui.locator(".row-item .repliers").count(), 0)
    await ui.locator(".row-item").filter({ hasText: "Keep these details" }).click()
    assert.equal(await ui.locator(".thread").getByText("Keep these details", { exact: true }).isVisible(), true)
    await context.close()
  },
)

test("review.js shows who else is on the review and their cursors on this page", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { context, page, seen, people } = await open(browser)
  await page.waitForFunction(() => window.__presence)
  const joined = await page.evaluate(() => {
    const { definition, room, options, local } = window.__presence
    return { definition, room, options, local }
  })
  assert.equal(joined.definition, "presence")
  assert.equal(joined.room, "r0")
  assert.deepEqual(joined.options, { origin: DROP, params: { ticket: "tk" }, identity: { id: "ada", name: "Ada" } })
  assert.deepEqual(joined.local, { active: true, at: SITE + "/" })
  assert.deepEqual(seen.tickets, ["Bearer t"], "the ticket is asked for with the review token")
  assert.equal(await people.isHidden(), true, "nobody else here: no faces")

  // Ada's own other tab, in Drop, is no one else.
  await page.evaluate(() =>
    window.__presence.set(3, { id: "ada", name: "Ada", color: "#2563EB" }, { active: true, at: null }),
  )
  await page.waitForTimeout(50)
  assert.equal(await people.isHidden(), true, "Ada's other tab shows no face")

  // Ben comes, pointing at the middle of the heading.
  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: "https://site.test/",
        cursor: { selector: "body > h1", x: 500, y: 500 },
      }),
    BEN,
  )
  await people.waitFor()
  assert.equal(await people.getAttribute("aria-label"), "Here now: Ben. Hide cursors")
  assert.equal(await people.getAttribute("aria-pressed"), "true")
  const cursor = page.locator("drop-review .pc")
  await cursor.waitFor()
  assert.equal(await cursor.textContent(), "Ben")
  await expect
    .poll(async () => {
      const at = await cursor.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform))
      return Math.max(Math.abs(at.m41 - 300), Math.abs(at.m42 - 250))
    }, "cursor at the heading's middle")
    .toBeLessThan(2)
  assert.equal(await cursor.evaluate((node) => getComputedStyle(node).pointerEvents), "none")

  // Ada's pointer goes up as the element under it and the spot inside it.
  await page.mouse.move(150, 225)
  await page.waitForFunction(() => window.__presence.local.cursor)
  assert.deepEqual(await page.evaluate(() => window.__presence.local.cursor), {
    selector: "body > h1",
    x: 125,
    y: 250,
  })

  await page.evaluate((ben) => window.__presence.set(2, ben, { active: true, at: "https://site.test/other" }), BEN)
  assert.equal(await people.isVisible(), true)
  assert.equal(await page.evaluate(() => window.__presence.local.cursor), undefined)
  await page.mouse.move(160, 225)
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(() => window.__presence.local.cursor), undefined)

  // Ben's tab goes idle: he leaves the faces instead of staying there grayed out.
  await page.evaluate((ben) => window.__presence.set(2, ben, { active: false, at: "https://site.test/" }), BEN)
  await people.waitFor({ state: "hidden" })

  // Pressing the faces hides the cursors, and the browser remembers.
  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: "https://site.test/",
        cursor: { selector: "body > h1", x: 0, y: 0 },
      }),
    BEN,
  )
  await cursor.waitFor()
  await people.waitFor()
  await people.click()
  assert.equal(await people.getAttribute("aria-pressed"), "false")
  assert.equal(await cursor.count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem("drop-review-cursors")), "off")
  await people.click()
  await cursor.waitFor()

  // A reviewer on an older client can still send text. Never display it.
  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: "https://site.test/",
        cursor: { selector: "body > h1", x: 1000, y: 1000 },
        typing: { text: "Too quiet,\nmake it bigger", spot: { selector: "body > h1", x: 500, y: 500 } },
      }),
    BEN,
  )
  const words = page.locator("drop-review .pc.typing")
  await words.waitFor()
  assert.match(await words.textContent(), /Typing/)
  assert.equal(await words.locator(".drop-dots i").count(), 3)
  assert.doesNotMatch(await words.textContent(), /Too quiet/)
  await page.waitForTimeout(150)
  const writing = await cursor.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform))
  assert.ok(Math.abs(writing.m41 - 300) < 2 && Math.abs(writing.m42 - 250) < 2, "the cursor sits on the comment's spot")
  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: "https://site.test/",
        cursor: { selector: "body > h1", x: 0, y: 0 },
        typing: null,
      }),
    BEN,
  )
  await words.waitFor({ state: "hidden" })

  // A cursor on another page of the site doesn't show here.
  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: "https://site.test/other",
        cursor: { selector: "body > h1", x: 0, y: 0 },
      }),
    BEN,
  )
  await page.waitForFunction(() => !document.querySelector("drop-review").shadowRoot.querySelector(".pc"))

  // Someone writes a comment, here or in Drop: the page's threads load at once.
  const before = seen.threads
  await page.evaluate(
    (ben) => window.__presence.set(2, ben, { active: true, at: "https://site.test/", comments: "a" }),
    BEN,
  )
  for (let tries = 0; seen.threads === before && tries < 20; tries++) await page.waitForTimeout(50)
  assert.ok(seen.threads > before, "a comment elsewhere loads this page's threads")
  const afterFirst = seen.threads
  await page.evaluate(
    (ben) => window.__presence.set(2, ben, { active: true, at: "https://site.test/", comments: "b" }),
    BEN,
  )
  for (let tries = 0; seen.threads === afterFirst && tries < 20; tries++) await page.waitForTimeout(50)
  assert.ok(seen.threads > afterFirst, "a new comment elsewhere loads this page's threads")

  // Ben leaves: no faces.
  await page.evaluate(() => window.__presence.leave(2))
  await people.waitFor({ state: "hidden" })
  await context.close()
})

test("a reviewer the review isn't shared with comments without presence, and never loads its client", async () => {
  await using browser = await chromium.launch()
  const { context, page, seen, people } = await open(browser, { presence: false })
  await page.waitForTimeout(500)
  assert.equal(seen.tickets.length, 1)
  assert.equal(seen.client, 0)
  assert.equal(await people.isHidden(), true)
  assert.equal(await page.evaluate(() => window.__presence), undefined)
  await context.close()
})

test("review.js shares the reviewer's selection and tints the others'", { timeout: 30_000 }, async () => {
  await using browser = await chromium.launch()
  const { context, page } = await open(browser)
  await page.waitForFunction(() => window.__presence)
  await page.evaluate(() => {
    const text = document.querySelector("h1").firstChild
    getSelection().setBaseAndExtent(text, 0, text, 2)
  })
  await page.waitForFunction(() => window.__presence.local.selection)
  assert.deepEqual(await page.evaluate(() => window.__presence.local.selection), {
    selector: "body > h1",
    start: 0,
    end: 2,
  })
  await page.evaluate(() => getSelection().removeAllRanges())
  await page.waitForFunction(() => !window.__presence.local.selection)

  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: "https://site.test/",
        selection: { selector: "body > h1", start: 1, end: 3 },
      }),
    BEN,
  )
  const tint = page.locator("drop-review .ps i")
  await tint.waitFor({ state: "attached" })
  assert.equal(await tint.count(), 1)
  const box = await tint.boundingBox()
  assert.ok(box.x > 100 && box.y >= 200 && box.width > 5, `the tint sits on the heading, got ${JSON.stringify(box)}`)
  await page.evaluate(() => {
    const heading = document.querySelector("h1")
    const renewed = heading.cloneNode(true)
    renewed.style.marginLeft = "200px"
    heading.replaceWith(renewed)
  })
  await page.waitForFunction(
    () => document.querySelector("drop-review").shadowRoot.querySelector(".ps i")?.getBoundingClientRect().left > 200,
  )
  assert.ok(Math.abs((await tint.boundingBox()).x - box.x - 100) < 1)
  await context.close()
})

test(
  "review.js clears outgoing selections before navigating and does not restore them on rejoin",
  { timeout: 30_000 },
  async () => {
    await using browser = await chromium.launch()
    const { context, page } = await open(browser, { ticketLife: 30_000 })
    await page.waitForFunction(() => window.__presence)
    await page.evaluate(() => {
      const text = document.querySelector("h1").firstChild
      getSelection().setBaseAndExtent(text, 0, text, 2)
    })
    await page.waitForFunction(() => window.__presence.local.selection)
    await page.evaluate(async () => {
      const text = document.querySelector("h1").firstChild
      const changed = new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }))
      getSelection().setBaseAndExtent(text, 1, text, 3)
      await changed
      history.pushState({}, "", "/next")
    })
    await page.waitForFunction(() => window.__presence.local.at.endsWith("/next"))
    await page.waitForTimeout(250)
    const updates = await page.evaluate(() => window.__presence.updates)
    assert.ok(updates.every((update) => !update.at?.endsWith("/next") || !update.selection))
    await page.evaluate(() => window.__presence.disconnect())
    await page.waitForFunction(() => !window.__presence.destroyed && window.__presence.local.at.endsWith("/next"))
    assert.equal(await page.evaluate(() => window.__presence.local.selection), undefined)
    await context.close()
  },
)

test("scrolling a peer's selection skips text outside its endpoints", { timeout: 30_000 }, async (t) => {
  const browser = await chromium.launch()
  t.onTestFinished(() => browser.close())
  const { context, page } = await open(browser)
  await page.waitForFunction(() => window.__presence)
  await page.evaluate(() => {
    const padding = "<span>x</span>".repeat(100)
    const article = document.createElement("article")
    article.style.height = "2000px"
    document.body.prepend(article)
    article.innerHTML = padding + "<br><b>first</b><style>b { color: red }</style><em>last</em><br>" + padding
  })
  await page.evaluate(
    (ben) =>
      window.__presence.set(2, ben, {
        active: true,
        at: location.href,
        selection: { selector: "article", start: 102, end: 107 },
      }),
    BEN,
  )
  const boxes = page.locator("drop-review .ps i")
  await boxes.first().waitFor()
  const positions = () => boxes.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))
  const before = await positions()
  assert.equal(before.length, 2)
  await page.evaluate(() => {
    const { value: next } = Object.getOwnPropertyDescriptor(TreeWalker.prototype, "nextNode")
    window.skippedTextVisits = 0
    TreeWalker.prototype.nextNode = function () {
      const node = Reflect.apply(next, this, [])
      if (node?.parentElement?.matches("article > span")) window.skippedTextVisits++
      return node
    }
    scrollBy(0, 10)
  })
  await expect.poll(positions).toEqual(before.map((top) => top - 10))
  assert.equal(await page.evaluate(() => window.skippedTextVisits), 0)
  await context.close()
})
