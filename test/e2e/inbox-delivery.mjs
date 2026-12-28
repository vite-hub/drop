import assert from "node:assert/strict"
import { chromium } from "playwright"
import sharp from "sharp"

// Local Drop with DROP_TEST_SIGNIN=true. Only temporary test accounts exchange messages.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname))
const browser = await chromium.launch()
const phone = { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } }
async function api(context, path, data) {
  const response = await context.request.fetch(new URL(path, origin).href, {
    method: data ? "POST" : "GET",
    headers: { origin: origin.origin },
    data,
    timeout: 90000,
  })
  assert.ok(response.ok(), `${path} returned ${response.status()} ${(await response.text()).slice(0, 200)}`)
  return response.json()
}
async function account(name) {
  const context = await browser.newContext(phone)
  const email = `phone-${crypto.randomUUID()}@example.test`
  await api(context, "/api/auth/sign-up/email", { name, email, password: crypto.randomUUID() })
  return { context, email }
}
const background = { content: ":has(> [data-inbox-track]) { background: rgb(255,0,255) !important }" }
async function swipe(page, cdp, by, title, root = page) {
  const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 565 }] : [] })
  const start = by > 0 ? 330 : 60
  await touch("touchStart", start)
  for (let i = 1; i <= 8; i++) await touch("touchMove", start - by * i * 30)
  const preview = page.locator("[inert]").filter({ hasText: title }).first()
  await preview.waitFor({ state: "visible", timeout: 5000 })
  const box = await preview.boundingBox()
  assert.ok(box && box.x < 390 && box.x + box.width > 0, "neighbor moves with finger")
  const top = await page.evaluate(
    () =>
      document
        .querySelector("[data-inbox-track]")
        ?.parentElement?.querySelector("[data-top-nav]")
        ?.getBoundingClientRect().bottom ?? 0,
  )
  const frame = await page.screenshot({ clip: { x: 0, y: top, width: 390, height: 844 - top } })
  const pixels = await sharp(frame).removeAlpha().raw().toBuffer()
  for (let i = 0; i < pixels.length; i += 3) {
    if (pixels[i] === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 255)
      assert.fail("background visible during swipe")
  }
  await touch("touchEnd")
  await root.getByRole("heading", { name: title, exact: true }).waitFor({ timeout: 8000 })
  await page.waitForFunction(() => !document.querySelector("[data-inbox-track]")?.style.transform)
}

async function markdown() {
  const { context, email } = await account("Reviewer")
  for (const title of ["Charlie", "Bravo", "Alpha"]) {
    const drop = await api(context, "/api/drops", {
      filename: title + ".md",
      title,
      content: "# " + title + "\n\n" + "Body text.\n\n".repeat(32),
    })
    await api(context, "/api/inbox", {
      kind: "review",
      to: email,
      dropId: drop.id,
      subject: title,
      body: "Review " + title,
    })
  }
  const { items } = await api(context, "/api/inbox")
  const middle = items.find((row) => row.drop?.title === "Bravo")
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const frame = page.frameLocator("[data-inbox-track] iframe:not([inert])")
  await page.goto(new URL(`/inbox?drop=${middle.drop.id}&item=${encodeURIComponent(middle.id)}`, origin).href, {
    timeout: 90000,
    waitUntil: "domcontentloaded",
  })
  await frame.getByRole("heading", { name: "Bravo", exact: true }).waitFor({ timeout: 90000 })
  await page.waitForLoadState("networkidle")
  await page.addStyleTag(background)
  await context.setOffline(true)
  await swipe(page, cdp, 1, "Charlie", frame)
  await swipe(page, cdp, -1, "Bravo", frame)
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  console.log("PASS offline Markdown swipes in both directions")
}

async function phoneDone() {
  const { context, email } = await account("Phone reviewer")
  for (const title of ["Golf", "Foxtrot", "Echo"]) {
    const drop = await api(context, "/api/drops", {
      filename: title + ".md",
      title,
      content: "# " + title + "\n\nBody.",
    })
    await api(context, "/api/inbox", {
      kind: "review",
      to: email,
      dropId: drop.id,
      subject: title,
      body: "Review " + title,
    })
  }
  const { items } = await api(context, "/api/inbox")
  const middle = items.find((row) => row.drop?.title === "Foxtrot")
  const page = await context.newPage()
  const frame = page.frameLocator("[data-inbox-track] iframe:not([inert])")
  const shown = (title) => frame.getByRole("heading", { name: title, exact: true }).waitFor({ timeout: 15000 })
  const writes = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/inbox/read" && request.method() === "PUT") writes.push(request)
  })
  await page.goto(new URL(`/inbox?drop=${middle.drop.id}&item=${encodeURIComponent(middle.id)}`, origin).href, {
    timeout: 90000,
    waitUntil: "domcontentloaded",
  })
  await shown("Foxtrot")
  await page.waitForLoadState("networkidle")
  await context.setOffline(true)
  const sheet = async () => {
    await page.locator("[data-phone-lip]").click()
    await page.locator(".launcher").getByRole("button", { name: "Actions" }).click()
    return page.locator("[data-phone-actions]")
  }
  await (await sheet()).getByRole("button", { name: "Done", exact: true }).click()
  await shown("Golf")
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await shown("Foxtrot")
  await (await sheet()).getByRole("button", { name: "Snooze", exact: true }).click()
  await page.getByRole("menuitem").first().click()
  await shown("Golf")
  await page.getByRole("button", { name: "Undo", exact: true }).waitFor({ timeout: 8000 })
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  const sent = writes.length
  await context.setOffline(false)
  const deadline = Date.now() + 30000
  let pending = []
  while (Date.now() < deadline) {
    pending = (await api(context, "/api/inbox")).items.map((row) => row.drop?.title)
    if (!pending.includes("Foxtrot") && writes.length > sent) break
    await page.waitForTimeout(500)
  }
  assert.deepEqual(pending.sort(), ["Echo", "Golf"], "Foxtrot stays snoozed after delivery")
  console.log("PASS phone Done, Undo and Snooze offline go through the queue and land once online")
  await context.close()
}

try {
  const { context, email } = await account("Reader")
  const sender = await account("Sender")
  for (const name of ["Charlie", "Bravo", "Alpha"])
    await api(sender.context, "/api/inbox", { to: email, subject: name, body: "Message " + name })
  const { items } = await api(context, "/api/inbox")
  const middle = items.find((row) => row.subject === "Bravo")
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const reads = new Set()
  page.on("response", (response) => {
    const url = new URL(response.url())
    if (url.pathname === "/api/inbox/conversation" && response.ok()) reads.add(url.searchParams.get("id"))
  })
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 240)))
  await page.goto(
    new URL(`/inbox?conversation=${middle.conversationId}&item=${encodeURIComponent(middle.id)}`, origin).href,
    { timeout: 90000, waitUntil: "domcontentloaded" },
  )
  const editor = page.getByRole("textbox", { name: /^Reply/ })
  await editor.fill("Saved in a tunnel", { timeout: 90000 })
  await editor.blur()
  await page.addStyleTag(background)
  await page.waitForFunction(() => document.querySelectorAll("[data-inbox-track] > [inert] p:last-child").length === 2)
  const deadline = Date.now() + 8000
  while (reads.size < 3 && Date.now() < deadline) await page.waitForTimeout(50)
  assert.equal(reads.size, 3, "both neighbors load before navigation")
  await page.waitForLoadState("networkidle")
  const peer = await context.newPage()
  await peer.goto(new URL("/home", origin).href, { timeout: 90000, waitUntil: "domcontentloaded" })
  await peer.waitForFunction(() => !!document.querySelector("#__nuxt")?.__vue_app__, null, { timeout: 90000 })
  await page.bringToFront()
  await context.setOffline(true)
  await swipe(page, cdp, 1, "Charlie")
  await swipe(page, cdp, -1, "Bravo")
  await page.waitForFunction(() => document.querySelector("textarea")?.value === "Saved in a tunnel")
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.keyboard.press("k")
  await page.getByRole("heading", { name: "Alpha", exact: true }).waitFor({ timeout: 8000 })
  await page.keyboard.press("j")
  await page.getByRole("heading", { name: "Bravo", exact: true }).waitFor({ timeout: 8000 })
  await page.setViewportSize(phone.viewport)
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  await page.getByRole("button", { name: "Reply", exact: true }).click()
  await page.getByText("Pending", { exact: true }).waitFor({ timeout: 8000 })
  assert.deepEqual(errors, [])
  await page.close()
  const delivered = peer.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/inbox" && response.request().method() === "POST" && response.ok(),
  )
  await context.setOffline(false)
  await delivered
  const received = await api(sender.context, `/api/inbox/conversation?id=${middle.conversationId}`)
  assert.equal(received.items.filter((row) => row.body === "Saved in a tunnel").length, 1)
  console.log("PASS offline swipes and J/K, restored draft, offline send and delivery by a second tab")
  await context.close()
  await markdown()
  await phoneDone()
} finally {
  await browser.close()
}
