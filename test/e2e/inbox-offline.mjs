import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { resolve } from "node:path"
import { test } from "node:test"
import { chromium } from "playwright"
import { build } from "vite-plus"

async function bundle(entry, name) {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: { alias: { "#shared": resolve("shared") } },
    build: { write: false, lib: { entry: resolve(entry), formats: ["iife"], name } },
  })
  return (Array.isArray(built) ? built[0] : built).output[0].code
}

void test("offline reload shows only saved text and never replaces an authenticated refusal", async (t) => {
  const assets = new Map([
    ["/inbox-sw.js", await readFile("public/inbox-sw.js")],
    ["/_drop-ui/reader.js", await bundle("app/lib/inbox-reader.client.ts", "reader")],
    ["/cache.js", await bundle("app/lib/inbox-storage.client.ts", "storage")],
    ["/seed.js", await bundle("app/utils/inbox-offline.ts", "copies")],
  ])
  let refused = false
  let hanging
  const server = createServer((request, response) => {
    const asset = assets.get(request.url.split("?")[0])
    if (asset) return response.writeHead(200, { "Content-Type": "application/javascript" }).end(asset)
    if (hanging) return hanging.push([request.url, response])
    if (refused) return response.writeHead(403).end("Access refused")
    return response
      .writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" })
      .end('<script src="/cache.js"></script><script src="/seed.js"></script>Private SSR')
  })
  await new Promise((done, reject) => server.once("error", reject).listen(42961, "127.0.0.1", done))
  t.after(() => server.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  const page = await context.newPage()
  await page.goto("http://127.0.0.1:42961/inbox")
  await page.evaluate(async () => {
    const account = "one"
    localStorage.setItem("inbox-text-v1", account)
    const page = window.copies.offlinePage({
      items: [
        {
          id: "1",
          kind: "message",
          subject: "Open me",
          body: "Offline text",
          author: { id: "2", name: "Reader", image: "signed" },
          link: "signed",
        },
      ],
    })
    if (JSON.stringify(page).includes("signed")) throw new Error("Stored sensitive fields")
    await window.storage.inboxCache(account).put("inbox", page)
    await window.storage.inboxCache(account).put("inbox-conversation:long", {
      items: Array.from({ length: 200 }, (_, i) => ({ ...page.items[0], id: String(i), body: `Message ${i}` })),
    })
    await navigator.serviceWorker.register("/inbox-sw.js?reader=/_drop-ui/reader.js", { scope: "/inbox" })
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await page.getByText("Open me").click({ timeout: 5000 })
  assert.equal(await page.getByText("Offline text").isVisible(), true)
  assert.equal(await page.getByText("Private SSR").count(), 0)

  const conversation = await context.newPage()
  await conversation.goto("http://127.0.0.1:42961/inbox?conversation=long")
  await conversation.getByText("Message 0", { exact: true }).waitFor({ timeout: 5000 })
  const last = conversation.getByText("Message 199")
  assert.equal(await last.evaluate((el) => el.checkVisibility({ contentVisibilityAuto: true })), false)
  await last.evaluate((el) => el.scrollIntoView())
  await last.waitFor({ timeout: 5000 })
  assert.equal(await last.evaluate((el) => el.checkVisibility({ contentVisibilityAuto: true })), true)
  await conversation.close()

  const other = await context.newPage()
  hanging = []
  await page.evaluate(() => (window.before = true))
  await context.setOffline(false)
  await other.goto("http://127.0.0.1:42961/inbox?view=done")
  await page.waitForFunction(() => !window.before, undefined, { timeout: 10_000 })
  await page.getByText("Open me").waitFor({ timeout: 10_000 })
  assert.equal(await page.getByText("Private SSR").count(), 0)
  const [worker] = context.serviceWorkers()
  await worker.evaluate(() => {
    const navigate = WindowClient.prototype.navigate
    const pending = Promise.withResolvers()
    const resume = Promise.withResolvers()
    self.pending = pending.promise
    self.resume = resume.resolve
    WindowClient.prototype.navigate = async function (url) {
      if (new URL(url).search === "") {
        pending.resolve()
        await resume.promise
      }
      return navigate.call(this, url)
    }
  })
  const fresh = await context.newPage()
  const replies = hanging
  hanging = undefined
  refused = true
  for (const [url, response] of replies) {
    response.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" }).end(`Late answer for ${url}`)
  }
  await worker.evaluate(() => self.pending)
  const refusal = await fresh.goto("http://127.0.0.1:42961/inbox")
  await worker.evaluate(() => self.resume())
  assert.equal(refusal.status(), 403)
  await fresh.close()
  await page.getByText("Late answer for /inbox", { exact: true }).waitFor({ timeout: 5000 })
  await other.getByText("Late answer for /inbox?view=done", { exact: true }).waitFor({ timeout: 5000 })
  await other.close()

  await context.setOffline(true)
  await page.reload()
  await page.getByText("Open me").waitFor({ timeout: 5000 })
  await context.setOffline(false)
  await page.getByText("Access refused").waitFor({ timeout: 5000 })
  assert.equal(await page.getByText("Offline text").count(), 0)
})
