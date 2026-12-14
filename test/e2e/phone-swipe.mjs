import assert from "node:assert/strict"
import { chromium } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/phone-swipe.mjs swipes sideways inside an open doc on a phone, against a
// local Drop built for VPS and served with DROP_TEST_SIGNIN=true (email sign-up). In a folder and in the Inbox's queue a
// swipe opens the next item and a swipe back the one before, and the dots under the pill say where the item sits.
// SHOTS=<dir> saves a screenshot of each place. Exit 1 when a check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const WAIT = 30_000
const DOTS = "[data-folder-nav]"
const VIEWPORT = { width: 390, height: 844 }

const browser = await chromium.launch()
const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: VIEWPORT, deviceScaleFactor: 2 })
let failed = 0
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`)
  if (!ok) failed++
}

async function api(path, body, method = body ? "POST" : "GET") {
  const response = await context.request.fetch(new URL(path, origin).href, {
    method,
    headers: { origin: origin.origin },
    ...(body ? { data: body } : {}),
  })
  const text = await response.text()
  if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

const body = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the body.`).join("\n\n")
async function publish(folder, title) {
  const drop = await api("/api/drops", { filename: `${title}.md`, title, content: `# ${title}\n\n${body}\n` })
  await api(`/api/drops/${drop.id}`, { folder }, "PATCH")
  return drop
}

await api("/api/auth/sign-up/email", {
  name: "Swipe",
  email: `swipe-${crypto.randomUUID()}@example.test`,
  password: "phone-swipe-password",
})
const folder = await api("/api/folders", { title: "Swipe" })
// The folder lists its newest item first: Alpha, Bravo, Charlie.
await publish(folder.id, "Charlie")
await publish(folder.id, "Bravo")
await publish(folder.id, "Alpha")
await api("/api/inbox/follow", { folderId: folder.id, follow: true, queue: true }, "PUT")

const page = await context.newPage()
const heading = async () => {
  for (const frame of page.frames().slice(1)) {
    const text = await frame
      .locator("h1")
      .first()
      .textContent({ timeout: 200 })
      .catch(() => null)
    if (text) return text.trim()
  }
  return ""
}
async function shows(title) {
  const end = Date.now() + WAIT
  while (Date.now() < end) {
    if ((await page.title()).startsWith(title) && (await heading()) === title) return true
    await page.waitForTimeout(100)
  }
  return false
}
// A finger across the middle of the doc, through the frame, as a phone sends it.
async function swipe(by) {
  const cdp = await context.newCDPSession(page)
  const y = Math.round(VIEWPORT.height * 0.45)
  const [from, to] = by > 0 ? [320, 60] : [70, 330]
  const touch = (type, x) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
  await touch("touchStart", from)
  for (let step = 1; step <= 10; step++) {
    await touch("touchMove", from + ((to - from) * step) / 10)
    await page.waitForTimeout(16)
  }
  await touch("touchEnd", to)
  await cdp.detach()
}
const dots = async () =>
  (await page
    .locator(DOTS)
    .getAttribute("aria-label", { timeout: 5000 })
    .catch(() => null)) ?? ""
async function shot(name) {
  if (!process.env.SHOTS) return
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}

async function walk(place, dotsName, open) {
  await open()
  check(await shows("Bravo"), `${place}: Bravo opens`)
  await page.waitForTimeout(1500)
  check((await dots()) === `${dotsName}, 2 of 3`, `${place}: the dots put Bravo second of three (${await dots()})`)
  await shot(place)
  await swipe(1)
  check(await shows("Charlie"), `${place}: a swipe to the left opens Charlie`)
  await page.waitForTimeout(1500)
  check((await dots()) === `${dotsName}, 3 of 3`, `${place}: the dots follow to Charlie (${await dots()})`)
  await swipe(-1)
  check(await shows("Bravo"), `${place}: a swipe to the right goes back to Bravo`)
  await page.waitForTimeout(1500)
  await page.locator(DOTS).getByRole("link", { name: "Alpha", exact: true }).tap({ timeout: WAIT })
  const previous = page.locator(DOTS).getByRole("button", { name: "Previous", exact: true })
  await previous.waitFor({ timeout: WAIT })
  await shot(`${place}-grown`)
  await previous.tap()
  check(await shows("Alpha"), `${place}: a tap grows the dots, and Previous opens Alpha`)
}

const { items } = await api("/api/inbox")
const item = items.find((entry) => entry.drop?.title === "Bravo")
assert.ok(item, "Bravo is in the Inbox's queue")
await walk("folder", "Swipe", () => page.goto(new URL(`/drops/${item.drop.id}`, origin).href))
await walk("inbox", "Inbox", () =>
  page.goto(new URL(`/inbox?drop=${item.drop.id}&item=${encodeURIComponent(item.id)}`, origin).href),
)

await browser.close()
if (failed) {
  console.log(`${failed} failed`)
  process.exit(1)
}
console.log("all passed")
