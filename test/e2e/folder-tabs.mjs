import assert from "node:assert/strict"
import { chromium } from "playwright"

// DROP_URL=http://127.0.0.1:3027 node test/e2e/folder-tabs.mjs checks the tabs of a folder's drops against a local Drop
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
const tabs = page.locator("nav[data-folder-nav]")
const tab = (name) => tabs.getByRole("link", { name, exact: true })
const current = (name) =>
  tabs
    .locator("[aria-current=page]", { hasText: name })
    .waitFor()
    .then(
      () => true,
      () => false,
    )
await page.goto(at(`/drops/${plan.id}`))
await tabs.waitFor()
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
check(await documentShown("Launch plan"), "the document shows under the tabs")
check(await current("Launch plan"), "the open drop's tab is current")
console.log("tabs:", await tabs.getByRole("link").allTextContents())
check((await page.locator(".folder-counter").count()) === 0, "the counter under the pill gives way to the tabs")
await page.waitForTimeout(1500)
await shot("1-tabs")

await tab("Timeline").click()
await page.waitForURL((url) => !url.pathname.includes(plan.id))
check((await current("Timeline")) && (await documentShown("Timeline")), "a click opens the drop in its tab")
const timeline = page.url()
await page.keyboard.press("j")
await page.waitForURL((url) => url.href !== timeline)
check(await current("Brand guide"), "J goes to the next tab")
await page.goBack()
await page.waitForURL(timeline)
check(await current("Timeline"), "Back returns to the tab before")
const [popup] = await Promise.all([context.waitForEvent("page"), tab("Budget").click({ modifiers: ["ControlOrMeta"] })])
check(Boolean(popup) && (await current("Timeline")), "⌘+click opens a browser tab and leaves this one")
await popup.close()

await tab("Brand guide").click()
await page.waitForURL(/in=/)
check(
  (await current("Brand guide")) && (await documentShown("Brand guide")) && (await tab("Budget").count()) === 1,
  "a drop from another folder opens in this folder's tabs",
)
await page.reload()
check(await current("Brand guide"), "and keeps them after a reload")
// The server's page has the tabs before its keys work.
await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false)
await documentShown("Brand guide")
await page.keyboard.press("[")
check((await page.locator("[data-folder-list]").count()) === 0, "tabs have no duplicate list")
check((await tab("Launch").getAttribute("href")) === `/drops/${folder.id}`, "the folder name opens the folder")

await tabs.getByRole("button", { name: "New" }).click()
await page.getByRole("menuitem", { name: /^Doc/ }).click()
await page.waitForURL(/edit=1/)
const editing = await page
  .locator("[contenteditable=true]")
  .first()
  .waitFor()
  .then(
    () => true,
    () => false,
  )
check(editing && (await current("Untitled doc")), "+ adds a doc to the folder, and its tab stays while it's edited")
await shot("3-new-doc")
await tab("Launch plan").click()
await page.waitForURL((url) => url.pathname.includes(plan.id))
check(await current("Launch plan"), "a click on a tab leaves the editor")
check(await tab("Untitled doc").isVisible(), "the new tab stays after switching to a prefetched sibling")

await page.goto(at(`/drops/${alone.id}`))
await page.locator(".folder-counter").waitFor()
check((await tabs.count()) === 0, "a drop alone in its folder has no tabs")

for (let i = 1; i <= 14; i++) await publish(folder, `Research note ${i}`)
await page.goto(at(`/drops/${plan.id}`))
await tabs.waitFor()
await page.waitForTimeout(1500)
check(
  await tabs.locator("[aria-current=page]").evaluate((link) => {
    const box = link.getBoundingClientRect()
    const list = link.closest("ul").getBoundingClientRect()
    return box.left >= list.left - 1 && box.right <= list.right + 1
  }),
  "with twenty tabs, the current one is in view",
)
await shot("4-many")

const guest = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: "dark" })
await api(`/api/drops/${folder.id}`, { share: "public" }, "PATCH").catch((error) =>
  console.log(`NOTE ${error.message}`),
)
const visitor = await guest.newPage()
await visitor.goto(at(`/d/${plan.id}`))
await visitor.waitForTimeout(2500)
const theirs = visitor.locator("nav[data-folder-nav]")
check((await theirs.count()) === 1, "a guest with the public link sees the folder's tabs")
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
