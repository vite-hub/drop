import assert from "node:assert/strict"
import { chromium } from "playwright"

// Use a disposable local instance with email sign-in enabled and sign-ups open.
const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3029")
assert.ok(["localhost", "127.0.0.1"].includes(origin.hostname), "Only run against a local Drop with email sign-in")
const browser = await chromium.launch()
const name = `Sample-${crypto.randomUUID().slice(0, 8)}`
const base = name.toLowerCase()
async function account() {
  const context = await browser.newContext({ baseURL: origin.href })
  const response = await context.request.post("/api/auth/sign-up/email", {
    headers: { origin: origin.origin },
    data: { name, email: `${crypto.randomUUID()}@example.test`, password: crypto.randomUUID() },
  })
  assert.ok(response.ok(), `Sign up returned ${response.status()}`)
  return context
}
async function me(context) {
  const response = await context.request.get("/api/me")
  assert.equal(response.status(), 200)
  return response.json()
}
try {
  const first = await account()
  const second = await account()
  assert.equal((await me(first)).username, base)
  const person = await me(second)
  assert.equal(person.username, base + "-2")
  const bypass = await second.request.post("/api/auth/update-user", {
    headers: { origin: origin.origin },
    data: { username: "bypass" },
  })
  assert.equal(bypass.status(), 400)
  assert.equal((await me(second)).username, person.username, "Better Auth profile edits cannot bypass username checks")
  const page = await second.newPage()
  page.setDefaultTimeout(45000)
  page.on("pageerror", (error) => console.error(error.message))
  await page.goto("/drops")
  const menu = page
    .getByRole("button", { name: /Account menu/ })
    .filter({ visible: true })
    .first()
  await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false)
  await menu.click()
  await page.getByRole("menuitem", { name: "Edit username" }).click()
  const dialog = page.getByRole("dialog", { name: "Edit username" })
  const input = dialog.getByLabel("Username", { exact: true })
  assert.equal(await input.inputValue(), person.username)
  await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "username")
  await input.fill("a--b")
  await input.press("Enter")
  await dialog.getByText(/single hyphens between words/).waitFor()
  await input.fill(name)
  await dialog.getByText("That username is taken.").waitFor()
  await dialog.getByRole("button", { name: "Use @" + person.username }).click()
  const candidate = base + "-new"
  await input.fill(candidate)
  await dialog.getByText(`@${candidate} is available.`).waitFor()
  const competingClaim = await first.request.put("/api/me/username", {
    headers: { origin: origin.origin },
    data: { username: candidate },
  })
  assert.equal(competingClaim.status(), 200)
  await input.press("Enter")
  const desired = candidate + "-2"
  await dialog.getByRole("button", { name: "Use @" + desired }).click()
  assert.equal(await input.inputValue(), desired)
  await input.fill(desired.toUpperCase())
  await dialog.getByText(`@${desired} is available.`).waitFor()
  await input.press("Enter")
  await dialog.waitFor({ state: "hidden" })
  assert.equal((await me(second)).username, desired)
  assert.equal((await me(first)).username, candidate)
  await page.reload()
  await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false)
  await menu.click()
  await page.getByText("@" + desired, { exact: true }).waitFor()
  assert.equal((await me(second)).id, person.id)
  console.log("The account menu and /api/me retain the chosen username after a reload.")
} finally {
  await browser.close()
}
