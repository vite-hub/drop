import assert from "node:assert/strict"
import { createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { runnerImport } from "vite-plus"
import { chromium } from "playwright"

const root = fileURLToPath(new URL("../../..", import.meta.url))
const { module: runtime } = await runnerImport(root + "shared/plan-runtime.ts", {
  root,
  configFile: false,
  logLevel: "error",
})
const extension = fileURLToPath(new URL("../.output-e2e/chrome-mv3", import.meta.url))
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
})
context.setDefaultTimeout(6000)
const server = createServer()
const app = createServer()
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
  const popupUrl = new URL("/popup.html", worker.url()).href
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const drop = `http://127.0.0.1:${server.address().port}`
  const email = "test@example.org"
  await context.addCookies([{ name: "drop-session", value: "test-cookie", url: drop, httpOnly: true, sameSite: "Lax" }])
  const uploads = []
  const sessions = []
  server.on("request", async (req, res) => {
    const path = req.url
    if (path === "/d/copy") {
      res.writeHead(200, { "content-type": "text/html" })
      return res.end("<title>Copy</title>")
    }
    res.setHeader("content-type", "application/json")
    if (path === "/api/me" || path === "/api/files/private") sessions.push(req.headers.cookie)
    if (path === "/api/me") return res.end(JSON.stringify({ email }))
    if (path === "/api/files/private") {
      const body = await new Request(drop + path, {
        method: "POST",
        headers: req.headers,
        body: req,
        duplex: "half",
      }).formData()
      assert.equal(body.get("ownerEmail"), email)
      uploads.push(await body.get("file").text())
      return res.end(JSON.stringify({ share: "private", page: drop + "/d/copy" }))
    }
    res.writeHead(404).end()
  })
  await worker.evaluate(
    async ({ drop: address, email: account }) => {
      await chrome.storage.local.set({
        drop: address,
        links: {
          [address]: { drop: address, email: account, id: "capture-test", clientId: "test", refreshToken: "unused" },
        },
      })
    },
    { drop, email },
  )
  const site = await context.newPage()
  const visits = []
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve))
  const origin = `http://localhost:${app.address().port}`
  await context.addCookies([
    { name: "app-session", value: "private-cookie", url: origin, httpOnly: true, sameSite: "Lax" },
  ])
  app.on("request", (req, res) => {
    if (req.headers.cookie !== "app-session=private-cookie") return res.writeHead(401).end()
    const { pathname, search } = new URL(req.url, origin)
    if (pathname === "/favicon.ico") return res.writeHead(204).end()
    visits.push(pathname + search)
    const screens = {
      "/": '<h1>Home</h1><a href="/members?workspace=private-id">Members</a><a href="/members?other=1">Team</a><a href="/logout">Sign out</a><button onclick="doSomething()">Send</button><a href="/account/end">Sign out</a><a href="/file" download>File</a><a data-method="post" href="/mutate">Update</a>',
      "/members":
        '<main aria-busy="true"><h1>Loading</h1></main><script>setTimeout(() => {document.querySelector("main h1").textContent="Members";document.querySelector("main").ariaBusy="false"}, 1100)</script><button data-href="/detail">Details</button><a href="/?loop">Home</a>',
      "/detail": '<h1>Details</h1><a href="/more">More</a>',
      "/more": '<h1>More</h1><a href="/last">Last</a>',
      "/last": '<h1>Last</h1><a href="/beyond">Beyond</a>',
    }
    res.writeHead(200, { "content-type": "text/html" })
    return res.end(`
    ${pathname === "/detail" ? "" : "<style>h1 {color: green}</style>"}
    <style>h1 {color: rgb(20, 40, 100)} .secret {display:none}</style>
    ${pathname === "/detail" ? "<style>h1 {color: green}</style>" : ""}
    <body class="layout" style="margin: 12px"><h1 hidden>hidden-secret</h1>${screens[pathname]}
    <input type="password" value="password-secret"><textarea>draft-secret</textarea>
    <div class="secret">hidden-secret</div><script>window.test = 'script-secret'</script>
    <a href="https://elsewhere.example.org/">External</a>`)
  })
  await site.goto(origin + "/")
  async function popup() {
    const page = await context.newPage()
    await page.addInitScript(() => {
      const query = chrome.tabs.query.bind(chrome.tabs)
      chrome.tabs.query = (filter) => (filter.active ? query({ url: "http://localhost/*" }) : query(filter))
    })
    await page.goto(popupUrl)
    return page
  }
  const first = await popup()
  assert.equal(await first.getByLabel("Follow links").inputValue(), "2")
  await first.getByRole("button", { name: "Start capture" }).click()
  await first.getByText("3 screens captured", { exact: true }).waitFor({ timeout: 15000 })
  assert.deepEqual(visits, ["/", "/members?workspace=private-id", "/detail"])
  assert.equal(site.url(), origin + "/")
  await first.close()
  const second = await popup()
  await site.evaluate(() => {
    document.querySelector("h1:not([hidden])").textContent = "Edit member"
    document.head.appendChild(document.createElement("style")).textContent = "h1{color:red}"
  })
  await second.getByRole("button", { name: "Add this screen" }).click()
  await second.getByText("4 screens captured").waitFor()
  assert.deepEqual(sessions, [])
  assert.equal(uploads.length, 0)
  const opened = context.waitForEvent("page")
  await second.getByRole("button", { name: "Save private drop" }).click()
  await opened.then((page) => page.waitForURL(drop + "/d/copy"))
  assert.deepEqual(sessions, ["drop-session=test-cookie", "drop-session=test-cookie"])
  assert.equal(uploads.length, 1)
  assert.doesNotMatch(uploads[0], /-secret|private-id|elsewhere|drop-review|pushState|test-cookie|private-cookie/)
  const copy = await context.newPage()
  await copy.goto(drop + "/d/copy")
  await copy.setContent('<iframe sandbox="allow-scripts"></iframe>')
  await copy.locator("iframe").evaluate(
    (frame, html) => {
      frame.srcdoc = html
    },
    runtime.injectRuntime(uploads[0], false, 0, true),
  )
  const view = copy.frameLocator("iframe")
  await view.getByRole("heading", { name: "Home" }).waitFor()
  assert.equal(await view.locator("h1").evaluate((el) => getComputedStyle(el).color), "rgb(20, 40, 100)")
  assert.equal(await view.locator("body.layout").evaluate((el) => getComputedStyle(el).margin), "12px")
  await view.getByRole("link", { name: "Members" }).click()
  await view.getByRole("heading", { name: "Members" }).waitFor()
  await view.getByRole("link", { name: "Details" }).click()
  await view.getByRole("heading", { name: "Details" }).waitFor()
  assert.equal(await view.locator("h1").evaluate((el) => getComputedStyle(el).color), "rgb(0, 128, 0)")
  await view.getByLabel("Captured screens").selectOption({ index: 3 })
  await view.getByRole("heading", { name: "Edit member" }).waitFor()
  assert.equal(await view.locator("h1").evaluate((el) => getComputedStyle(el).color), "rgb(255, 0, 0)")
  await view.getByLabel("Captured screens").selectOption({ index: 0 })
  await view.getByRole("heading", { name: "Home" }).waitFor()
  await site.reload()
  const fourth = await popup()
  await fourth.getByLabel("Follow links").selectOption("4")
  await fourth.getByRole("button", { name: "Start capture" }).click()
  await fourth.getByText("5 screens captured", { exact: true }).waitFor({ timeout: 15000 })
  assert.deepEqual(visits.slice(3), ["/", "/members?workspace=private-id", "/detail", "/more", "/last"])
  await fourth.getByRole("button", { name: "Discard" }).click()
  await fourth.getByRole("button", { name: "Start capture" }).waitFor()
  await fourth.getByRole("button", { name: "Start capture" }).click()
  await fourth.getByRole("button", { name: "Stop exploring" }).click()
  await fourth.getByRole("button", { name: "Save private drop" }).waitFor()
  await fourth.getByRole("button", { name: "Discard" }).click()
  const before = visits.length
  await fourth.getByLabel("Follow links").selectOption("0")
  await fourth.getByRole("button", { name: "Start capture" }).click()
  await fourth.getByText("1 screen captured", { exact: true }).waitFor()
  assert.equal(visits.length, before)
  await site.close()
  await fourth.getByRole("button", { name: "Save private drop" }).waitFor({ state: "hidden" })
  assert.equal(uploads.length, 1)
  console.log("Verified depth 2 and 4, path deduplication, manual states, private upload and offline navigation.")
} finally {
  await context.close()
  app.close()
  server.close()
}
