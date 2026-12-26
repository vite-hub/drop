import assert from "node:assert/strict"
import { chromium } from "playwright"

// Run against a local Node build with DROP_TEST_SIGNIN=true and sign-ups open.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3027").origin
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
const browser = await chromium.launch()
const page = await browser.newPage({ baseURL: origin })
const signup = await page.request.post("/api/auth/sign-up/email", {
  headers: { origin },
  data: { name: "Search", email: `palette-${crypto.randomUUID()}@example.test`, password: "search-test-password" },
})
assert.ok(signup.ok())
await page.goto("/drops", { waitUntil: "domcontentloaded", timeout: 120_000 })
await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false)
const requests = []
const folders = Promise.withResolvers()
await page.route("**/api/drops?folders=1", async (route) => {
  await folders.promise
  await route.fulfill({ json: [{ id: "plans", title: "Plans" }] })
})
await page.route(/\/api\/(drops|search)\?q=/, async (route) => {
  const url = new URL(route.request().url())
  requests.push(url.pathname + url.search)
  await route.fulfill({ json: [{ id: "report", title: `Result ${requests.length}`, kind: "markdown" }] })
})
await page.keyboard.press("Control+k")
const dialog = page.getByRole("dialog")
const input = dialog.locator("input").first()
await input.fill("report in:Plans")
// Keep the folder lookup pending for longer than the 150 ms debounce.
await page.waitForTimeout(350)
folders.resolve()
await dialog
  .getByText(/^Result /)
  .first()
  .waitFor()
assert.deepEqual(requests, ["/api/drops?q=report&folder=plans"])
await input.fill("budget in:Missing")
await dialog.getByText(/No folder named/).waitFor()
await page.waitForTimeout(350)
assert.equal(requests.length, 1)
await input.fill("budget")
await dialog.getByText("Result 2").waitFor()
await page.keyboard.press("Escape")
await page.waitForTimeout(350)
assert.equal(requests.length, 2)
await page.keyboard.press("Control+k")
await input.fill("budget")
await dialog.getByText("Result 3").waitFor()
assert.deepEqual(requests.slice(1), ["/api/search?q=budget", "/api/search?q=budget"])
await browser.close()
