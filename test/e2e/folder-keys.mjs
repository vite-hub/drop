import assert from "node:assert/strict"
import { chromium, firefox } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/folder-keys.mjs checks J and K between a folder's items against a local
// Drop built for VPS and served with DROP_TEST_SIGNIN=true (email sign-up). The viewer's bar must stay the same element
// while the item, its title, its place in the folder, its frame and its URL change, and nothing of the item before may
// stay on screen: its comments, its history, its scroll. BROWSER=firefox runs it in Firefox. Exit 1 when a check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const WAIT = 30_000
const BAR = '[role="group"][aria-label="Document tools"]'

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
// The folder lists its newest item first: Alpha (two versions, a comment), then Bravo, then Charlie.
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
  await phone.locator(`${BAR} [data-usage="folder-next"]`).tap({ timeout: WAIT })
  await phone.waitForURL(/bravo/, { timeout: WAIT })
  check(true, "a single tap on the cold Next button opens Bravo")
  await mobile.close()
}

const page = await context.newPage()
await page.goto(new URL(`/d/${alpha.id}`, origin).href)
await page.locator(`${BAR} [data-folder-nav] .folder-count`).getByText("1 / 3").waitFor({ timeout: WAIT })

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
    .locator(`${BAR} .folder-count`)
    .textContent()
    .catch(() => "")
  check(false, `timed out waiting for ${what} (at ${count}, ${await page.title()}, frame ${(await heading()).text})`)
  return false
}
const shown = (title, at) =>
  until(`${title}, ${at} / 3`, async () => {
    const count = await page.locator(`${BAR} .folder-count`).textContent()
    return (
      count?.replace(/\s+/g, " ").trim() === `${at} / 3` &&
      (await page.title()).startsWith(title) &&
      (await heading()).text === title
    )
  })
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

const nextButton = await page.locator(`${BAR} [data-usage="folder-next"]`).boundingBox()
assert.ok(nextButton, "the Next button is visible")
await page.mouse.move(nextButton.x + nextButton.width / 2, nextButton.y + nextButton.height / 2)
check(
  await page
    .getByRole("tooltip")
    .filter({ hasText: /Next/ })
    .waitFor({ timeout: 3000 })
    .then(
      () => true,
      () => false,
    ),
  "the first mouse entry opens Next's tooltip without another move",
)
await page.mouse.move(0, 0)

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
await page.keyboard.press("j")
if (await shown("Bravo", 2)) {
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
  check((await history()) === 0, "Bravo has no history to open")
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
await page.keyboard.press("k")
if (await shown("Alpha", 1)) {
  check(page.url().includes("alpha"), `K moves the URL back to Alpha (${new URL(page.url()).pathname})`)
  check(await page.evaluate((bar) => document.querySelector(bar) === window.__bar, BAR), "K keeps the same bar element")
  await until("Alpha's comment count again", async () => (await comments())?.includes("1 open"))
  check((await comments())?.includes("1 open"), "K counts Alpha's comment again")
  await blur()
  await page.keyboard.press("h")
  check(await until("Alpha's history", async () => (await history()) > 0), "Alpha's history opens with H")
}

await browser.close()
console.log(failed ? `${failed} check(s) failed` : "all checks passed")
process.exit(failed ? 1 : 0)
