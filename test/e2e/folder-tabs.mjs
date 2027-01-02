import assert from "node:assert/strict"
import { chromium } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/folder-tabs.mjs checks folder navigation without tabs against a local Drop
// built for VPS and served with DROP_TEST_SIGNIN=true (email sign-up) on an empty database. SHOTS=<dir> saves screenshots. Exit 1 when a
// check failed.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const at = (path) => new URL(path, origin).href
let failed = 0
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`)
  if (!ok) failed++
}

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
context.setDefaultTimeout(30_000)
async function api(path, data, method = "POST") {
  const response = await context.request.fetch(at(path), { method, headers: { origin: origin.origin }, data })
  if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${await response.text()}`)
  return response.json()
}
const publish = (folder, title) =>
  api("/api/drops", {
    filename: `${title}.md`,
    title,
    folder: folder?.id,
    content: `# ${title}\n\nThe ${title.toLowerCase()} for the December launch.\n\n${"A line of the plan.\n\n".repeat(30)}`,
  })
await api("/api/auth/sign-up/email", {
  name: "Tabs",
  email: `tabs-${crypto.randomUUID()}@example.test`,
  password: "folder-tabs-password",
})
const folder = await api("/api/folders", { title: "Launch" })
const elsewhere = await api("/api/folders", { title: "Design" })
const brand = await publish(elsewhere, "Brand guide")
await publish(folder, "Budget")
await publish(folder, "Press kit")
const shared = await context.request.post(at("/share"), {
  headers: { origin: origin.origin },
  maxRedirects: 0,
  multipart: { title: "Brand guide", url: at(`/d/${brand.id}`) },
})
assert.equal(shared.status(), 303, "the link to the brand guide is shared")
const phoneFolder = (await api("/api/drops", undefined, "GET")).find((drop) => drop.title === "Shared from phone")
const inbox = await api(`/api/drops?folder=${phoneFolder.id}`, undefined, "GET")
await api(`/api/drops/${inbox.find((drop) => drop.title === "Brand guide").id}`, { folder: folder.id }, "PATCH")
await publish(folder, "Timeline")
const plan = await publish(folder, "Launch plan")
const alone = await publish(await api("/api/folders", { title: "Alone" }), "Only one")

const page = await context.newPage()
const shot = (name, from = page) => process.env.SHOTS && from.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
const errors = []
page.on("pageerror", (error) => errors.push(error.message))
const tabs = page.getByRole("navigation", { name: "Related drops" })
const counter = page.locator(".folder-counter")
const list = page.locator("[data-folder-list]")
const openList = async () => {
  await counter.locator("[data-usage=folder-list]").click()
  await list.waitFor()
}
const item = (name) => list.getByRole("link", { name })
await page.goto(at(`/drops/${plan.id}`))
await counter.waitFor()
async function documentShown(name, from = page) {
  for (const end = Date.now() + 15_000; Date.now() < end; await from.waitForTimeout(100))
    for (const frame of from.frames())
      if (
        await frame
          .locator("h1", { hasText: name })
          .first()
          .isVisible()
          .catch(() => false)
      )
        return true
  return false
}
check(await documentShown("Launch plan"), "the folder document opens")
check(!(await tabs.count()), "sharing a folder does not create tabs")
await openList()
await item(/Timeline/).click()
await page.waitForURL((url) => !url.pathname.includes(plan.id))
check(await documentShown("Timeline"), "the folder list opens a sibling")
const timeline = page.url()
await page.keyboard.press("j")
await page.waitForURL(/in=/)
check(await documentShown("Brand guide"), "J opens a linked folder item")
await page.goBack()
await page.waitForURL(timeline)
check(await documentShown("Timeline"), "Back returns to the previous document")
await openList()
const [popup] = await Promise.all([
  context.waitForEvent("page"),
  item(/Budget/).click({ modifiers: ["ControlOrMeta"] }),
])
check(Boolean(popup) && page.url() === timeline, "modified click opens a browser tab")
await popup.close()
await page.keyboard.press("Escape")
await page.keyboard.press("[")
await list.getByRole("link", { name: "Open folder" }).waitFor()
await shot("1-list")
await item(/Brand guide/).click()
await page.waitForURL(/in=/)
await page.reload()
check(await documentShown("Brand guide"), "a linked document survives reload")
await counter.getByRole("button", { name: "New" }).click()
await page.getByRole("menuitem", { name: /^Doc/ }).click()
await page.waitForURL(/edit=1/)
await page.locator("[contenteditable=true]").first().waitFor()
check(!(await tabs.count()), "adding a document does not create related tabs")
await page.goto(at("/drops/" + alone.id))
check((await documentShown("Only one")) && !(await tabs.count()), "a single document has no tabs")
for (let i = 1; i <= 14; i++) await publish(folder, "Research note " + i)
await page.goto(at("/drops/" + plan.id))
await openList()
check(await item(/Launch plan/).isVisible(), "the current item is in the folder list")
check(!(await tabs.count()), "a large folder still has no tabs")
await shot("2-many")

const guest = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: "dark" })
await api(`/api/drops/${folder.id}`, { share: "public" }, "PATCH").catch((error) =>
  console.log(`NOTE ${error.message}`),
)
const visitor = await guest.newPage()
await visitor.goto(at(`/d/${plan.id}`))
await visitor.waitForTimeout(2500)
const theirs = visitor.locator(".folder-counter")
await theirs.waitFor()
check((await theirs.count()) === 1, "a guest sees folder navigation")
check((await theirs.getByRole("button", { name: "New" }).count()) === 0, "a guest gets no +")
check(await documentShown("Launch plan", visitor), "the document shows to a guest")
await shot("5-guest-dark", visitor)

const mobile = await browser.newContext({
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  storageState: await context.storageState(),
})
const phone = await mobile.newPage()
await phone.goto(at(`/drops/${plan.id}`))
await phone.locator(".folder-dots").waitFor()
check(!(await phone.locator("nav[data-folder-nav]").isVisible()), "a phone keeps its dots and gets no tabs")
check(await documentShown("Launch plan", phone), "the document shows on a phone")
await shot("6-phone", phone)
check(errors.length === 0, `no page errors ${errors.join(" | ")}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : "all checks passed")
process.exitCode = failed ? 1 : 0
