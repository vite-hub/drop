import assert from "node:assert/strict"
import { chromium, firefox } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/folder-keys.mjs checks J and K between a folder's items against a local
// Drop built for VPS and served with DROP_TEST_SIGNIN=true (email sign-up). The viewer's bar must stay the same element
// while the item, its title, its place in the folder, its frame and its URL change, and nothing of the item before may
// stay on screen: its comments, its history, its scroll. The next item's page must replace the one before with no blank
// frame between them, within PAINT_MS of the key. BROWSER=firefox runs it in Firefox. Exit 1 when a check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const WAIT = 30_000
const BAR = '[role="group"][aria-label="Document tools"]'
const DOTS = "[data-folder-nav]:visible"
// Over 30 presses on a local build the slowest paint was 165 ms in Chromium and Firefox; 250 leaves room for a busy machine.
const PAINT_MS = Number(process.env.PAINT_MS ?? 250)

const browser = await (process.env.BROWSER === "firefox" ? firefox : chromium).launch()
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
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

// The server's page has the dots, links and buttons before they answer a tap or a key.
const interactive = (page) =>
  page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false, null, {
    timeout: WAIT,
  })
const long = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the body, long enough to scroll.`).join("\n\n")
async function publish(folder, title, supersedes) {
  const drop = await api("/api/drops", {
    filename: `${title}.md`,
    title,
    content: `# ${title}\n\n${long}\n`,
    supersedes,
  })
  if (!supersedes) await api(`/api/drops/${drop.id}`, { folder }, "PATCH")
  return drop
}

await api("/api/auth/sign-up/email", {
  name: "Keys",
  email: `keys-${crypto.randomUUID()}@example.test`,
  password: "folder-keys-password",
})
const folder = await api("/api/folders", { title: "Keys" })
// The folder lists its newest item first: Alpha (two versions, a comment), then Bravo, Charlie, Delta and Echo.
await publish(folder.id, "Echo")
await publish(folder.id, "Delta")
await publish(folder.id, "Charlie")
await publish(folder.id, "Bravo")
const alpha = await publish(folder.id, "Alpha")
await publish(folder.id, "Alpha", alpha.id)
await api(`/api/drops/${alpha.id}/comments`, {
  kind: "page",
  selector: "",
  ox: 0,
  oy: 0,
  body: "Alpha's own note",
  requestId: crypto.randomUUID(),
})

if (process.env.BROWSER !== "firefox") {
  const mobile = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    storageState: await context.storageState(),
  })
  const phone = await mobile.newPage()
  await phone.goto(new URL(`/d/${alpha.id}`, origin).href)
  await interactive(phone)
  await phone.locator(DOTS).getByRole("link", { name: "Bravo", exact: true }).tap({ timeout: WAIT })
  const next = phone.locator(DOTS).getByRole("button", { name: "Next", exact: true })
  await next.waitFor({ timeout: WAIT })
  check(!/bravo/.test(phone.url()), "a tap on the dots grows them into Previous, the count and Next")
  await next.tap()
  await phone.waitForURL(/bravo/, { timeout: WAIT })
  check(true, "Next on the grown dots opens Bravo")
  await mobile.close()
}

const page = await context.newPage()
await page.goto(new URL(`/d/${alpha.id}`, origin).href)
await page.locator(`${DOTS}[aria-label="Keys, 1 of 5"]`).waitFor({ timeout: WAIT })

const heading = async () => {
  for (const frame of page.frames().slice(1)) {
    const text = await frame
      .locator("h1")
      .first()
      .textContent({ timeout: 200 })
      .catch(() => null)
    if (text) return { text: text.trim(), frame }
  }
  return { text: "" }
}
const until = async (what, condition) => {
  const end = Date.now() + WAIT
  while (Date.now() < end) {
    if (await condition().catch(() => false)) return true
    await page.waitForTimeout(100)
  }
  const count = await page
    .locator(DOTS)
    .getAttribute("aria-label")
    .catch(() => "")
  check(false, `timed out waiting for ${what} (at ${count}, ${await page.title()}, frame ${(await heading()).text})`)
  return false
}
const shown = (title, at) =>
  until(`${title}, ${at} of 5`, async () => {
    const count = await page.locator(DOTS).getAttribute("aria-label")
    return count === `Keys, ${at} of 5` && (await page.title()).startsWith(title) && (await heading()).text === title
  })
// From the next J or K on, every animation frame records the iframe on top of the document area. Afterwards each frame's
// document says when it first painted, so a frame whose top iframe had not painted yet was blank.
const watchPaint = () =>
  page.evaluate(() => {
    const tag = (frame) => (frame.dataset.probe ||= String((window.__probes = (window.__probes ?? 0) + 1)))
    document.querySelectorAll("iframe").forEach(tag)
    const tags = new MutationObserver(() => document.querySelectorAll("iframe").forEach(tag))
    tags.observe(document.body, { childList: true, subtree: true })
    const box = [...document.querySelectorAll("iframe")].find((frame) => frame.getBoundingClientRect().width > 0)
    const rect = box.getBoundingClientRect()
    const watch = { frames: [] }
    window.__paint = watch
    addEventListener("keydown", (event) => (watch.key ??= event.timeStamp), { capture: true, once: true })
    const step = (at) => {
      if (watch.key === undefined || at >= watch.key) {
        // Hit testing skips inert frames, and the page being left stays on top inert, so it is let back in for the test.
        const inert = [...document.querySelectorAll("iframe[inert]")]
        for (const frame of inert) frame.inert = false
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        for (const frame of inert) frame.inert = true
        watch.frames.push({ at, top: hit?.tagName === "IFRAME" ? hit.dataset.probe : null })
      }
      if (watch.frames.length < 300) requestAnimationFrame(step)
      else tags.disconnect()
    }
    requestAnimationFrame(step)
  })
// When each frame's document first painted, by its probe. Read before the key too: the page it leaves is released.
async function framePaints(painted = {}) {
  for (const frame of page.frames().slice(1)) {
    const probe = await (await frame.frameElement()).getAttribute("data-probe")
    const paint = await frame
      .evaluate(() => {
        const first = performance.getEntriesByName("first-contentful-paint")[0]
        return {
          at: first ? performance.timeOrigin + first.startTime : Infinity,
          title: document.querySelector("h1")?.textContent?.trim(),
        }
      })
      .catch(() => null)
    if (probe && paint) painted[probe] = paint
  }
  return painted
}
async function paintAfterKey(title, earlier) {
  const painted = await framePaints({ ...earlier })
  const { key, frames, origin } = await page.evaluate(() => ({ ...window.__paint, origin: performance.timeOrigin }))
  let blank = 0
  for (const { at, top } of frames) {
    const shown = top && painted[top] && painted[top].at - origin <= at
    if (shown && painted[top].title === title) return { blank, after: Math.round(at - key) }
    if (!shown) blank++
  }
  return { blank, after: Infinity }
}
async function pressAndPaint(key, title, at, turn = "") {
  await page.waitForTimeout(1500)
  await watchPaint()
  const earlier = await framePaints()
  await page.keyboard.press(key)
  const moved = await shown(title, at)
  await page.waitForTimeout(500)
  const { blank, after } = await paintAfterKey(title, earlier)
  check(blank === 0, `${turn}${key.toUpperCase()} leaves no blank frame before ${title}'s page (${blank} blank)`)
  check(after <= PAINT_MS, `${turn}${key.toUpperCase()} paints ${title}'s page within ${PAINT_MS} ms (${after} ms)`)
  return moved
}
const comments = () => page.locator(`${BAR} [data-usage="comments"]`).getAttribute("aria-label", { timeout: 2000 })
const blur = () => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
const history = () => page.locator('[aria-label^="What changed in v"]').count()

await until("Alpha's frame", async () => (await heading()).text === "Alpha")
// Alpha's own state: one open comment in the bar, its frame scrolled down.
await until("Alpha's comment count", async () => (await comments())?.includes("1 open"))
check((await comments())?.includes("1 open"), `Alpha counts its own comment (${await comments()})`)
await (await heading()).frame?.evaluate(() => scrollTo(0, 2000))
await blur()

const before = await page.evaluate((bar) => {
  window.__bar = document.querySelector(bar)
  return { url: location.href, bar: Boolean(window.__bar) }
}, BAR)
check(before.bar, "the bar is on the page")

// In Zen mode, the pill's handle unfolds the counter and its chevrons in place of the folder's tabs.
await context.addCookies([{ name: "drop-zen", value: "true", url: origin.href }])
const zen = await context.newPage()
await zen.goto(new URL(`/d/${alpha.id}`, origin).href)
const nextButton = zen.locator(DOTS).getByRole("button", { name: "Next", exact: true })
await interactive(zen)
await zen.locator(".review-handle").click({ timeout: WAIT })
await nextButton.waitFor({ timeout: WAIT })
await zen.waitForTimeout(500)
const nextBox = await nextButton.boundingBox()
assert.ok(nextBox, "the Next chevron under the pill is visible")
await zen.mouse.move(nextBox.x + nextBox.width / 2, nextBox.y + nextBox.height / 2, { steps: 8 })
check(
  await zen
    .getByRole("tooltip")
    .filter({ hasText: /Next/ })
    .waitFor({ timeout: 3000 })
    .then(
      () => true,
      () => false,
    ),
  "Next in the unfolded pill shows its tooltip",
)
await zen.close()
await context.clearCookies({ name: "drop-zen" })
await page.bringToFront()

const marker = page.locator("[data-marker]")
const done = marker.getByRole("button", { name: "Done", exact: true })
const undo = marker.getByRole("button", { name: "Undo", exact: true })
async function drawMark() {
  const layer = (await heading()).frame?.locator(".draw.mark")
  const box = await layer?.boundingBox({ timeout: WAIT })
  assert.ok(box, "the frame's Mark layer is visible")
  const x = box.x + box.width / 2
  const y = box.y + box.height / 3
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 75, y + 20, { steps: 8 })
  await page.mouse.up()
  await until("a stroke enables Done", () => done.isEnabled({ timeout: 500 }))
}
await page.keyboard.press("b")
await drawMark()
await blur()
if (await pressAndPaint("j", "Bravo", 2)) {
  check(
    page.url() !== before.url && page.url().includes("bravo"),
    `J moves the URL to Bravo (${new URL(page.url()).pathname})`,
  )
  check(await page.evaluate((bar) => document.querySelector(bar) === window.__bar, BAR), "J keeps the same bar element")
  check(!(await comments())?.includes("open"), `J leaves Alpha's comment count behind (${await comments()})`)
  const { frame } = await heading()
  check((await frame?.evaluate(() => scrollY)) === 0, "Bravo's frame starts at the top")
  await page.keyboard.press("b")
  await done.waitFor({ timeout: WAIT })
  check((await done.isDisabled()) && (await undo.isDisabled()), "Bravo starts with no strokes to finish or undo")
  await drawMark()
  await blur()
  await page.keyboard.press("v")
  await blur()
  await page.keyboard.press("h")
  await page.waitForTimeout(500)
  check((await history()) <= 1, "Bravo's history has none of Alpha's versions")
  await page.keyboard.press("Escape")

  await page.goBack({ waitUntil: "commit", timeout: WAIT })
  if (await shown("Alpha", 1)) {
    check(page.url() === before.url, "one Back goes directly to Alpha")
    await page.goForward({ waitUntil: "commit", timeout: WAIT })
    await shown("Bravo", 2)
    await page.evaluate((bar) => (window.__bar = document.querySelector(bar)), BAR)
  }
}

await blur()
if (await pressAndPaint("k", "Alpha", 1)) {
  check(page.url().includes("alpha"), `K moves the URL back to Alpha (${new URL(page.url()).pathname})`)
  check(await page.evaluate((bar) => document.querySelector(bar) === window.__bar, BAR), "K keeps the same bar element")
  await until("Alpha's comment count again", async () => (await comments())?.includes("1 open"))
  check((await comments())?.includes("1 open"), "K counts Alpha's comment again")
  await blur()
  await page.keyboard.press("h")
  check(await until("Alpha's history", async () => (await history()) > 0), "Alpha's history opens with H")
}

// A change of direction goes back to the page just left: it must come as fast as any other press, also when every read
// from the server takes as long as it can from far away (LATENCY_MS), as on drop.vitehub.dev.
const LATENCY_MS = Number(process.env.LATENCY_MS ?? 400)
await page.route("**/api/**", async (route) => {
  if (route.request().method() === "GET") await new Promise((done) => setTimeout(done, LATENCY_MS))
  await route.continue()
})
await page.keyboard.press("Escape")
await blur()
let lastKey = "k"
async function walk(presses) {
  for (const [key, title, at] of presses) {
    if (!(await pressAndPaint(key, title, at, lastKey !== key ? "the turn: " : ""))) return
    lastKey = key
  }
}
const titles = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"]
const step = (key, at) => [key, titles[at - 1], at]
await walk([step("j", 2), step("j", 3), step("j", 4), step("k", 3)])
await walk([step("j", 4), step("j", 5), step("k", 4), step("k", 3), step("k", 2), step("j", 3)])

await browser.close()
console.log(failed ? `${failed} check(s) failed` : "all checks passed")
process.exit(failed ? 1 : 0)
