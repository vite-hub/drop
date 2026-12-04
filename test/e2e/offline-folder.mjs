import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { chromium, firefox } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/offline-folder.mjs checks that a folder read online can be read offline
// against a local Drop built for VPS and served with DROP_TEST_SIGNIN=true (email sign-up). It opens the first of eight
// items, waits for the background pass to load every item, cuts the network, and presses J through the whole folder and
// K back: each item must show its title, its place and its own page with no request reaching the server. SHOTS=<dir>
// saves a screenshot of each item. BROWSER=firefox runs it in Firefox. Exit 1 when a check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const WAIT = 30_000
const BAR = '[role="group"][aria-label="Document tools"]'
const shots = process.env.SHOTS
if (shots) await mkdir(shots, { recursive: true })

const browser = await (process.env.BROWSER === "firefox" ? firefox : chromium).launch()
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
let failed = 0
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`)
  if (!ok) failed++
  return ok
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

await api("/api/auth/sign-up/email", {
  name: "Offline",
  email: `offline-${crypto.randomUUID()}@example.test`,
  password: "offline-folder-password",
})
const folder = await api("/api/folders", { title: "Queue" })
// The folder lists its newest item first, so publishing from the last title leaves them in this order.
const titles = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel"]
const drops = new Map()
for (const title of titles.toReversed()) {
  const drop = await api("/api/drops", {
    filename: `${title}.md`,
    title,
    content: `# ${title}\n\nThe ${title} task, read on a plane.\n`,
  })
  await api(`/api/drops/${drop.id}`, { folder: folder.id }, "PATCH")
  drops.set(title, drop)
}
await api(`/api/drops/${drops.get("Foxtrot").id}/comments`, {
  kind: "page",
  selector: "",
  ox: 0,
  oy: 0,
  body: "Foxtrot's own note",
  requestId: crypto.randomUUID(),
})

const page = await context.newPage()
const loaded = new Set()
page.on("requestfinished", (request) => {
  const path = new URL(request.url()).pathname
  if (request.method() === "GET") loaded.add(path)
})
await page.goto(new URL(`/d/${drops.get("Alpha").id}`, origin).href)
await page.locator(`${BAR} .folder-count`).getByText(`1 / ${titles.length}`).waitFor({ timeout: WAIT })

// The shown page's heading: frames built ahead for the neighbours stay hidden, and the page being left stays inert.
const heading = async () => {
  for (const element of await page.locator("iframe:not([inert])").elementHandles()) {
    if (!(await element.isVisible())) continue
    const text = await (
      await element.contentFrame()
    )
      ?.locator("h1")
      .first()
      .textContent({ timeout: 200 })
      .catch(() => null)
    if (text) return text.trim()
  }
  return ""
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
  return check(
    false,
    `timed out waiting for ${what} (at ${count?.trim()}, ${await page.title()}, frame ${await heading()})`,
  )
}
const everyItem = () =>
  [...drops.values()].every(({ id }) => loaded.has(`/api/drops/${id}`) && loaded.has(`/api/drops/${id}/comments`))
check(
  await until("every item of the folder to load in the background", async () => everyItem()),
  "the folder loads in the background",
)

await context.setOffline(true)
const reached = []
page.on("requestfinished", (request) => {
  if (new URL(request.url()).pathname.startsWith("/api/")) reached.push(request.url())
})

async function shown(title, at) {
  const ok = await until(`${title}, ${at} / ${titles.length}`, async () => {
    const count = await page.locator(`${BAR} .folder-count`).textContent()
    return (
      count?.replace(/\s+/g, " ").trim() === `${at} / ${titles.length}` &&
      (await page.title()).startsWith(title) &&
      (await heading()) === title
    )
  })
  if (shots) await page.screenshot({ path: `${shots}/${at}-${title}.png` })
  return ok
}

let walked = true
for (let at = 2; at <= titles.length && walked; at++) {
  await page.keyboard.press("j")
  walked = check(await shown(titles[at - 1], at), `offline, J opens ${titles[at - 1]}`)
}
for (let at = titles.length - 1; at >= 1 && walked; at--) {
  await page.keyboard.press("k")
  walked = check(await shown(titles[at - 1], at), `offline, K opens ${titles[at - 1]}`)
}
if (walked) {
  await page.keyboard.press("j")
  await page.keyboard.press("[")
  await page
    .getByRole("link", { name: /Foxtrot/ })
    .first()
    .click({ timeout: WAIT })
  check(await shown("Foxtrot", 6), "offline, the folder list opens Foxtrot")
  const comments = page.locator(`${BAR} [data-usage="comments"]`)
  check(
    await until("Foxtrot's comment", async () => (await comments.getAttribute("aria-label")) === "Comments, 1 open"),
    "offline, Foxtrot shows its comment",
  )
}
check(reached.length === 0, `no API request was answered offline (${reached.length})`)

await browser.close()
console.log(failed ? `${failed} check(s) failed` : "all checks passed")
process.exit(failed ? 1 : 0)
