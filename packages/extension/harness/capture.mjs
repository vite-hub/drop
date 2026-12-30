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
context.setDefaultTimeout(15000)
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
  let rejectUpload = true
  server.on("request", async (req, res) => {
    const path = req.url
    if (path === "/d/server") {
      res.writeHead(200, { "content-type": "text/html" })
      return res.end(`<iframe data-drop-design="runner" src="${origin}/runner"></iframe>`)
    }
    if (path === "/d/original" || path === "/d/inline") {
      const source =
        path === "/d/inline"
          ? 'srcdoc="<h1 id=caf&#233;>Inline design</h1><a href=#caf%C3%A9>Top</a>"'
          : `src="${origin}/design"`
      res.writeHead(200, { "content-type": "text/html" })
      return res.end(`<html data-drop-comment="viewer"><header>Viewer toolbar</header>
        <iframe data-drop-design inert srcdoc="<h1>Previous design</h1>"></iframe>
        <iframe data-drop-design sandbox="allow-scripts${path === "/d/inline" ? "" : " allow-same-origin"}" ${source}></iframe>
        <script>window.addEventListener("drop-review:comment", event => { event.preventDefault(); document.title = "Commenting" })</script></html>`)
    }
    if (path === "/" || path === "/d/copy") {
      res.writeHead(200, { "content-type": "text/html" })
      return res.end("<title>Copy</title>")
    }
    res.setHeader("content-type", "application/json")
    if (path === "/api/me" || path === "/api/files/private") sessions.push(req.headers.cookie)
    if (path === "/api/me") return res.end(JSON.stringify({ email }))
    if (path === "/api/files/private") {
      assert.equal(req.headers.origin, drop)
      if (rejectUpload) return res.writeHead(403).end()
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
    if (req.url === "/runner") {
      res.writeHead(200, { "content-type": "text/html" })
      return res.end('Runner shell<iframe id="app" src="/preview"></iframe>')
    }
    if (req.url === "/preview") {
      res.writeHead(200, { "content-type": "text/html" })
      return res.end(
        '<h1 id="heading">Server design</h1><a href="#heading">Top</a><iframe srcdoc="Nested embed"></iframe>',
      )
    }
    if (req.url === "/design") {
      res.writeHead(200, { "content-type": "text/html" })
      return res.end('<h1>Original design</h1><input value="Before"><drop-comments>Reviewer note</drop-comments>')
    }
    if (req.headers.cookie !== "app-session=private-cookie") return res.writeHead(401).end()
    const { pathname, search } = new URL(req.url, origin)
    if (pathname === "/favicon.ico") return res.writeHead(204).end()
    visits.push(pathname + search)
    if (pathname === "/settings") return res.writeHead(302, { location: "/settings/profile" }).end()
    const screens = {
      "/": '<h1>Home</h1><a href="/members?workspace=private-id">Members</a><a href="/members?other=1">Team</a><a href="/logout">Sign out</a><button onclick="doSomething()">Send</button><a href="/account/end">Sign out</a><a href="/file" download>File</a><a data-method="post" href="/mutate">Update</a><nav hidden><a href="/settings">Settings</a><a href="/session/end">Sign out</a></nav><div id="app"></div><script>app.__vue_app__={config:{globalProperties:{$router:{resolve:(href)=>({href}),getRoutes:()=>[{path:"/reports"},{path:"/session/end"},{path:"/people/:id"},{path:"/old",redirect:"/"}]}}}}</script>',
      "/settings/profile": '<h1>Profile</h1><a href="/settings">Settings</a>',
      "/reports": '<h1>Reports</h1><a href="/settings">Settings</a>',
      "/members":
        '<main aria-busy="true"><h1>Loading</h1></main><script>setTimeout(() => {document.querySelector("main h1").textContent="Members";document.querySelector("main").ariaBusy="false"}, 1100)</script><button data-href="/detail">Details</button><a href="/?loop">Home</a>',
      "/detail": '<h1>Details</h1><a href="/more">More</a>',
      "/more": '<h1>More</h1><a href="/last">Last</a>',
      "/last": '<h1>Last</h1><a href="/beyond">Beyond</a>',
      "/beyond": "<h1>Beyond</h1>",
    }
    res.writeHead(200, { "content-type": "text/html" })
    return res.end(`
    ${pathname === "/detail" ? "" : "<style>h1 {color: green}</style>"}
    <style>h1 {color: rgb(20, 40, 100)} .secret {display:none}</style>
    ${pathname === "/detail" ? "<style>h1 {color: green}</style>" : ""}
    <body class="layout" style="margin: 12px"><h1 hidden>hidden-secret</h1>${screens[pathname]}
    <input type="password" value="password-secret"><textarea>draft kept</textarea>
    <div class="secret">hidden-secret</div><script>window.test = 'script-secret'</script>
    <a href="https://elsewhere.example.org/">External</a>`)
  })
  await site.goto(origin + "/")
  async function popup(pattern = "http://localhost/*") {
    const page = await context.newPage()
    await page.addInitScript((url) => {
      const query = chrome.tabs.query.bind(chrome.tabs)
      chrome.tabs.query = (filter) => (filter.active ? query({ url }) : query(filter))
    }, pattern)
    await page.goto(popupUrl)
    return page
  }
  const panel = site.locator("drop-capture")
  const close = panel.getByRole("button", { name: "Close progress" })
  const first = await popup()
  await first.getByText("Capture as design", { exact: true }).click()
  const follow = first.getByLabel("Follow links")
  assert.equal(await follow.locator("option:checked").textContent(), "Current screen")
  await follow.selectOption("2")
  await first.getByRole("button", { name: "Capture linked pages" }).click()
  await panel.getByText(/Exploring/).waitFor()
  await close.click()
  await panel.waitFor({ state: "detached" })
  const resume = await popup()
  await resume.getByRole("button", { name: "Show progress" }).click()
  await panel.getByText("4 screens captured", { exact: true }).waitFor()
  assert.equal(await panel.locator("li").count(), 4)
  assert.deepEqual(visits, ["/", "/members?workspace=private-id", "/settings", "/settings/profile", "/detail"])
  assert.equal(site.url(), origin + "/")
  const second = await popup()
  await site.evaluate(() => {
    document.querySelector("h1:not([hidden])").textContent = "Edit member"
    document.head.appendChild(document.createElement("style")).textContent = "h1{color:red}"
  })
  await second.getByRole("button", { name: "Add this screen" }).click()
  await panel.getByText("5 screens captured").waitFor()
  assert.equal(await panel.count(), 1)
  await panel.locator("li").first().filter({ hasText: "Edit member" }).waitFor()
  assert.deepEqual(sessions, [])
  assert.equal(uploads.length, 0)
  const save = await popup()
  const submit = save.getByRole("button", { name: "Save private drop" })
  await submit.click()
  await save.getByText(/HTTP 403/).waitFor()
  await panel.getByText("5 screens captured").waitFor()
  assert.equal(uploads.length, 0)
  rejectUpload = false
  const opened = context.waitForEvent("page")
  await submit.click()
  await opened.then((page) => page.waitForURL(drop + "/d/copy"))
  await panel.waitFor({ state: "detached" })
  assert.deepEqual(sessions, Array(4).fill("drop-session=test-cookie"))
  assert.equal(uploads.length, 1)
  assert.doesNotMatch(
    uploads[0],
    /-secret|private-id|elsewhere|drop-review|drop-capture|Close progress|pushState|test-cookie|private-cookie/,
  )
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
  assert.equal(await view.locator("h1:not([hidden])").evaluate((el) => getComputedStyle(el).color), "rgb(20, 40, 100)")
  assert.equal(await view.locator("body.layout").evaluate((el) => getComputedStyle(el).margin), "12px")
  await view.getByRole("link", { name: "Members" }).click()
  await view.getByRole("heading", { name: "Members" }).waitFor()
  await view.getByRole("link", { name: "Details" }).click()
  await view.getByRole("heading", { name: "Details" }).waitFor()
  assert.equal(await view.locator("h1:not([hidden])").evaluate((el) => getComputedStyle(el).color), "rgb(0, 128, 0)")
  await view.getByLabel("Captured screens").selectOption({ index: 4 })
  await view.getByRole("heading", { name: "Edit member" }).waitFor()
  assert.equal(await view.locator("h1:not([hidden])").evaluate((el) => getComputedStyle(el).color), "rgb(255, 0, 0)")
  await view.getByLabel("Captured screens").selectOption({ index: 0 })
  await view.getByRole("heading", { name: "Home" }).waitFor()
  await site.reload()
  const fourth = await popup()
  await fourth.getByText("Capture as design", { exact: true }).click()
  await fourth.getByLabel("Follow links").selectOption({ label: "All pages" })
  await fourth.getByRole("button", { name: "Capture linked pages" }).click()
  await panel.getByText("8 screens captured", { exact: true }).waitFor()
  assert.deepEqual(visits.slice(5).toSorted(), [
    "/",
    "/beyond",
    "/detail",
    "/last",
    "/members?workspace=private-id",
    "/more",
    "/reports",
    "/settings",
    "/settings/profile",
  ])
  const controls = await popup()
  await controls.getByRole("button", { name: "Discard" }).click()
  await panel.waitFor({ state: "detached" })
  await controls.getByText("Capture as design", { exact: true }).click()
  await controls.getByLabel("Follow links").selectOption({ label: "All pages" })
  await controls.getByRole("button", { name: "Capture linked pages" }).click()
  await panel.getByText(/Exploring/).waitFor()
  const stop = await popup()
  await stop.getByRole("button", { name: "Stop exploring" }).click()
  await stop.getByRole("button", { name: "Save private drop" }).waitFor()
  await stop.getByRole("button", { name: "Discard" }).click()
  const before = visits.length
  await stop.getByText("Capture as design", { exact: true }).click()
  await stop.getByRole("button", { name: "Capture current screen" }).click()
  await panel.getByText("1 screen captured", { exact: true }).waitFor()
  assert.equal(visits.length, before)
  const last = await popup()
  await last.getByRole("button", { name: "Save private drop" }).waitFor()
  await site.close()
  await last.getByRole("button", { name: "Save private drop" }).waitFor({ state: "hidden" })
  assert.equal(uploads.length, 1)
  const original = await context.newPage()
  const address = drop + "/d/original"
  await original.goto(address)
  const commenting = await popup(address)
  await commenting.getByRole("button", { name: "Add comment" }).click()
  await original.waitForFunction(() => document.title === "Commenting")
  assert.equal(await original.locator("drop-review").count(), 0)
  await original.frameLocator("iframe:not([inert])").locator("input").fill("Live edit")
  async function saveDesign(url, heading) {
    const design = await popup(url)
    await design.getByText("Capture as design", { exact: true }).click()
    assert.equal(await design.getByLabel("Follow links").count(), 0)
    await design.getByRole("button", { name: "Capture current screen" }).click()
    await original.locator("drop-capture").getByText("1 screen captured", { exact: true }).waitFor()
    const again = await popup(url)
    const created = context.waitForEvent("page")
    await again.getByRole("button", { name: "Save private drop" }).click()
    await created.then((page) => page.waitForURL(drop + "/d/copy"))
    assert.equal(original.url(), url)
    assert.ok(uploads.at(-1).includes(heading))
    assert.doesNotMatch(uploads.at(-1), /Viewer toolbar|Previous design|Reviewer note/)
  }
  await saveDesign(address, "Original design")
  assert.match(uploads[1], /Live edit/)
  await original.goto(drop + "/d/inline")
  await saveDesign(original.url(), "Inline design")
  assert.match(uploads[2], /data-targets="0#caf%C3%A9/)
  await original.goto(drop + "/d/server")
  await saveDesign(original.url(), "Server design")
  assert.doesNotMatch(uploads[3], /Runner shell|Nested embed/)
  assert.match(uploads[3], /data-targets="0#heading/)
  assert.equal(uploads.length, 4)
  console.log(
    "Verified two levels and all pages, closed menus, router pages, redirects, path deduplication, manual states, private upload and offline navigation.",
  )
} finally {
  await context.close()
  app.close()
  server.close()
}
